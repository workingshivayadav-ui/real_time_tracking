import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CacheService } from '../cache/cache.module';
import { estimateEta, GeofenceZone, matchGeofences } from '../common/utils/geo.util';
import { DatabaseService } from '../database/database.service';

interface LiveDriverQueryRow {
  driver_id: string;
  full_name: string;
  phone: string;
  vehicle_model: string;
  vehicle_plate: string;
  driver_status: string;
  is_tracking: boolean;
  last_seen_at: string | Date | null;
  booking_id: string | null;
  booking_status: string | null;
  passenger_name: string | null;
  pickup_address: string | null;
  pickup_lat: number | null;
  pickup_lng: number | null;
  dropoff_address: string | null;
  dropoff_lat: number | null;
  dropoff_lng: number | null;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  heading: number | null;
  speed: number | null;
  recorded_at: string | Date | null;
  received_at: string | Date | null;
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

@Injectable()
export class DispatchService {
  private readonly staleThresholdSeconds: number;

  constructor(
    private readonly db: DatabaseService,
    private readonly cache: CacheService,
    private readonly configService: ConfigService,
  ) {
    this.staleThresholdSeconds = Number(
      this.configService.get<string>('STALE_LOCATION_THRESHOLD_SECONDS', '30'),
    );
  }

  async getGeofences(): Promise<GeofenceZone[]> {
    const res = await this.db.query<GeofenceRow>(
      `SELECT id, name, zone_type, center_lat, center_lng, radius_meters, color
       FROM geofences
       ORDER BY name ASC`,
    );
    return res.rows.map((z) => ({
      id: z.id,
      name: z.name,
      zoneType: z.zone_type,
      centerLat: Number(z.center_lat),
      centerLng: Number(z.center_lng),
      radiusMeters: Number(z.radius_meters),
      color: z.color,
    }));
  }

  async getLiveDrivers(filters: { status?: string; search?: string }) {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filters.status && filters.status !== 'ALL') {
      params.push(filters.status.toUpperCase());
      conditions.push(`d.status = $${params.length}`);
    }

    if (filters.search && filters.search.trim().length > 0) {
      params.push(`%${filters.search.trim().toLowerCase()}%`);
      const p = `$${params.length}`;
      conditions.push(
        `(LOWER(d.id) LIKE ${p} OR LOWER(d.full_name) LIKE ${p} OR LOWER(COALESCE(b.id, '')) LIKE ${p} OR LOWER(COALESCE(b.passenger_name, '')) LIKE ${p})`,
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const sql = `
      SELECT
        d.id AS driver_id,
        d.full_name,
        d.phone,
        d.vehicle_model,
        d.vehicle_plate,
        d.status AS driver_status,
        d.is_tracking,
        d.last_seen_at,
        b.id AS booking_id,
        b.status AS booking_status,
        b.passenger_name,
        b.pickup_address,
        b.pickup_lat,
        b.pickup_lng,
        b.dropoff_address,
        b.dropoff_lat,
        b.dropoff_lng,
        l.latitude,
        l.longitude,
        l.accuracy,
        l.heading,
        l.speed,
        l.recorded_at,
        l.received_at
      FROM drivers d
      LEFT JOIN LATERAL (
        SELECT * FROM bookings
        WHERE driver_id = d.id AND status IN ('ASSIGNED', 'EN_ROUTE', 'IN_PROGRESS')
        ORDER BY created_at DESC
        LIMIT 1
      ) b ON TRUE
      LEFT JOIN driver_latest_locations l ON l.driver_id = d.id
      ${whereClause}
      ORDER BY
        CASE d.status
          WHEN 'ON_TRIP' THEN 1
          WHEN 'EN_ROUTE' THEN 2
          WHEN 'AVAILABLE' THEN 3
          ELSE 4
        END,
        d.id ASC
    `;

    const [driversRes, zones] = await Promise.all([
      this.db.query<LiveDriverQueryRow>(sql, params),
      this.getGeofences(),
    ]);

    const nowMs = Date.now();
    const drivers = await Promise.all(
      driversRes.rows.map(async (r) => {
        const cached = await this.cache.getLatestLocation(r.driver_id);

        const lat = cached ? cached.latitude : r.latitude !== null ? Number(r.latitude) : null;
        const lng = cached ? cached.longitude : r.longitude !== null ? Number(r.longitude) : null;
        const accuracy = cached
          ? cached.accuracy
          : r.accuracy !== null
            ? Number(r.accuracy)
            : null;
        const heading = cached
          ? cached.heading
          : r.heading !== null
            ? Number(r.heading)
            : null;
        const speed = cached ? cached.speed : r.speed !== null ? Number(r.speed) : null;
        const recordedAt = cached
          ? cached.recordedAt
          : r.recorded_at
            ? new Date(r.recorded_at).toISOString()
            : null;
        const receivedAt = cached
          ? cached.receivedAt
          : r.received_at
            ? new Date(r.received_at).toISOString()
            : null;

        const isStale = recordedAt
          ? (nowMs - Date.parse(recordedAt)) / 1000 > this.staleThresholdSeconds
          : true;

        const activeGeofences =
          lat !== null && lng !== null
            ? matchGeofences({ latitude: lat, longitude: lng }, zones).map((z) => ({
                id: z.id,
                name: z.name,
                zoneType: z.zoneType,
              }))
            : [];

        const eta =
          lat !== null &&
          lng !== null &&
          r.dropoff_lat !== null &&
          r.dropoff_lng !== null
            ? estimateEta(
                { latitude: lat, longitude: lng },
                { latitude: Number(r.dropoff_lat), longitude: Number(r.dropoff_lng) },
                speed,
              )
            : null;

        return {
          driverId: r.driver_id,
          fullName: r.full_name,
          phone: r.phone,
          vehicleModel: r.vehicle_model,
          vehiclePlate: r.vehicle_plate,
          status: r.driver_status,
          isTracking: r.is_tracking,
          isStale,
          lastSeenAt: r.last_seen_at ? new Date(r.last_seen_at).toISOString() : null,
          activeBooking: r.booking_id
            ? {
                id: r.booking_id,
                status: r.booking_status,
                passengerName: r.passenger_name,
                pickupAddress: r.pickup_address,
                pickupLat: Number(r.pickup_lat),
                pickupLng: Number(r.pickup_lng),
                dropoffAddress: r.dropoff_address,
                dropoffLat: Number(r.dropoff_lat),
                dropoffLng: Number(r.dropoff_lng),
              }
            : null,
          location:
            lat !== null && lng !== null
              ? {
                  bookingId: cached ? cached.bookingId : r.booking_id,
                  latitude: lat,
                  longitude: lng,
                  accuracy,
                  heading,
                  speed,
                  recordedAt,
                  receivedAt,
                }
              : null,
          geofences: activeGeofences,
          eta,
        };
      }),
    );

    return {
      count: drivers.length,
      serverTime: new Date().toISOString(),
      drivers,
    };
  }
}

