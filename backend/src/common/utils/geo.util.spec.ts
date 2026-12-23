import { estimateEta, haversineDistanceMeters, matchGeofences } from './geo.util';

describe('Geo Utilities', () => {
  it('computes realistic Haversine distance between Savoy Hotel and Heathrow T5', () => {
    const savoy = { latitude: 51.5101, longitude: -0.1204 };
    const heathrowT5 = { latitude: 51.47, longitude: -0.488 };
    const dist = haversineDistanceMeters(savoy, heathrowT5);
    expect(dist).toBeGreaterThan(24_000);
    expect(dist).toBeLessThan(27_000);
  });

  it('estimates ETA in minutes using road curvature factor', () => {
    const origin = { latitude: 51.5074, longitude: -0.1278 };
    const dest = { latitude: 51.505, longitude: -0.0195 };
    const eta = estimateEta(origin, dest, 12.5);
    expect(eta.distanceMeters).toBeGreaterThan(7_000);
    expect(eta.etaMinutes).toBeGreaterThanOrEqual(8);
  });

  it('detects when a driver enters a configured geofence zone', () => {
    const zones = [
      {
        id: 'GEO-LHR-T5',
        name: 'Heathrow Terminal 5 VIP',
        zoneType: 'AIRPORT',
        centerLat: 51.47,
        centerLng: -0.488,
        radiusMeters: 1200,
        color: '#8B5CF6',
      },
    ];

    expect(matchGeofences({ latitude: 51.4705, longitude: -0.4875 }, zones)).toHaveLength(1);
    expect(matchGeofences({ latitude: 51.5074, longitude: -0.1278 }, zones)).toHaveLength(0);
  });
});

