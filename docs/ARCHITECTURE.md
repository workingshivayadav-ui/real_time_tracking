# System Architecture, Performance & Scalability

## 1. End-to-End Data Flow

```mermaid
flowchart LR
    DriverApp["Driver Mobile Web App\n(Geolocation API + Offline Queue)"]
    Sim["Fleet Load / Demo Simulator"]
    NestAPI["NestJS REST API\n(JWT + ValidationPipe + Throttler)"]
    Cache["Redis / In-Memory Hot Cache\n(Latest Pos + Dedup Keys)"]
    PG["PostgreSQL\n(driver_latest_locations + location_history)"]
    Gateway["Socket.IO DispatchGateway\n(Authenticated Rooms)"]
    Dashboard["Next.js Dispatch Dashboard\n(Leaflet Map + Route Replay)"]

    DriverApp -- "POST /api/v1/drivers/location\nPOST /api/v1/drivers/location/batch" --> NestAPI
    Sim -- "HTTPS / JWT" --> NestAPI
    NestAPI -- "NX Dedup + Latest Snapshot" --> Cache
    NestAPI -- "Transactional UPSERT & Append" --> PG
    NestAPI -- "Broadcast if newer" --> Gateway
    Gateway -- "driver:location_updated\n(dispatchers room)" --> Dashboard
    Dashboard -- "GET /dispatch/live-drivers\nGET /drivers/:id/history" --> NestAPI
```

---

## 2. Database Design Decisions

1. **Hot Snapshot vs. Cold Append-Only History Split**:
   - `driver_latest_locations` keeps **at most 1 row per driver** (`driver_id` PK). Dashboard `GET /api/v1/dispatch/live-drivers` joins this tiny table with `drivers` and active `bookings` rather than scanning millions of rows in `location_history`.
   - `location_history` stores the complete telemetry trail indexed by `(driver_id, recorded_at DESC)` and partial index `(booking_id, recorded_at ASC) WHERE booking_id IS NOT NULL`.
2. **Database-Level Monotonicity & Deduplication**:
   - `uq_location_history_driver_recorded UNIQUE (driver_id, recorded_at)` guarantees idempotency via `ON CONFLICT DO NOTHING`.
   - `driver_latest_locations` uses an atomic conditional upsert:
     `ON CONFLICT (driver_id) DO UPDATE ... WHERE driver_latest_locations.recorded_at < EXCLUDED.recorded_at`.
     Even under concurrent requests or delayed offline flushes, an older GPS fix **cannot overwrite** a newer live position.

---

## 3. Reliability, Network Recovery & Stale Data Handling

- **Driver-Side Offline Buffering**: When `navigator.onLine` is `false` or a network/5xx failure occurs, the driver app pushes GPS fixes into `localStorage` (`luxdrive_offline_gps_queue_v1`, capped at 200 points). Upon network recovery, it flushes them chronologically via `POST /api/v1/drivers/location/batch`.
- **Out-of-Order Tolerance**: Delayed points (`recordedAt <= latest.recordedAt`) are preserved in `location_history` with `is_out_of_order = TRUE` for complete route reconstruction, while skipping live marker updates and Socket.IO broadcasts so map markers never jump backward.
- **Staleness Detection**: Both backend (`STALE_LOCATION_THRESHOLD_SECONDS=30`) and frontend compute whether `now - recordedAt > 30s`, visually marking stale drivers so dispatchers know when a vehicle is showing its last known fix (e.g., in an underground tunnel).

---

## 4. Scaling to 1,000+ Active Drivers

At **1,000 active drivers** sending updates every **5 seconds**, ingestion load is:
- **200 location writes/sec** sustained (`1,000 / 5s`), peaking around ~500 req/s during reconnection bursts.

How this architecture scales cleanly to 1,000–10,000+ drivers:

1. **Redis Hot Cache + Pub/Sub Adapter**:
   - Latest driver positions and deduplication keys live in Redis (`O(1)` read/write), eliminating database reads during ingestion and serving dashboard snapshots without hitting `location_history`.
   - Multiple stateless NestJS backend replicas share WebSocket broadcasts via `@socket.io/redis-adapter`.
2. **PostgreSQL Time-Range Partitioning & Write Batching**:
   - `location_history` is structured for monthly/weekly native PostgreSQL `PARTITION BY RANGE (recorded_at)` so old partitions can be archived/dropped instantaneously without vacuum bloat.
   - At 1,000+ drivers, history inserts can be buffered in a lightweight worker queue (e.g., BullMQ / Kafka) and bulk-inserted (`COPY` or multi-row `INSERT`) every 1–2 seconds, reducing DB IOPS by 10–50x while Redis + Socket.IO keep sub-100ms real-time map updates.
3. **WebSocket Viewport / Room Scoping & Payload Throttling**:
   - Dispatchers currently join the `dispatchers` room. For mega-fleets, shard rooms by city/region (`region:london`) or map bounding box (`geohash` prefixes), and coalesce high-frequency updates into 1-second micro-batches to keep browser DOM/Leaflet rendering smooth at 60 FPS.

---

## 5. Mobile Background GPS Considerations (React Native / Native iOS & Android)

Since this prototype uses a browser-based Next.js Driver App (`navigator.geolocation`), production mobile apps face OS background restrictions. In a native/React Native chauffeur app:
- **iOS**: Enable `UIBackgroundModes: location`, `allowsBackgroundLocationUpdates = true`, and `pausesLocationUpdatesAutomatically = false` with "Always" authorization.
- **Android**: Run a **Foreground Service** with a persistent notification (`FOREGROUND_SERVICE_LOCATION`) and `FusedLocationProviderClient` to prevent Doze mode from throttling updates.
- **Battery Optimization**: Use significant-location-change / stationary detection (`speed < 0.5 m/s`) to back off from 5s to 30s intervals when parked, and batch uploads over HTTP/2 when cellular signal is weak.

---

## 6. Known Limitations & Future Improvements

- **Map Routing & Traffic ETA**: Current ETA uses Haversine distance with a `1.25x` urban road curvature factor; production should integrate OSRM, Mapbox Directions, or Google Routes API for turn-by-turn polylines and live traffic ETA.
- **Authentication Refresh Tokens**: Currently uses a 12h JWT; production should add short-lived access tokens + rotating refresh tokens and driver device binding.
- **Polygon Geofences**: Current geofences are circular radii; upgrading PostgreSQL with **PostGIS** (`GEOMETRY(Polygon, 4326)` + `ST_Contains`) enables arbitrary airport terminal and congestion zone polygons.

