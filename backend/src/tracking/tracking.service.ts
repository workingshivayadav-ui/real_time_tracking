import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AuthenticatedUser } from '../auth/auth.types';
import { CacheService } from '../cache/cache.module';
import { estimateEta, GeofenceZone, matchGeofences } from '../common/utils/geo.util';
import { DatabaseService } from '../database/database.service';
import { DispatchGateway } from '../realtime/dispatch.gateway';
import { SubmitLocationDto } from './dto/submit-location.dto';

interface DriverRow {
  id: string;
  full_name: string;
  status: string;
  is_tracking: boolean;
}

interface BookingRow {
  id: string;
  driver_id: string | null;
  status: string;
  dropoff_lat: number;
  dropoff_lng: number;
}

interface GeofenceRow {
  id: string;
  name: string;
  zone_type: string;
  center_lat: number;
  center_lng: number;
  radius_meters: number;
  color: string;
}

export interface IngestResult {
  accepted: boolean;
  deduplicated: boolean;
  isOutOfOrder: boolean;
  latestUpdated: boolean;
  driverId: string;
  bookingId: string | null;
  recordedAt: string;
  receivedAt: string;
  geofences: Array<{ id: string; name: string; zoneType: string }>;
}

const ACTIVE_BOOKING_STATUSES = new Set(['ASSIGNED', 'EN_ROUTE', 'IN_PROGRESS']);
const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000; // 5 minutes

@Injectable()
export class TrackingService {
  private readonly logger = new Logger(TrackingService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly cache: CacheService,
    private readonly gateway: DispatchGateway,
  ) {}

  async ingestLocation(dto: SubmitLocationDto, actor: AuthenticatedUser): Promise<IngestResult> {
    // 1. Authorization: Driver can only publish telemetry for their own driverId
    if (actor.role === 'DRIVER' && actor.driverId !== dto.driverId) {
      throw new ForbiddenException({
        errorCode: 'DRIVER_ID_MISMATCH',
        message: `Driver ${actor.driverId} is not authorized to submit location for ${dto.driverId}`,
      });
    }

    // 2. Timestamp sanity check (reject impossibly future-dated payloads)
    const recordedMs = Date.parse(dto.recordedAt);
    if (Number.isNaN(recordedMs)) {
      throw new BadRequestException({
        errorCode: 'INVALID_TIMESTAMP',
        message: 'recordedAt must be a valid ISO-8601 timestamp',
      });
    }
    if (recordedMs > Date.now() + MAX_FUTURE_SKEW_MS) {
      throw new BadRequestException({
        errorCode: 'FUTURE_TIMESTAMP_REJECTED',
        message: 'recordedAt cannot be more than 5 minutes in the future',
      });
    }
    const recordedIso = new Date(recordedMs).toISOString();

    // 3. Validate driver exists
    const driverRes = await this.db.query<DriverRow>(
      `SELECT id, full_name, status, is_tracking FROM drivers WHERE id = $1 LIMIT 1`,
      [dto.driverId],
    );
    const driver = driverRes.rows[0];
    if (!driver) {
      throw new NotFoundException({
        errorCode: 'DRIVER_NOT_FOUND',
        message: `Driver ${dto.driverId} does not exist`,
      });
    }

    // 4. Validate driver/booking association when bookingId is supplied
    let booking: BookingRow | null = null;
    if (dto.bookingId) {
      const bookingRes = await this.db.query<BookingRow>(
        `SELECT id, driver_id, status, dropoff_lat, dropoff_lng
         FROM bookings WHERE id = $1 LIMIT 1`,
        [dto.bookingId],
      );
      booking = bookingRes.rows[0] ?? null;
      if (!booking) {
        throw new NotFoundException({
          errorCode: 'BOOKING_NOT_FOUND',
          message: `Booking ${dto.bookingId} does not exist`,
        });
      }
      if (booking.driver_id !== dto.driverId) {
        throw new ForbiddenException({
          errorCode: 'BOOKING_DRIVER_MISMATCH',
          message: `Booking ${dto.bookingId} is not assigned to driver ${dto.driverId}`,
        });
      }
      if (!ACTIVE_BOOKING_STATUSES.has(booking.status)) {
        throw new ConflictException({
          errorCode: 'BOOKING_NOT_ACTIVE',
          message: `Booking ${dto.bookingId} is ${booking.status}; active tracking is stopped`,
        });
      }
    }

    const receivedIso = new Date().toISOString();

    // 5. Fast duplicate check in Redis / in-memory cache
    const isFreshKey = await this.cache.markAndCheckDedup(dto.driverId, recordedIso);
    if (!isFreshKey) {
      return {
        accepted: true,
        deduplicated: true,
        isOutOfOrder: false,
        latestUpdated: false,
        driverId: dto.driverId,
        bookingId: dto.bookingId ?? null,
        recordedAt: recordedIso,
        receivedAt: receivedIso,
        geofences: [],
      };
    }

    // 6. Check current latest recordedAt to detect out-of-order updates
    const cachedLatest = await this.cache.getLatestLocation(dto.driverId);
    let currentLatestMs = cachedLatest ? Date.parse(cachedLatest.recordedAt) : null;

    if (currentLatestMs === null) {
      const latestDbRes = await this.db.query<{ recorded_at: string | Date }>(
        `SELECT recorded_at FROM driver_latest_locations WHERE driver_id = $1 LIMIT 1`,
        [dto.driverId],
      );
      if (latestDbRes.rows[0]) {
        currentLatestMs = new Date(latestDbRes.rows[0].recorded_at).getTime();
      }
    }

    const isOutOfOrder = currentLatestMs !== null && recordedMs <= currentLatestMs;

    // 7. Atomic DB write: insert into location_history (with ON CONFLICT dedup)
    //    and conditionally upsert driver_latest_locations ONLY if newer!
    let insertedHistory = false;
    let latestUpdated = false;

    await this.db.withTransaction(async (tx) => {
      const histRes = await tx.query<{ id: string }>(
        `INSERT INTO location_history (
           driver_id, booking_id, latitude, longitude, accuracy, heading, speed, recorded_at, is_out_of_order
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9)
         ON CONFLICT (driver_id, recorded_at) DO NOTHING
         RETURNING id`,
        [
          dto.driverId,
          dto.bookingId ?? null,
          dto.latitude,
          dto.longitude,
          dto.accuracy ?? null,
          dto.heading ?? null,
          dto.speed ?? null,
          recordedIso,
          isOutOfOrder,
        ],
      );
      insertedHistory = (histRes.rows?.length ?? 0) > 0;

      if (insertedHistory && !isOutOfOrder) {
        const upsertRes = await tx.query<{ driver_id: string }>(
          `INSERT INTO driver_latest_locations (
             driver_id, booking_id, latitude, longitude, accuracy, heading, speed, recorded_at, received_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, NOW())
           ON CONFLICT (driver_id) DO UPDATE SET
             booking_id = EXCLUDED.booking_id,
             latitude = EXCLUDED.latitude,
             longitude = EXCLUDED.longitude,
             accuracy = EXCLUDED.accuracy,
             heading = EXCLUDED.heading,
             speed = EXCLUDED.speed,
             recorded_at = EXCLUDED.recorded_at,
             received_at = NOW()
           WHERE driver_latest_locations.recorded_at < EXCLUDED.recorded_at
           RETURNING driver_id`,
          [
            dto.driverId,
            dto.bookingId ?? null,
            dto.latitude,
            dto.longitude,
            dto.accuracy ?? null,
            dto.heading ?? null,
            dto.speed ?? null,
            recordedIso,
          ],
        );
        latestUpdated = (upsertRes.rows?.length ?? 0) > 0;

        await tx.query(
          `UPDATE drivers
           SET is_tracking = TRUE,
               last_seen_at = NOW(),
               status = CASE WHEN status = 'OFFLINE' THEN 'AVAILABLE' ELSE status END,
               updated_at = NOW()
           WHERE id = $1`,
          [dto.driverId],
        );
      }
    });

    if (!insertedHistory) {
      return {
        accepted: true,
        deduplicated: true,
        isOutOfOrder: false,
        latestUpdated: false,
        driverId: dto.driverId,
        bookingId: dto.bookingId ?? null,
        recordedAt: recordedIso,
        receivedAt: receivedIso,
        geofences: [],
      };
    }

    // 8. Evaluate geofences & ETA
    const geofenceRes = await this.db.query<GeofenceRow>(
      `SELECT id, name, zone_type, center_lat, center_lng, radius_meters, color FROM geofences`,
    );
    const zones: GeofenceZone[] = geofenceRes.rows.map((z) => ({
      id: z.id,
      name: z.name,
      zoneType: z.zone_type,
      centerLat: Number(z.center_lat),
      centerLng: Number(z.center_lng),
      radiusMeters: Number(z.radius_meters),
      color: z.color,
    }));
    const matchedZones = matchGeofences(
      { latitude: dto.latitude, longitude: dto.longitude },
      zones,
    ).map((z) => ({ id: z.id, name: z.name, zoneType: z.zoneType }));

    const eta = booking
      ? estimateEta(
          { latitude: dto.latitude, longitude: dto.longitude },
          { latitude: Number(booking.dropoff_lat), longitude: Number(booking.dropoff_lng) },
          dto.speed,
        )
      : null;

    // 9. Update hot cache and broadcast over Socket.IO ONLY when latest position advanced
    if (latestUpdated) {
      await this.cache.setLatestLocation({
        driverId: dto.driverId,
        bookingId: dto.bookingId ?? null,
        latitude: dto.latitude,
        longitude: dto.longitude,
        accuracy: dto.accuracy ?? null,
        heading: dto.heading ?? null,
        speed: dto.speed ?? null,
        recordedAt: recordedIso,
        receivedAt: receivedIso,
      });

      this.gateway.broadcastLocationUpdate({
        driverId: dto.driverId,
        driverName: driver.full_name,
        driverStatus: driver.status === 'OFFLINE' ? 'AVAILABLE' : driver.status,
        isTracking: true,
        bookingId: dto.bookingId ?? null,
        latitude: dto.latitude,
        longitude: dto.longitude,
        accuracy: dto.accuracy ?? null,
        heading: dto.heading ?? null,
        speed: dto.speed ?? null,
        recordedAt: recordedIso,
        receivedAt: receivedIso,
        geofences: matchedZones,
        eta,
      });
    } else if (isOutOfOrder) {
      this.logger.debug(
        `Stored out-of-order point for ${dto.driverId} (${recordedIso} <= latest) without regressing live marker`,
      );
    }

    return {
      accepted: true,
      deduplicated: false,
      isOutOfOrder,
      latestUpdated,
      driverId: dto.driverId,
      bookingId: dto.bookingId ?? null,
      recordedAt: recordedIso,
      receivedAt: receivedIso,
      geofences: matchedZones,
    };
  }

  async ingestBatch(updates: SubmitLocationDto[], actor: AuthenticatedUser) {
    // Sort chronologically so buffered offline updates advance latest position smoothly
    const sorted = [...updates].sort(
      (a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt),
    );
    const results: IngestResult[] = [];
    for (const item of sorted) {
      results.push(await this.ingestLocation(item, actor));
    }
    return {
      processed: results.length,
      latestUpdatedCount: results.filter((r) => r.latestUpdated).length,
      deduplicatedCount: results.filter((r) => r.deduplicated).length,
      outOfOrderCount: results.filter((r) => r.isOutOfOrder).length,
      results,
    };
  }
}

