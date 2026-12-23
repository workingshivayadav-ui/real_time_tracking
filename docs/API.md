# API Documentation — Real-Time Driver GPS Tracking System

Interactive Swagger / OpenAPI UI is automatically served at:
`http://localhost:4000/api/docs`

All protected endpoints require an `Authorization: Bearer <JWT>` header obtained from `POST /api/v1/auth/login`.

---

## 1. Authentication

### `POST /api/v1/auth/login`
Authenticate as a driver or dispatcher.

**Request**
```json
{
  "email": "dispatch@luxdrive.io",
  "password": "Chauffeur@2026"
}
```

**Response (`200 OK`)**
```json
{
  "accessToken": "eyJhbGciOi...",
  "tokenType": "Bearer",
  "user": {
    "sub": "uuid",
    "email": "dispatch@luxdrive.io",
    "fullName": "Sarah Jenkins (Lead Dispatcher)",
    "role": "DISPATCHER",
    "driverId": null
  }
}
```

### `GET /api/v1/auth/me`
Returns the decoded authenticated user profile.

---

## 2. Driver GPS Telemetry

### `POST /api/v1/drivers/location`
Submit a GPS coordinate update from a driver device.

**Authorization**: `DRIVER`, `DISPATCHER`, `ADMIN`. A `DRIVER` token may only submit updates matching its own `driverId` (otherwise `403 DRIVER_ID_MISMATCH`). If `bookingId` is provided, it must belong to `driverId` and have an active status (`ASSIGNED`, `EN_ROUTE`, `IN_PROGRESS`).

**Request**
```json
{
  "driverId": "DRIVER-001",
  "bookingId": "BOOKING-001",
  "latitude": 51.5074,
  "longitude": -0.1278,
  "accuracy": 8,
  "heading": 180,
  "speed": 12.5,
  "recordedAt": "2026-12-23T12:00:00Z"
}
```

**Validation Rules**
- `latitude`: finite number in `[-90, 90]`
- `longitude`: finite number in `[-180, 180]`
- `accuracy`: optional number `>= 0`
- `heading`: optional number in `[0, 360]`
- `speed`: optional number `>= 0`
- `recordedAt`: strict ISO-8601 timestamp, rejected if `> 5 minutes` in the future (`400 FUTURE_TIMESTAMP_REJECTED`)

**Response (`200 OK`)**
```json
{
  "accepted": true,
  "deduplicated": false,
  "isOutOfOrder": false,
  "latestUpdated": true,
  "driverId": "DRIVER-001",
  "bookingId": "BOOKING-001",
  "recordedAt": "2026-12-23T12:00:00.000Z",
  "receivedAt": "2026-12-23T12:00:00.142Z",
  "geofences": [
    { "id": "GEO-MAYFAIR", "name": "Mayfair Executive Hub", "zoneType": "VIP_HUB" }
  ]
}
```

### `POST /api/v1/drivers/location/batch`
Flush 1–100 offline-buffered GPS coordinates after network recovery. Points are sorted chronologically by `recordedAt` before ingestion so the live position moves forward monotonically without regressing.

---

## 3. Driver Location & Route History

### `GET /api/v1/drivers/:driverId/location`
Retrieves the latest known location from hot cache (Redis / memory) or PostgreSQL fallback (`driver_latest_locations`), along with driver status and `isStale` flag.

### `GET /api/v1/drivers/:driverId/history`
Retrieves chronological historical coordinates and total Haversine route distance.

**Query Parameters**
- `bookingId` (optional): filter trail to a specific booking
- `from` / `to` (optional): ISO-8601 time window
- `limit` (optional, default `500`, max `2000`)

### `PATCH /api/v1/drivers/:driverId/status`
Updates driver availability (`OFFLINE`, `AVAILABLE`, `EN_ROUTE`, `ON_TRIP`) and `isTracking` flag, broadcasting `driver:status_changed` via Socket.IO.

---

## 4. Bookings Workflow

### `GET /api/v1/bookings` / `GET /api/v1/bookings/my-active`
List bookings or fetch the authenticated driver's active assignment.

### `POST /api/v1/bookings`
Assign a new booking (`DISPATCHER` / `ADMIN`).

### `POST /api/v1/bookings/:bookingId/start`
Marks booking `IN_PROGRESS` and sets driver `ON_TRIP` + `isTracking: true`.

### `POST /api/v1/bookings/:bookingId/complete`
Marks booking `COMPLETED`, sets driver `AVAILABLE` + `isTracking: false`, broadcasts `booking:updated` and `driver:status_changed`, and causes subsequent `POST /api/v1/drivers/location` calls for that booking to be rejected (`409 BOOKING_NOT_ACTIVE`).

---

## 5. Dispatch Dashboard & Geofences

### `GET /api/v1/dispatch/live-drivers`
Returns all fleet drivers sorted by active priority with latest location, active booking, geofence membership, staleness flag, and Haversine-based ETA.

**Query Parameters**: `status` (`ALL | AVAILABLE | EN_ROUTE | ON_TRIP | OFFLINE`), `search` (matches driver ID, name, booking ID, or passenger name).

### `GET /api/v1/dispatch/geofences`
Returns configured VIP/airport/city geofence zones.

---

## 6. Socket.IO Real-Time Protocol

**Connection Handshake**
Pass JWT in `auth.token` (or `Authorization: Bearer <token>`):
```ts
const socket = io('http://localhost:4000', { auth: { token } });
```
- `DISPATCHER` / `ADMIN` clients are placed into the `dispatchers` room.
- `DRIVER` clients are placed only into `driver:<driverId>`.
- Unauthenticated or invalid-token clients receive `auth:error` and are immediately disconnected.

**Server -> Client Events**
- `connection:authenticated`
- `driver:location_updated` (emitted whenever `latestUpdated === true`)
- `driver:status_changed`
- `booking:updated`

**Client -> Server Events**
- `subscribe:driver` `{ driverId }`
- `unsubscribe:driver` `{ driverId }`

---

## 7. Structured Error Format

All errors conform to:
```json
{
  "success": false,
  "statusCode": 403,
  "errorCode": "DRIVER_ID_MISMATCH",
  "message": "Driver DRIVER-001 is not authorized to submit location for DRIVER-002",
  "timestamp": "2026-12-23T12:00:00.000Z",
  "path": "/api/v1/drivers/location"
}
```

