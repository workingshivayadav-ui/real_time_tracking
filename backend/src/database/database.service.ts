import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool, PoolClient, QueryResultRow } from 'pg';
import * as fs from 'fs';
import * as path from 'path';
import * as bcrypt from 'bcryptjs';

export interface QueryResult<T extends QueryResultRow = Record<string, unknown>> {
  rows: T[];
  rowCount: number | null;
}

export interface DbClient {
  query<T extends QueryResultRow = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<QueryResult<T>>;
}

/**
 * Unified PostgreSQL database service.
 * Uses `pg.Pool` when connected to a PostgreSQL server, or `@electric-sql/pglite`
 * (embedded PostgreSQL WASM engine) when `USE_EMBEDDED_PG=true` for zero-dependency local runs and tests.
 */
@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy, DbClient {
  private readonly logger = new Logger(DatabaseService.name);
  private pool: Pool | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private pglite: any = null;
  private mode: 'pg' | 'pglite' = 'pg';

  constructor(private readonly configService: ConfigService) {}

  async onModuleInit() {
    await this.initialize();
  }

  async onModuleDestroy() {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
    if (this.pglite) {
      await this.pglite.close();
      this.pglite = null;
    }
  }

  getMode(): 'pg' | 'pglite' {
    return this.mode;
  }

  async initialize() {
    const useEmbedded =
      this.configService.get<string>('USE_EMBEDDED_PG', 'true').toLowerCase() === 'true';
    const databaseUrl = this.configService.get<string>('DATABASE_URL');

    if (!useEmbedded && databaseUrl) {
      this.pool = new Pool({
        connectionString: databaseUrl,
        max: 20,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 5_000,
      });
      await this.pool.query('SELECT 1');
      this.mode = 'pg';
      this.logger.log('Connected to external PostgreSQL via pg.Pool');
    } else {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { PGlite } = require('@electric-sql/pglite');
      const resolvedEntry = require.resolve('@electric-sql/pglite');
      const pgliteDir = path.dirname(resolvedEntry);
      const wasmBuffer = fs.readFileSync(path.join(pgliteDir, 'postgres.wasm'));
      const dataBuffer = fs.readFileSync(path.join(pgliteDir, 'postgres.data'));
      const wasmModule = await WebAssembly.compile(wasmBuffer);
      const fsBundle = new Blob([dataBuffer]);

      const dataDir = this.configService.get<string>('PGLITE_DATA_DIR', '.pglite-data');
      const isMemory = dataDir === 'memory://' || process.env.NODE_ENV === 'test';
      this.pglite = new PGlite({
        ...(isMemory ? {} : { dataDir }),
        wasmModule,
        fsBundle,
      });
      await this.pglite.waitReady;
      this.mode = 'pglite';
      this.logger.log(
        `Initialized embedded PostgreSQL (PGlite) in ${isMemory ? 'memory' : dataDir} mode`,
      );
    }

    await this.runMigrations();
    await this.seedDefaultData();
  }

  async query<T extends QueryResultRow = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<QueryResult<T>> {
    if (this.mode === 'pg' && this.pool) {
      const result = await this.pool.query<T>(sql, params);
      return { rows: result.rows, rowCount: result.rowCount };
    }
    if (this.mode === 'pglite' && this.pglite) {
      const result = await this.pglite.query(sql, params);
      return {
        rows: (result.rows ?? []) as T[],
        rowCount: result.affectedRows ?? result.rows?.length ?? 0,
      };
    }
    throw new Error('Database not initialized');
  }

  async withTransaction<T>(fn: (client: DbClient) => Promise<T>): Promise<T> {
    if (this.mode === 'pg' && this.pool) {
      const client: PoolClient = await this.pool.connect();
      try {
        await client.query('BEGIN');
        const wrapped: DbClient = {
          query: async <R extends QueryResultRow = Record<string, unknown>>(
            sql: string,
            params: unknown[] = [],
          ) => {
            const res = await client.query<R>(sql, params);
            return { rows: res.rows, rowCount: res.rowCount };
          },
        };
        const result = await fn(wrapped);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }

    // PGlite transaction
    if (this.mode === 'pglite' && this.pglite) {
      return this.pglite.transaction(async (tx: DbClient) => fn(tx));
    }

    throw new Error('Database not initialized');
  }

  async runMigrations() {
    const candidateDirs = [
      path.resolve(process.cwd(), '../database/migrations'),
      path.resolve(process.cwd(), 'database/migrations'),
      path.resolve(__dirname, '../../../database/migrations'),
    ];
    const migrationsDir = candidateDirs.find((dir) => fs.existsSync(dir));
    if (!migrationsDir) {
      throw new Error(`Migrations directory not found. Checked: ${candidateDirs.join(', ')}`);
    }

    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    for (const file of files) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      if (this.mode === 'pglite' && this.pglite) {
        // PGlite does not ship pgcrypto extension by default; gen_random_uuid() is built into PG 13+.
        const sanitized = sql.replace(/CREATE EXTENSION IF NOT EXISTS "pgcrypto";/gi, '');
        await this.pglite.exec(sanitized);
      } else if (this.pool) {
        await this.pool.query(sql);
      }
      this.logger.log(`Applied migration: ${file}`);
    }
  }

  async seedDefaultData() {
    const existing = await this.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
    if (Number(existing.rows[0]?.count ?? 0) > 0) {
      return;
    }

    const passwordHash = await bcrypt.hash('Chauffeur@2026', 10);

    await this.withTransaction(async (tx) => {
      // Seed Dispatcher
      await tx.query(
        `INSERT INTO users (email, password_hash, full_name, role)
         VALUES ($1, $2, $3, 'DISPATCHER')
         ON CONFLICT (email) DO NOTHING`,
        ['dispatch@luxdrive.io', passwordHash, 'Sarah Jenkins (Lead Dispatcher)'],
      );

      // Seed 4 Chauffeur Drivers
      const drivers = [
        {
          id: 'DRIVER-001',
          email: 'driver1@luxdrive.io',
          name: 'Marcus Vance',
          phone: '+44 7700 900101',
          vehicleModel: 'Mercedes-Benz S-Class S580',
          vehiclePlate: 'LD26 VIP',
          status: 'ON_TRIP',
          isTracking: false,
          lat: 51.5074,
          lng: -0.1278,
          heading: 90,
          speed: 0,
        },
        {
          id: 'DRIVER-002',
          email: 'driver2@luxdrive.io',
          name: 'Elena Rostova',
          phone: '+44 7700 900102',
          vehicleModel: 'BMW 7 Series i7',
          vehiclePlate: 'LD26 EXC',
          status: 'EN_ROUTE',
          isTracking: false,
          lat: 51.5155,
          lng: -0.1419,
          heading: 135,
          speed: 11.4,
        },
        {
          id: 'DRIVER-003',
          email: 'driver3@luxdrive.io',
          name: 'Tariq Al-Mansoor',
          phone: '+44 7700 900103',
          vehicleModel: 'Range Rover Autobiography',
          vehiclePlate: 'LD26 LUX',
          status: 'AVAILABLE',
          isTracking: false,
          lat: 51.5054,
          lng: -0.0235,
          heading: 270,
          speed: 0,
        },
        {
          id: 'DRIVER-004',
          email: 'driver4@luxdrive.io',
          name: 'Liam O’Connor',
          phone: '+44 7700 900104',
          vehicleModel: 'Audi A8 L',
          vehiclePlate: 'LD26 CHV',
          status: 'OFFLINE',
          isTracking: false,
          lat: 51.4700,
          lng: -0.4543,
          heading: 45,
          speed: 0,
        },
      ];

      for (const d of drivers) {
        const userRes = await tx.query<{ id: string }>(
          `INSERT INTO users (email, password_hash, full_name, role)
           VALUES ($1, $2, $3, 'DRIVER')
           ON CONFLICT (email) DO UPDATE SET full_name = EXCLUDED.full_name
           RETURNING id`,
          [d.email, passwordHash, d.name],
        );
        const userId = userRes.rows[0].id;

        await tx.query(
          `INSERT INTO drivers (id, user_id, full_name, phone, vehicle_model, vehicle_plate, status, is_tracking, last_seen_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
           ON CONFLICT (id) DO NOTHING`,
          [d.id, userId, d.name, d.phone, d.vehicleModel, d.vehiclePlate, d.status, d.isTracking],
        );

        await tx.query(
          `INSERT INTO driver_latest_locations (driver_id, booking_id, latitude, longitude, accuracy, heading, speed, recorded_at)
           VALUES ($1, NULL, $2, $3, 8, $4, $5, NOW() - INTERVAL '2 minutes')
           ON CONFLICT (driver_id) DO NOTHING`,
          [d.id, d.lat, d.lng, d.heading, d.speed],
        );
      }

      // Seed Bookings
      const bookings = [
        {
          id: 'BOOKING-001',
          driverId: 'DRIVER-001',
          passenger: 'Arthur Pendelton (VIP)',
          pickupAddress: 'The Savoy, Strand, London',
          pickupLat: 51.5101,
          pickupLng: -0.1204,
          dropoffAddress: 'Heathrow Terminal 5 VIP Suite',
          dropoffLat: 51.4700,
          dropoffLng: -0.4880,
          status: 'IN_PROGRESS',
        },
        {
          id: 'BOOKING-002',
          driverId: 'DRIVER-002',
          passenger: 'Claire Beaumont',
          pickupAddress: 'Claridge’s, Mayfair, London',
          pickupLat: 51.5127,
          pickupLng: -0.1480,
          dropoffAddress: 'Canary Wharf One Canada Square',
          dropoffLat: 51.5050,
          dropoffLng: -0.0195,
          status: 'EN_ROUTE',
        },
        {
          id: 'BOOKING-003',
          driverId: 'DRIVER-003',
          passenger: 'Julian Mercer',
          pickupAddress: 'St Pancras International',
          pickupLat: 51.5319,
          pickupLng: -0.1263,
          dropoffAddress: 'The Ritz, Piccadilly',
          dropoffLat: 51.5071,
          dropoffLng: -0.1416,
          status: 'ASSIGNED',
        },
      ];

      for (const b of bookings) {
        await tx.query(
          `INSERT INTO bookings (
             id, driver_id, passenger_name, pickup_address, pickup_lat, pickup_lng,
             dropoff_address, dropoff_lat, dropoff_lng, status, started_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW() - INTERVAL '10 minutes')
           ON CONFLICT (id) DO NOTHING`,
          [
            b.id,
            b.driverId,
            b.passenger,
            b.pickupAddress,
            b.pickupLat,
            b.pickupLng,
            b.dropoffAddress,
            b.dropoffLat,
            b.dropoffLng,
            b.status,
          ],
        );
      }

      // Link latest locations to active bookings and seed sample route trail for DRIVER-001
      await tx.query(
        `UPDATE driver_latest_locations SET booking_id = 'BOOKING-001' WHERE driver_id = 'DRIVER-001'`,
      );
      await tx.query(
        `UPDATE driver_latest_locations SET booking_id = 'BOOKING-002' WHERE driver_id = 'DRIVER-002'`,
      );

      const sampleTrail = [
        { lat: 51.5101, lng: -0.1204, heading: 250, speed: 9.2, minsAgo: 8 },
        { lat: 51.5094, lng: -0.1230, heading: 255, speed: 11.1, minsAgo: 6 },
        { lat: 51.5085, lng: -0.1252, heading: 248, speed: 10.4, minsAgo: 4 },
        { lat: 51.5074, lng: -0.1278, heading: 260, speed: 12.5, minsAgo: 2 },
      ];

      for (const pt of sampleTrail) {
        await tx.query(
          `INSERT INTO location_history (driver_id, booking_id, latitude, longitude, accuracy, heading, speed, recorded_at)
           VALUES ('DRIVER-001', 'BOOKING-001', $1, $2, 7.5, $3, $4, NOW() - ($5 || ' minutes')::interval)
           ON CONFLICT (driver_id, recorded_at) DO NOTHING`,
          [pt.lat, pt.lng, pt.heading, pt.speed, String(pt.minsAgo)],
        );
      }
    });

    this.logger.log('Seeded demo dispatcher, 4 chauffeurs, 3 bookings, and initial route trail');
  }
}

