import { SubmitLocationPayload } from './types';

const QUEUE_PREFIX = 'luxdrive_offline_gps_queue_v2_';
const LEGACY_QUEUE_KEY = 'luxdrive_offline_gps_queue_v1';
const MAX_QUEUE_SIZE = 200;

function queueKey(driverId: string): string {
  return `${QUEUE_PREFIX}${driverId}`;
}

export function getOfflineQueue(driverId: string): SubmitLocationPayload[] {
  if (typeof window === 'undefined' || !driverId) return [];
  try {
    // Clean up legacy unscoped key so cross-driver fixes never leak across logins
    localStorage.removeItem(LEGACY_QUEUE_KEY);
    const raw = localStorage.getItem(queueKey(driverId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item) => item?.driverId === driverId)
      : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineLocation(
  driverId: string,
  payload: SubmitLocationPayload,
): SubmitLocationPayload[] {
  const queue = getOfflineQueue(driverId);
  queue.push(payload);
  const trimmed = queue.slice(-MAX_QUEUE_SIZE);
  localStorage.setItem(queueKey(driverId), JSON.stringify(trimmed));
  return trimmed;
}

export function clearOfflineQueue(driverId: string) {
  if (typeof window === 'undefined' || !driverId) return;
  localStorage.removeItem(queueKey(driverId));
}
