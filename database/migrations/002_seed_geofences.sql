-- ============================================================================
-- Migration 002: Seed Data (Demo Dispatcher, Chauffeurs, Bookings, Geofences)
-- Default password for all demo accounts: Chauffeur@2026
-- Password hash generated with bcrypt (cost 10)
-- ============================================================================

INSERT INTO geofences (id, name, zone_type, center_lat, center_lng, radius_meters, color)
VALUES
    ('GEO-LHR-T5', 'Heathrow Terminal 5 VIP', 'AIRPORT', 51.4700, -0.4880, 1200, '#8B5CF6'),
    ('GEO-MAYFAIR', 'Mayfair Executive Hub', 'VIP_HUB', 51.5095, -0.1476, 850, '#3B82F6'),
    ('GEO-CANARY', 'Canary Wharf Financial', 'CITY_CENTER', 51.5054, -0.0235, 950, '#10B981')
ON CONFLICT (id) DO NOTHING;

