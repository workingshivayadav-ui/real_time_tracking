export interface GeoPoint {
  latitude: number;
  longitude: number;
}

export interface GeofenceZone {
  id: string;
  name: string;
  zoneType: string;
  centerLat: number;
  centerLng: number;
  radiusMeters: number;
  color: string;
}

const EARTH_RADIUS_METERS = 6_371_000;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Computes great-circle distance in meters using the Haversine formula.
 */
export function haversineDistanceMeters(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLng = toRadians(b.longitude - a.longitude);
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);

  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return EARTH_RADIUS_METERS * c;
}

/**
 * Estimates ETA in seconds and remaining distance in meters to destination.
 * Falls back to a conservative urban chauffeur speed (8.5 m/s ~ 30.6 km/h) if stationary.
 */
export function estimateEta(
  current: GeoPoint,
  destination: GeoPoint,
  currentSpeedMps?: number | null,
): { distanceMeters: number; etaSeconds: number; etaMinutes: number } {
  const distanceMeters = Math.round(haversineDistanceMeters(current, destination));
  const roadFactor = 1.25; // Urban road curvature approximation over straight-line distance
  const effectiveSpeedMps =
    currentSpeedMps && currentSpeedMps >= 2 ? Math.min(currentSpeedMps, 35) : 8.5;

  const etaSeconds = Math.round((distanceMeters * roadFactor) / effectiveSpeedMps);
  const etaMinutes = Math.max(1, Math.round(etaSeconds / 60));

  return { distanceMeters, etaSeconds, etaMinutes };
}

/**
 * Returns all geofence zones currently containing the coordinate.
 */
export function matchGeofences(point: GeoPoint, zones: GeofenceZone[]): GeofenceZone[] {
  return zones.filter((zone) => {
    const dist = haversineDistanceMeters(point, {
      latitude: zone.centerLat,
      longitude: zone.centerLng,
    });
    return dist <= zone.radiusMeters;
  });
}

