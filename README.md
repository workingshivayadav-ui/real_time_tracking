# LuxDrive — Real-Time Driver GPS Tracking System

A full-stack **Real-Time Driver GPS Tracking System** built for a chauffeur dispatch management platform using **Next.js (TypeScript + Tailwind CSS + Leaflet)**, **NestJS (TypeScript + Socket.IO + Swagger)**, **PostgreSQL**, and **Redis** (with zero-dependency embedded PostgreSQL + in-memory cache fallback for instant local evaluation).

---

## Key Features

### Driver Mobile Web App (`/driver`)
- JWT-authenticated chauffeur sign-in & duty status toggle (`Available` / `Offline`).
- Active booking assignment card (automatically starts assigned trips on **Start tracking**, and stops tracking on **Complete booking**).
- Live GPS acquisition via Browser Geolocation API (`navigator.geolocation.watchPosition`) plus a **Simulated route** mode for indoor/desktop testing.
- Configurable update frequency (`2s`, `5s` default, `10s`, `15s`).
- Graceful handling of **GPS permission denial**, **GPS unavailability**, and **network disconnection**.
- **Offline buffering & automatic recovery**: queues coordinates locally per driver in `localStorage` while offline and flushes them chronologically via `/api/v1/drivers/location/batch` upon reconnection.
- Automatically stops active tracking when a booking is completed (locally or remotely via Socket.IO) or tracking is paused.

### Dispatch Dashboard (`/dispatch`)
- **Interactive Live Map (Leaflet)**: OpenStreetMap live map with a **Light / Dark** toggle, status-colored directional driver markers, smooth coordinate interpolation animation, pickup/dropoff markers, and toggleable geofence zones.
- **Real-Time Socket.IO Updates**: driver markers move automatically without page refreshes.
- **Fleet Sidebar**: search by driver ID, name, passenger, or booking reference; filter by status (`ALL`, `ON_TRIP`, `EN_ROUTE`, `AVAILABLE`, `OFFLINE`).
- **Driver Detail Panel**: coordinates, GPS accuracy, speed (km/h & m/s), compass heading, geofence membership, estimated ETA, last-known stale indicator, and one-click booking completion.
- **Location History & Route Replay**: loads historical trails per booking or driver, draws route polyline + total distance, and provides an interactive replay scrubber.
- **Built-in Fleet Simulator**: click **Simulate fleet** in the top bar to stream live multi-driver London coordinates through the real REST + WebSocket pipeline.

### Backend Architecture (`backend/`)
- **NestJS + TypeScript**: modular architecture (`AuthModule`, `TrackingModule`, `DriversModule`, `BookingsModule`, `DispatchModule`, `RealtimeModule`, `HealthModule`).
- **Security & Validation**: JWT authentication on both REST and Socket.IO handshakes, RBAC (`DRIVER` vs `DISPATCHER`), anti-spoofing check (`driverId` ownership), active booking verification, strict `class-validator` coordinate/timestamp checks, Helmet, rate limiting, and structured JSON logging + global error filter.
- **Reliability**: idempotent deduplication (`(driver_id, recorded_at)`), out-of-order protection (`WHERE recorded_at < EXCLUDED.recorded_at`), hot cache (`Redis` / memory) + PostgreSQL dual persistence.
- **OpenAPI / Swagger**: interactive API docs at `http://localhost:4000/api/docs`.

---

## Project Structure

```text
├── backend/                  # NestJS + Socket.IO API server
│   ├── src/
│   │   ├── auth/             # JWT auth, guards, role decorators
│   │   ├── bookings/         # Booking lifecycle (create, start, complete)
│   │   ├── cache/            # Redis latest-location & dedup cache (+ memory fallback)
│   │   ├── common/           # Structured logger, exception filter, geo/ETA/geofence utils
│   │   ├── database/         # PostgreSQL pg.Pool & PGlite embedded adapter + migrations
│   │   ├── dispatch/         # Live fleet & geofence endpoints
│   │   ├── drivers/          # Driver location, history, status endpoints
│   │   ├── health/           # Health & metrics endpoint
│   │   ├── realtime/         # Authenticated Socket.IO DispatchGateway
│   │   └── tracking/         # GPS ingestion, batch recovery, dedup, out-of-order logic
│   ├── scripts/load-test.ts  # Multi-driver concurrent load test
│   └── test/                 # Jest E2E integration tests covering all 7 test scenarios
├── frontend/                 # Next.js 15 + React + TypeScript + Tailwind + Leaflet
│   └── src/
│       ├── app/
│       │   ├── login/        # Authentication portal with 1-click demo accounts
│       │   ├── dispatch/     # Live dispatch page composition
│       │   └── driver/       # Mobile driver page composition
│       ├── components/
│       │   ├── dispatch/     # DispatchHeader, DriverSidebar, DriverListItem,
│       │   │                 # DriverDetailPanel, LiveMap
│       │   └── driver/       # DriverHeader, DutyStatusCard, BookingCard,
│       │                     # TrackingControlsCard, TelemetryCard
│       ├── hooks/            # useDispatchFleet, useDriverTracker
│       └── lib/              # api, socket, geo, offline-queue, types
├── database/migrations/      # 001_init_schema.sql, 002_seed_geofences.sql
├── docs/
│   ├── API.md                # REST & Socket.IO API specification
│   ├── ARCHITECTURE.md       # Mermaid architecture, 1,000+ driver scaling, mobile GPS notes
│   └── screenshots/          # Live Dispatch, Route History, Driver App, Login, Swagger
└── docker-compose.yml        # Full-stack Postgres 16 + Redis 7 + Backend + Frontend setup
```

---

## Local Setup Instructions

### Option A: Zero-Dependency Quick Start (Recommended for Local Review)
No local PostgreSQL or Docker installation is required—the backend automatically initializes an embedded PostgreSQL engine (`@electric-sql/pglite`) and in-memory cache when `USE_EMBEDDED_PG=true` (default in `.env.example`).

1. **Install & start the Backend** (Terminal 1):
   ```bash
   cd backend
   cp .env.example .env
   npm install
   npm run start:dev
   ```
   Backend runs on `http://localhost:4000` (Swagger docs at `http://localhost:4000/api/docs`).

2. **Install & start the Frontend** (Terminal 2):
   ```bash
   cd frontend
   cp .env.example .env.local
   npm install
   npm run dev
   ```
   Frontend runs on `http://localhost:3000`.

### Option B: Docker Compose (PostgreSQL 16 + Redis 7 + Backend + Frontend)
```bash
cp .env.example .env
docker compose up --build
```

---

## Demo Credentials

All seeded demo accounts use password: **`Chauffeur@2026`**

| Role | Email | Driver / Booking |
|---|---|---|
| **Dispatcher** | `dispatch@luxdrive.io` | Fleet Monitor (`/dispatch`) |
| **Driver** | `driver1@luxdrive.io` | `DRIVER-001` · `BOOKING-001` |
| **Driver** | `driver2@luxdrive.io` | `DRIVER-002` · `BOOKING-002` |
| **Driver** | `driver3@luxdrive.io` | `DRIVER-003` · `BOOKING-003` |
| **Driver** | `driver4@luxdrive.io` | `DRIVER-004` (Offline / No active trip) |

---

## Automated Tests & Load Testing

```bash
cd backend

# Unit tests (Haversine, ETA, Geofencing)
npm test

# End-to-End Integration Tests (All 7 required assignment scenarios)
npm run test:e2e

# Multi-driver load test (ensure backend is running on port 4000)
npm run load-test
```

---

## Screenshots

### Dispatch Dashboard (Live Fleet & Real-Time Socket.IO Tracking)
![Dispatch Dashboard Live Map](docs/screenshots/02-dispatch-live-map.png)

### Historical Route & Replay Scrubber
![Dispatch Route History](docs/screenshots/03-dispatch-route-history.png)

### Driver Mobile Web App (Geolocation & Offline Recovery)
![Driver Mobile App](docs/screenshots/04-driver-app.png)

### Login Portal & Swagger OpenAPI Documentation
![Login Portal](docs/screenshots/01-login.png)
![Swagger OpenAPI Docs](docs/screenshots/05-swagger-api-docs.png)

---

## Third-Party Services & API Keys
- **Zero paid API keys required**: The live map uses Leaflet with public **OpenStreetMap** raster tiles (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`).
- **Optional production services**: PostgreSQL 16 (`DATABASE_URL`) and Redis 7 (`REDIS_URL`), pre-configured in [docker-compose.yml](docker-compose.yml). Production routing/traffic ETA upgrades (Google Routes / Mapbox / OSRM) are documented in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Documentation
- [API Reference](docs/API.md) (plus live Swagger UI at `/api/docs`)
- [Architecture & 1,000+ Driver Scaling Plan](docs/ARCHITECTURE.md)
- [Database Schema & Migrations](database/migrations/001_init_schema.sql)

