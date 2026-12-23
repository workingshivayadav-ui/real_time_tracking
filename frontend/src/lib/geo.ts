export const DRIVER_STATUS_DOT_CLASS: Record<string, string> = {
  ON_TRIP: 'bg-blue-600',
  EN_ROUTE: 'bg-amber-600',
  AVAILABLE: 'bg-emerald-600',
  OFFLINE: 'bg-zinc-400',
};

export const DRIVER_STATUS_HEX: Record<string, string> = {
  ON_TRIP: '#2563eb',
  EN_ROUTE: '#d97706',
  AVAILABLE: '#059669',
  OFFLINE: '#71717a',
};

export function computeBearing(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function formatCompass(heading: number | null): string {
  if (heading === null || heading === undefined) return '—';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return `${Math.round(heading)}° ${dirs[Math.round(heading / 45) % 8]}`;
}

