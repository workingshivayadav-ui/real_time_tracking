-- ============================================================================
-- Migration 001: Real-Time Driver GPS Tracking System Schema (PostgreSQL 16+)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. Users (Authentication & RBAC for Dispatchers and Drivers)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email           VARCHAR(255) NOT NULL UNIQUE,
    password_hash   VARCHAR(255) NOT NULL,
    full_name       VARCHAR(150) NOT NULL,
    role            VARCHAR(32) NOT NULL CHECK (role IN ('DRIVER', 'DISPATCHER', 'ADMIN')),
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 2. Drivers (Chauffeur fleet profiles)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS drivers (
    id              VARCHAR(64) PRIMARY KEY, -- e.g. 'DRIVER-001'
    user_id         UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    full_name       VARCHAR(150) NOT NULL,
    phone           VARCHAR(40) NOT NULL,
    vehicle_model   VARCHAR(120) NOT NULL,
    vehicle_plate   VARCHAR(32) NOT NULL,
    status          VARCHAR(32) NOT NULL DEFAULT 'OFFLINE'
                    CHECK (status IN ('OFFLINE', 'AVAILABLE', 'EN_ROUTE', 'ON_TRIP')),
    is_tracking     BOOLEAN NOT NULL DEFAULT FALSE,
    last_seen_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_drivers_status ON drivers(status);

-- ----------------------------------------------------------------------------
-- 3. Bookings (Chauffeur dispatch assignments)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bookings (
    id                  VARCHAR(64) PRIMARY KEY, -- e.g. 'BOOKING-001'
    driver_id           VARCHAR(64) REFERENCES drivers(id) ON DELETE SET NULL,
    passenger_name      VARCHAR(150) NOT NULL,
    pickup_address      VARCHAR(255) NOT NULL,
    pickup_lat          DOUBLE PRECISION NOT NULL CHECK (pickup_lat BETWEEN -90 AND 90),
    pickup_lng          DOUBLE PRECISION NOT NULL CHECK (pickup_lng BETWEEN -180 AND 180),
    dropoff_address     VARCHAR(255) NOT NULL,
    dropoff_lat         DOUBLE PRECISION NOT NULL CHECK (dropoff_lat BETWEEN -90 AND 90),
    dropoff_lng         DOUBLE PRECISION NOT NULL CHECK (dropoff_lng BETWEEN -180 AND 180),
    status              VARCHAR(32) NOT NULL DEFAULT 'ASSIGNED'
                        CHECK (status IN ('PENDING', 'ASSIGNED', 'EN_ROUTE', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
    scheduled_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    started_at          TIMESTAMPTZ,
    completed_at        TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bookings_driver_status ON bookings(driver_id, status);

-- ----------------------------------------------------------------------------
-- 4. Driver Latest Locations (Hot 1-row-per-driver snapshot for fast reads)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS driver_latest_locations (
    driver_id       VARCHAR(64) PRIMARY KEY REFERENCES drivers(id) ON DELETE CASCADE,
    booking_id      VARCHAR(64) REFERENCES bookings(id) ON DELETE SET NULL,
    latitude        DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude       DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    accuracy        DOUBLE PRECISION CHECK (accuracy IS NULL OR accuracy >= 0),
    heading         DOUBLE PRECISION CHECK (heading IS NULL OR (heading >= 0 AND heading <= 360)),
    speed           DOUBLE PRECISION CHECK (speed IS NULL OR speed >= 0),
    recorded_at     TIMESTAMPTZ NOT NULL,
    received_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_driver_latest_recorded_at ON driver_latest_locations(recorded_at DESC);

-- ----------------------------------------------------------------------------
-- 5. Location History (Append-only telemetry trail by driver and booking)
--    Designed for time-range partitioning at scale (e.g. monthly partitions)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS location_history (
    id              BIGSERIAL PRIMARY KEY,
    driver_id       VARCHAR(64) NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
    booking_id      VARCHAR(64) REFERENCES bookings(id) ON DELETE SET NULL,
    latitude        DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude       DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    accuracy        DOUBLE PRECISION CHECK (accuracy IS NULL OR accuracy >= 0),
    heading         DOUBLE PRECISION CHECK (heading IS NULL OR (heading >= 0 AND heading <= 360)),
    speed           DOUBLE PRECISION CHECK (speed IS NULL OR speed >= 0),
    recorded_at     TIMESTAMPTZ NOT NULL,
    received_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    is_out_of_order BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT uq_location_history_driver_recorded UNIQUE (driver_id, recorded_at)
);

CREATE INDEX IF NOT EXISTS idx_location_history_driver_time
    ON location_history(driver_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_location_history_booking_time
    ON location_history(booking_id, recorded_at ASC)
    WHERE booking_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 6. Geofences (Bonus: Chauffeur pickup/airport zones)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS geofences (
    id              VARCHAR(64) PRIMARY KEY,
    name            VARCHAR(120) NOT NULL,
    zone_type       VARCHAR(32) NOT NULL CHECK (zone_type IN ('AIRPORT', 'VIP_HUB', 'CITY_CENTER')),
    center_lat      DOUBLE PRECISION NOT NULL CHECK (center_lat BETWEEN -90 AND 90),
    center_lng      DOUBLE PRECISION NOT NULL CHECK (center_lng BETWEEN -180 AND 180),
    radius_meters   DOUBLE PRECISION NOT NULL CHECK (radius_meters > 0),
    color           VARCHAR(16) NOT NULL DEFAULT '#3B82F6',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

