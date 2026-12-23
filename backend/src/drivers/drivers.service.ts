import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthenticatedUser } from '../auth/auth.types';
import { CacheService } from '../cache/cache.module';
import { haversineDistanceMeters } from '../common/utils/geo.util';
import { DatabaseService } from '../database/database.service';
import { DispatchGateway } from '../realtime/dispatch.gateway';
import { UpdateDriverStatusDto } from './dto/update-driver-status.dto';

interface DriverLocationRow {
  driver_id: string;
  full_name: string;
  phone: string;
  vehicle_model: string;
  vehicle_plate: string;
  status: string;
  is_tracking: boolean;
  booking_id: string | null;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  heading: number | null;
  speed: number | null;
  recorded_at: string | Date | null;
  received_at: string | Date | null;
}

interface HistoryRow {
  id: string;
  driver_id: string;
  booking_id: string | null;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  heading: number | null;
  speed: number | null;
  recorded_at: string | Date;
  received_at: string | Date;
  is_out_of_order: boolean;
}

@Injectable()
export class DriversService {
  private readonly staleThresholdSeconds: number;

  constructor(
    private readonly db: DatabaseService,
    private readonly cache: CacheService,
    private readonly gateway: DispatchGateway,
    private readonly configService: ConfigService,
  ) {
    this.staleThresholdSeconds = Number(
      this.configService.get<string>('STALE_LOCATION_THRESHOLD_SECONDS', '30'),
    );
  }

  async getDriverLocation(driverId: string, actor: AuthenticatedUser) {
    if (actor.role === 'DRIVER' && actor.driverId !== driverId) {
      throw new ForbiddenException({
        errorCode: 'FORBIDDEN_DRIVER_ACCESS',
        message: 'Drivers can only view their own location',
      });
    }

    const res = await this.db.query<DriverLocationRow>(
      `SELECT d.id AS driver_id, d.full_name, d.phone, d.vehicle_model, d.vehicle_plate,
              d.status, d.is_tracking,
              l.booking_id, l.latitude, l.longitude, l.accuracy, l.heading, l.speed,
              l.recorded_at, l.received_at
       FROM drivers d
       LEFT JOIN driver_latest_locations l ON l.driver_id = d.id
       WHERE d.id = $1
       LIMIT 1`,
      [driverId],
    );

    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException({
        errorCode: 'DRIVER_NOT_FOUND',
        message: `Driver ${driverId} does not exist`,
      });
    }

    const cached = await this.cache.getLatestLocation(driverId);
    const location = cached
      ? {
          bookingId: cached.bookingId,
          latitude: cached.latitude,
          longitude: cached.longitude,
          accuracy: cached.accuracy,
          heading: cached.heading,
          speed: cached.speed,
          recordedAt: cached.recordedAt,
          receivedAt: cached.receivedAt,
          source: 'cache' as const,
        }
      : row.latitude !== null && row.longitude !== null
        ? {
            bookingId: row.booking_id,
            latitude: Number(row.latitude),
            longitude: Number(row.longitude),
            accuracy: row.accuracy !== null ? Number(row.accuracy) : null,
            heading: row.heading !== null ? Number(row.heading) : null,
            speed: row.speed !== null ? Number(row.speed) : null,
            recordedAt: row.recorded_at ? new Date(row.recorded_at).toISOString() : null,
            receivedAt: row.received_at ? new Date(row.received_at).toISOString() : null,
            source: 'database' as const,
          }
        : null;

    const isStale = location?.recordedAt
      ? (Date.now() - Date.parse(location.recordedAt)) / 1000 > this.staleThresholdSeconds
      : true;

    return {
      driverId: row.driver_id,
      fullName: row.full_name,
      phone: row.phone,
      vehicleModel: row.vehicle_model,
      vehiclePlate: row.vehicle_plate,
      status: row.status,
      isTracking: row.is_tracking,
      isStale,
      location,
    };
  }

  async getDriverHistory(
    driverId: string,
    actor: AuthenticatedUser,
    filters: { bookingId?: string; from?: string; to?: string; limit?: number },
  ) {
    if (actor.role === 'DRIVER' && actor.driverId !== driverId) {
      throw new ForbiddenException({
        errorCode: 'FORBIDDEN_DRIVER_ACCESS',
        message: 'Drivers can only view their own location history',
      });
    }

    const exists = await this.db.query<{ id: string }>(
      `SELECT id FROM drivers WHERE id = $1 LIMIT 1`,
      [driverId],
    );
    if (!exists.rows[0]) {
      throw new NotFoundException({
        errorCode: 'DRIVER_NOT_FOUND',
        message: `Driver ${driverId} does not exist`,
      });
    }

    const conditions = ['driver_id = $1'];
    const params: unknown[] = [driverId];

    if (filters.bookingId) {
      params.push(filters.bookingId);
      conditions.push(`booking_id = $${params.length}`);
    }
    if (filters.from) {
      params.push(new Date(filters.from).toISOString());
      conditions.push(`recorded_at >= $${params.length}::timestamptz`);
    }
    if (filters.to) {
      params.push(new Date(filters.to).toISOString());
      conditions.push(`recorded_at <= $${params.length}::timestamptz`);
    }

    const safeLimit = Math.min(Math.max(Number(filters.limit ?? 500), 1), 2000);
    params.push(safeLimit);

    const sql = `
      SELECT id, driver_id, booking_id, latitude, longitude, accuracy, heading, speed,
             recorded_at, received_at, is_out_of_order
      FROM location_history
      WHERE ${conditions.join(' AND ')}
      ORDER BY recorded_at ASC
      LIMIT $${params.length}
    `;

    const res = await this.db.query<HistoryRow>(sql, params);
    const points = res.rows.map((r) => ({
      id: Number(r.id),
      driverId: r.driver_id,
      bookingId: r.booking_id,
      latitude: Number(r.latitude),
      longitude: Number(r.longitude),
      accuracy: r.accuracy !== null ? Number(r.accuracy) : null,
      heading: r.heading !== null ? Number(r.heading) : null,
      speed: r.speed !== null ? Number(r.speed) : null,
      recordedAt: new Date(r.recorded_at).toISOString(),
      receivedAt: new Date(r.received_at).toISOString(),
      isOutOfOrder: r.is_out_of_order,
    }));

    let totalDistanceMeters = 0;
    for (let i = 1; i < points.length; i++) {
      totalDistanceMeters += haversineDistanceMeters(
        { latitude: points[i - 1].latitude, longitude: points[i - 1].longitude },
        { latitude: points[i].latitude, longitude: points[i].longitude },
      );
    }

    return {
      driverId,
      bookingId: filters.bookingId ?? null,
      pointCount: points.length,
      totalDistanceMeters: Math.round(totalDistanceMeters),
      points,
    };
  }

  async updateDriverStatus(
    driverId: string,
    dto: UpdateDriverStatusDto,
    actor: AuthenticatedUser,
  ) {
    if (actor.role === 'DRIVER' && actor.driverId !== driverId) {
      throw new ForbiddenException({
        errorCode: 'FORBIDDEN_DRIVER_ACCESS',
        message: 'Drivers can only update their own status',
      });
    }

    const nextTracking =
      dto.status === 'OFFLINE' ? false : (dto.isTracking ?? undefined);

    const res = await this.db.query<{
      id: string;
      status: string;
      is_tracking: boolean;
      updated_at: string | Date;
    }>(
      `UPDATE drivers
       SET status = $2,
           is_tracking = COALESCE($3, is_tracking),
           last_seen_at = NOW(),
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, status, is_tracking, updated_at`,
      [driverId, dto.status, nextTracking ?? null],
    );

    const updated = res.rows[0];
    if (!updated) {
      throw new NotFoundException({
        errorCode: 'DRIVER_NOT_FOUND',
        message: `Driver ${driverId} does not exist`,
      });
    }

    const payload = {
      driverId: updated.id,
      status: updated.status,
      isTracking: updated.is_tracking,
      updatedAt: new Date(updated.updated_at).toISOString(),
    };

    this.gateway.broadcastDriverStatusChange(payload);
    return payload;
  }
}

