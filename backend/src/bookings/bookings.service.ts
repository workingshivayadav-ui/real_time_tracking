import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthenticatedUser } from '../auth/auth.types';
import { DatabaseService } from '../database/database.service';
import { DispatchGateway } from '../realtime/dispatch.gateway';
import { CreateBookingDto } from './dto/create-booking.dto';

interface BookingRow {
  id: string;
  driver_id: string | null;
  passenger_name: string;
  pickup_address: string;
  pickup_lat: number;
  pickup_lng: number;
  dropoff_address: string;
  dropoff_lat: number;
  dropoff_lng: number;
  status: string;
  scheduled_at: string | Date;
  started_at: string | Date | null;
  completed_at: string | Date | null;
}

@Injectable()
export class BookingsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly gateway: DispatchGateway,
  ) {}

  private mapRow(r: BookingRow) {
    return {
      id: r.id,
      driverId: r.driver_id,
      passengerName: r.passenger_name,
      pickupAddress: r.pickup_address,
      pickupLat: Number(r.pickup_lat),
      pickupLng: Number(r.pickup_lng),
      dropoffAddress: r.dropoff_address,
      dropoffLat: Number(r.dropoff_lat),
      dropoffLng: Number(r.dropoff_lng),
      status: r.status,
      scheduledAt: new Date(r.scheduled_at).toISOString(),
      startedAt: r.started_at ? new Date(r.started_at).toISOString() : null,
      completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
    };
  }

  async listBookings(actor: AuthenticatedUser) {
    if (actor.role === 'DRIVER') {
      const res = await this.db.query<BookingRow>(
        `SELECT * FROM bookings WHERE driver_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [actor.driverId],
      );
      return res.rows.map((r) => this.mapRow(r));
    }

    const res = await this.db.query<BookingRow>(
      `SELECT * FROM bookings ORDER BY created_at DESC LIMIT 100`,
    );
    return res.rows.map((r) => this.mapRow(r));
  }

  async getMyActiveBooking(actor: AuthenticatedUser) {
    if (!actor.driverId) {
      return { booking: null };
    }
    const res = await this.db.query<BookingRow>(
      `SELECT * FROM bookings
       WHERE driver_id = $1 AND status IN ('ASSIGNED', 'EN_ROUTE', 'IN_PROGRESS')
       ORDER BY created_at DESC
       LIMIT 1`,
      [actor.driverId],
    );
    return { booking: res.rows[0] ? this.mapRow(res.rows[0]) : null };
  }

  async createBooking(dto: CreateBookingDto) {
    const id = dto.id?.trim() || `BOOKING-${Date.now().toString().slice(-6)}`;
    const driverCheck = await this.db.query<{ id: string }>(
      `SELECT id FROM drivers WHERE id = $1 LIMIT 1`,
      [dto.driverId],
    );
    if (!driverCheck.rows[0]) {
      throw new NotFoundException({
        errorCode: 'DRIVER_NOT_FOUND',
        message: `Driver ${dto.driverId} does not exist`,
      });
    }

    const res = await this.db.query<BookingRow>(
      `INSERT INTO bookings (
         id, driver_id, passenger_name, pickup_address, pickup_lat, pickup_lng,
         dropoff_address, dropoff_lat, dropoff_lng, status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'ASSIGNED')
       RETURNING *`,
      [
        id,
        dto.driverId,
        dto.passengerName,
        dto.pickupAddress,
        dto.pickupLat,
        dto.pickupLng,
        dto.dropoffAddress,
        dto.dropoffLat,
        dto.dropoffLng,
      ],
    );

    const booking = this.mapRow(res.rows[0]);
    this.gateway.broadcastBookingUpdate({
      bookingId: booking.id,
      driverId: booking.driverId,
      status: booking.status,
      updatedAt: new Date().toISOString(),
    });
    return booking;
  }

  async startBooking(bookingId: string, actor: AuthenticatedUser) {
    const existing = await this.db.query<BookingRow>(
      `SELECT * FROM bookings WHERE id = $1 LIMIT 1`,
      [bookingId],
    );
    const row = existing.rows[0];
    if (!row) {
      throw new NotFoundException({
        errorCode: 'BOOKING_NOT_FOUND',
        message: `Booking ${bookingId} does not exist`,
      });
    }
    if (actor.role === 'DRIVER' && row.driver_id !== actor.driverId) {
      throw new ForbiddenException({
        errorCode: 'FORBIDDEN_BOOKING_ACCESS',
        message: 'Cannot start a booking assigned to another driver',
      });
    }
    if (row.status === 'COMPLETED' || row.status === 'CANCELLED') {
      throw new ConflictException({
        errorCode: 'BOOKING_ALREADY_CLOSED',
        message: `Booking ${bookingId} is already ${row.status}`,
      });
    }

    let updated!: BookingRow;
    await this.db.withTransaction(async (tx) => {
      const res = await tx.query<BookingRow>(
        `UPDATE bookings
         SET status = 'IN_PROGRESS',
             started_at = COALESCE(started_at, NOW()),
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [bookingId],
      );
      updated = res.rows[0];

      if (updated.driver_id) {
        await tx.query(
          `UPDATE drivers SET status = 'ON_TRIP', is_tracking = TRUE, updated_at = NOW() WHERE id = $1`,
          [updated.driver_id],
        );
      }
    });

    const mapped = this.mapRow(updated);
    const nowIso = new Date().toISOString();
    this.gateway.broadcastBookingUpdate({
      bookingId: mapped.id,
      driverId: mapped.driverId,
      status: mapped.status,
      updatedAt: nowIso,
    });
    if (mapped.driverId) {
      this.gateway.broadcastDriverStatusChange({
        driverId: mapped.driverId,
        status: 'ON_TRIP',
        isTracking: true,
        updatedAt: nowIso,
      });
    }
    return mapped;
  }

  async completeBooking(bookingId: string, actor: AuthenticatedUser) {
    const existing = await this.db.query<BookingRow>(
      `SELECT * FROM bookings WHERE id = $1 LIMIT 1`,
      [bookingId],
    );
    const row = existing.rows[0];
    if (!row) {
      throw new NotFoundException({
        errorCode: 'BOOKING_NOT_FOUND',
        message: `Booking ${bookingId} does not exist`,
      });
    }
    if (actor.role === 'DRIVER' && row.driver_id !== actor.driverId) {
      throw new ForbiddenException({
        errorCode: 'FORBIDDEN_BOOKING_ACCESS',
        message: 'Cannot complete a booking assigned to another driver',
      });
    }
    if (row.status === 'COMPLETED') {
      return this.mapRow(row);
    }

    let updated!: BookingRow;
    await this.db.withTransaction(async (tx) => {
      const res = await tx.query<BookingRow>(
        `UPDATE bookings
         SET status = 'COMPLETED',
             completed_at = NOW(),
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [bookingId],
      );
      updated = res.rows[0];

      if (updated.driver_id) {
        await tx.query(
          `UPDATE drivers
           SET status = 'AVAILABLE',
               is_tracking = FALSE,
               updated_at = NOW()
           WHERE id = $1`,
          [updated.driver_id],
        );
      }
    });

    const mapped = this.mapRow(updated);
    const nowIso = new Date().toISOString();
    this.gateway.broadcastBookingUpdate({
      bookingId: mapped.id,
      driverId: mapped.driverId,
      status: mapped.status,
      updatedAt: nowIso,
    });
    if (mapped.driverId) {
      this.gateway.broadcastDriverStatusChange({
        driverId: mapped.driverId,
        status: 'AVAILABLE',
        isTracking: false,
        updatedAt: nowIso,
      });
    }

    return mapped;
  }
}

