export type UserRole = 'DRIVER' | 'DISPATCHER' | 'ADMIN';

export type DriverStatus = 'OFFLINE' | 'AVAILABLE' | 'EN_ROUTE' | 'ON_TRIP';

export interface AuthUser {
  sub: string;
  email: string;
  fullName: string;
  role: UserRole;
  driverId: string | null;
}

export interface DriverLocationPoint {
  bookingId: string | null;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  heading: number | null;
  speed: number | null;
  recordedAt: string;
  receivedAt?: string;
}

export interface BookingSummary {
  id: string;
  driverId?: string | null;
  status: string;
  passengerName: string;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropoffAddress: string;
  dropoffLat: number;
  dropoffLng: number;
  scheduledAt?: string;
  startedAt?: string | null;
  completedAt?: string | null;
}

export interface GeofenceInfo {
  id: string;
  name: string;
  zoneType: string;
  centerLat?: number;
  centerLng?: number;
  radiusMeters?: number;
  color?: string;
}

export interface EtaInfo {
  distanceMeters: number;
  etaSeconds: number;
  etaMinutes: number;
}

export interface LiveDriver {
  driverId: string;
  fullName: string;
  phone: string;
  vehicleModel: string;
  vehiclePlate: string;
  status: DriverStatus;
  isTracking: boolean;
  isStale: boolean;
  lastSeenAt: string | null;
  activeBooking: BookingSummary | null;
  location: DriverLocationPoint | null;
  geofences: GeofenceInfo[];
  eta: EtaInfo | null;
}

export interface HistoryPoint {
  id: number;
  driverId: string;
  bookingId: string | null;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  heading: number | null;
  speed: number | null;
  recordedAt: string;
  receivedAt: string;
  isOutOfOrder: boolean;
}

export interface LocationHistoryResponse {
  driverId: string;
  bookingId: string | null;
  pointCount: number;
  totalDistanceMeters: number;
  points: HistoryPoint[];
}

export interface SubmitLocationPayload {
  driverId: string;
  bookingId?: string | null;
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  heading?: number | null;
  speed?: number | null;
  recordedAt: string;
}

