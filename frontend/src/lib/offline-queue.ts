import { SubmitLocationPayload } from './types';

const QUEUE_STORAGE_KEY = 'luxdrive_offline_gps_queue_v1';
const MAX_QUEUE_SIZE = 200;

export function getOfflineQueue(): SubmitLocationPayload[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineLocation(payload: SubmitLocationPayload): SubmitLocationPayload[] {
  const queue = getOfflineQueue();
  queue.push(payload);
  // Keep chronological order and cap maximum buffered entries
  const trimmed = queue.slice(-MAX_QUEUE_SIZE);
  localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(trimmed));
  return trimmed;
}

export function clearOfflineQueue() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(QUEUE_STORAGE_KEY);
}

