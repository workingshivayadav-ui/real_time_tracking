import {
  AuthUser,
  BookingSummary,
  GeofenceInfo,
  LiveDriver,
  LocationHistoryResponse,
  SubmitLocationPayload,
} from './types';

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

const TOKEN_KEY = 'luxdrive_access_token';
const USER_KEY = 'luxdrive_auth_user';
const TAB_TOKEN_KEY = 'luxdrive_tab_token';
const TAB_USER_KEY = 'luxdrive_tab_user';

function getRoleSlot(): 'DRIVER' | 'DISPATCHER' | null {
  if (typeof window === 'undefined') return null;
  if (window.location.pathname.startsWith('/driver')) return 'DRIVER';
  if (window.location.pathname.startsWith('/dispatch')) return 'DISPATCHER';
  return null;
}

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  const slot = getRoleSlot();
  if (slot) {
    const scoped = localStorage.getItem(`${TOKEN_KEY}_${slot}`);
    if (scoped) return scoped;
  }
  return sessionStorage.getItem(TAB_TOKEN_KEY) || localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): AuthUser | null {
  if (typeof window === 'undefined') return null;
  const slot = getRoleSlot();
  const raw =
    (slot ? localStorage.getItem(`${USER_KEY}_${slot}`) : null) ||
    sessionStorage.getItem(TAB_USER_KEY) ||
    localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

export function setAuthSession(token: string, user: AuthUser) {
  const slot = user.role === 'DRIVER' ? 'DRIVER' : 'DISPATCHER';
  sessionStorage.setItem(TAB_TOKEN_KEY, token);
  sessionStorage.setItem(TAB_USER_KEY, JSON.stringify(user));
  localStorage.setItem(`${TOKEN_KEY}_${slot}`, token);
  localStorage.setItem(`${USER_KEY}_${slot}`, JSON.stringify(user));
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuthSession() {
  const slot = getRoleSlot();
  sessionStorage.removeItem(TAB_TOKEN_KEY);
  sessionStorage.removeItem(TAB_USER_KEY);
  if (slot) {
    localStorage.removeItem(`${TOKEN_KEY}_${slot}`);
    localStorage.removeItem(`${USER_KEY}_${slot}`);
  } else {
    localStorage.removeItem(`${TOKEN_KEY}_DRIVER`);
    localStorage.removeItem(`${USER_KEY}_DRIVER`);
    localStorage.removeItem(`${TOKEN_KEY}_DISPATCHER`);
    localStorage.removeItem(`${USER_KEY}_DISPATCHER`);
  }
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export class ApiError extends Error {
  statusCode: number;
  errorCode: string;

  constructor(statusCode: number, errorCode: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.errorCode = errorCode;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = Array.isArray(data?.message)
      ? data.message.join(', ')
      : data?.message || `Request failed (${res.status})`;
    throw new ApiError(res.status, data?.errorCode || 'REQUEST_FAILED', msg);
  }
  return data as T;
}

export async function loginRequest(email: string, password: string) {
  return request<{ accessToken: string; tokenType: string; user: AuthUser }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export async function fetchLiveDrivers(params?: { status?: string; search?: string }) {
  const qs = new URLSearchParams();
  if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
  if (params?.search) qs.set('search', params.search);
  const query = qs.toString() ? `?${qs.toString()}` : '';
  return request<{ count: number; serverTime: string; drivers: LiveDriver[] }>(
    `/dispatch/live-drivers${query}`,
  );
}

export async function fetchGeofences() {
  return request<{ geofences: GeofenceInfo[] }>('/dispatch/geofences');
}

export async function fetchDriverHistory(
  driverId: string,
  params?: { bookingId?: string; limit?: number },
) {
  const qs = new URLSearchParams();
  if (params?.bookingId) qs.set('bookingId', params.bookingId);
  if (params?.limit) qs.set('limit', String(params.limit));
  const query = qs.toString() ? `?${qs.toString()}` : '';
  return request<LocationHistoryResponse>(`/drivers/${encodeURIComponent(driverId)}/history${query}`);
}

export async function submitDriverLocation(payload: SubmitLocationPayload) {
  return request<{
    accepted: boolean;
    deduplicated: boolean;
    isOutOfOrder: boolean;
    latestUpdated: boolean;
    geofences: GeofenceInfo[];
  }>('/drivers/location', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function submitDriverLocationBatch(updates: SubmitLocationPayload[]) {
  return request<{
    processed: number;
    latestUpdatedCount: number;
    deduplicatedCount: number;
    outOfOrderCount: number;
  }>('/drivers/location/batch', {
    method: 'POST',
    body: JSON.stringify({ updates }),
  });
}

export async function updateDriverStatus(
  driverId: string,
  status: string,
  isTracking?: boolean,
) {
  return request<{ driverId: string; status: string; isTracking: boolean }>(
    `/drivers/${encodeURIComponent(driverId)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status, isTracking }),
    },
  );
}

export async function fetchMyActiveBooking() {
  return request<{ booking: BookingSummary | null }>('/bookings/my-active');
}

export async function fetchBookings() {
  return request<{ bookings: BookingSummary[] }>('/bookings');
}

export async function startBooking(bookingId: string) {
  return request<BookingSummary>(`/bookings/${encodeURIComponent(bookingId)}/start`, {
    method: 'POST',
  });
}

export async function completeBooking(bookingId: string) {
  return request<BookingSummary>(`/bookings/${encodeURIComponent(bookingId)}/complete`, {
    method: 'POST',
  });
}

export async function createBooking(payload: {
  driverId: string;
  passengerName: string;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropoffAddress: string;
  dropoffLat: number;
  dropoffLng: number;
}) {
  return request<BookingSummary>('/bookings', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

