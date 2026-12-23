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
const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;

@Injectable()
export class TrackingService {
  private readonly logger = new Logger(TrackingService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly cache: CacheService,
    private readonly gateway: DispatchGateway,
  ) {}

  async ingestLocation(dto: SubmitLocationDto, actor: AuthenticatedUser): Promise<IngestResult> {
    const { recordedMs, recordedIso } = this.parseRecordedAt(dto.recordedAt);
    const { driver, booking } = await this.validateOwnershipAndAssignment(dto, actor);
    const receivedIso = new Date().toISOString();

    const isFresh = await this.cache.markAndCheckDedup(dto.driverId, recordedIso);
    if (!isFresh) {
      return this.deduplicatedResponse(dto.driverId, dto.bookingId ?? null, recordedIso, receivedIso);
    }

    const latestMs = await this.getLatestRecordedMs(dto.driverId);
    const isOutOfOrder = latestMs !== null && recordedMs <= latestMs;

    const { insertedHistory, latestUpdated } = await this.persistTelemetry(
      dto,
      recordedIso,
      isOutOfOrder,
    );

    if (!insertedHistory) {
      return this.deduplicatedResponse(dto.driverId, dto.bookingId ?? null, recordedIso, receivedIso);
    }

    const matchedZones = await this.evaluateGeofences(dto.latitude, dto.longitude);
    const eta = booking
      ? estimateEta(
          { latitude: dto.latitude, longitude: dto.longitude },
          { latitude: Number(booking.dropoff_lat), longitude: Number(booking.dropoff_lng) },
          dto.speed,
        )
      : null;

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
        `Archived delayed point for ${dto.driverId} (${recordedIso}) without moving live marker`,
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
    // Replay buffered offline fixes chronologically so live state advances monotonically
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

  private parseRecordedAt(recordedAt: string) {
    const recordedMs = Date.parse(recordedAt);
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
    return { recordedMs, recordedIso: new Date(recordedMs).toISOString() };
  }

  private async validateOwnershipAndAssignment(dto: SubmitLocationDto, actor: AuthenticatedUser) {
    if (actor.role === 'DRIVER' && actor.driverId !== dto.driverId) {
      throw new ForbiddenException({
        errorCode: 'DRIVER_ID_MISMATCH',
        message: `Driver ${actor.driverId} is not authorized to submit location for ${dto.driverId}`,
      });
    }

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

    let booking: BookingRow | null = null;
    if (dto.bookingId) {
      const bookingRes = await this.db.query<BookingRow>(
        `SELECT id, driver_id, status, dropoff_lat, dropoff_lng FROM bookings WHERE id = $1 LIMIT 1`,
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

    return { driver, booking };
  }

  private async getLatestRecordedMs(driverId: string): Promise<number | null> {
    const cached = await this.cache.getLatestLocation(driverId);
    if (cached) return Date.parse(cached.recordedAt);

    const latestDbRes = await this.db.query<{ recorded_at: string | Date }>(
      `SELECT recorded_at FROM driver_latest_locations WHERE driver_id = $1 LIMIT 1`,
      [driverId],
    );
    return latestDbRes.rows[0] ? new Date(latestDbRes.rows[0].recorded_at).getTime() : null;
  }

  private async persistTelemetry(
    dto: SubmitLocationDto,
    recordedIso: string,
    isOutOfOrder: boolean,
  ) {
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
        // Conditional upsert guarantees concurrent out-of-order requests never overwrite newer coordinates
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

    return { insertedHistory, latestUpdated };
  }

  private async evaluateGeofences(latitude: number, longitude: number) {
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
    return matchGeofences({ latitude, longitude }, zones).map((z) => ({
      id: z.id,
      name: z.name,
      zoneType: z.zoneType,
    }));
  }

  private deduplicatedResponse(
    driverId: string,
    bookingId: string | null,
    recordedAt: string,
    receivedAt: string,
  ): IngestResult {
    return {
      accepted: true,
      deduplicated: true,
      isOutOfOrder: false,
      latestUpdated: false,
      driverId,
      bookingId,
      recordedAt,
      receivedAt,
      geofences: [],
    };
  }
}
