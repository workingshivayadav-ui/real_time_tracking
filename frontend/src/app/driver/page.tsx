'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  clearAuthSession,
  completeBooking,
  fetchMyActiveBooking,
  getStoredToken,
  getStoredUser,
  loginRequest,
  setAuthSession,
  startBooking,
  submitDriverLocation,
  submitDriverLocationBatch,
  updateDriverStatus,
} from '@/lib/api';
import {
  clearOfflineQueue,
  enqueueOfflineLocation,
  getOfflineQueue,
} from '@/lib/offline-queue';
import { createDispatchSocket } from '@/lib/socket';
import { AuthUser, BookingSummary, SubmitLocationPayload } from '@/lib/types';

type GpsState = 'idle' | 'watching' | 'denied' | 'unavailable';

const INTERVAL_OPTIONS = [
  { label: '2s', ms: 2000 },
  { label: '5s (default)', ms: 5000 },
  { label: '10s', ms: 10000 },
  { label: '15s', ms: 15000 },
];

export default function DriverAppPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [booking, setBooking] = useState<BookingSummary | null>(null);
  const [availability, setAvailability] = useState<'AVAILABLE' | 'OFFLINE'>('AVAILABLE');
  const [trackingActive, setTrackingActive] = useState(false);
  const [intervalMs, setIntervalMs] = useState(5000);
  const [gpsMode, setGpsMode] = useState<'device' | 'simulated'>('device');
  const [gpsState, setGpsState] = useState<GpsState>('idle');
  const [gpsError, setGpsError] = useState<string | null>(null);

  const [isOnline, setIsOnline] = useState(true);
  const [simulateOffline, setSimulateOffline] = useState(false);
  const [offlineQueueCount, setOfflineQueueCount] = useState(0);
  const [lastCoords, setLastCoords] = useState<SubmitLocationPayload | null>(null);
  const [lastSentStatus, setLastSentStatus] = useState<string>('Idle');
  const [sentCount, setSentCount] = useState(0);

  const latestFixRef = useRef<SubmitLocationPayload | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const simStepRef = useRef(0);

  const refreshQueueCount = useCallback((driverId: string) => {
    setOfflineQueueCount(getOfflineQueue(driverId).length);
  }, []);

  const loadBooking = useCallback(async () => {
    try {
      const res = await fetchMyActiveBooking();
      setBooking(res.booking);
    } catch {
      // offline
    }
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    const storedUser = getStoredUser();
    if (!token || !storedUser || storedUser.role !== 'DRIVER' || !storedUser.driverId) {
      router.replace('/login');
      return;
    }
    const driverId = storedUser.driverId;

    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      setUser(storedUser);
      setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
      refreshQueueCount(driverId);
      await loadBooking();
    })();

    const socket = createDispatchSocket(token);
    socket.on('booking:updated', (evt: { bookingId: string; status: string }) => {
      if (evt.status === 'COMPLETED' || evt.status === 'CANCELLED') {
        setTrackingActive(false);
        setGpsState('idle');
        setBooking((prev) => (prev && prev.id === evt.bookingId ? null : prev));
        setLastSentStatus(`Booking ${evt.bookingId} ${evt.status.toLowerCase()} · tracking stopped`);
      } else {
        void loadBooking();
      }
    });

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      cancelled = true;
      socket.disconnect();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [router, refreshQueueCount, loadBooking]);

  const effectiveOnline = isOnline && !simulateOffline;

  const flushOfflineQueue = useCallback(async () => {
    const driverId = user?.driverId;
    if (!driverId || !effectiveOnline) return;
    const queued = getOfflineQueue(driverId);
    if (queued.length === 0) return;

    try {
      const res = await submitDriverLocationBatch(queued);
      clearOfflineQueue(driverId);
      refreshQueueCount(driverId);
      setLastSentStatus(`Recovered: flushed ${res.processed} buffered fixes`);
      setSentCount((c) => c + res.processed);
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status && status >= 400 && status < 500) {
        // Drop invalid/closed-booking buffered entries instead of retrying permanently
        clearOfflineQueue(driverId);
        refreshQueueCount(driverId);
        setLastSentStatus(`Cleared expired offline queue (${(err as Error).message})`);
      }
    }
  }, [user?.driverId, effectiveOnline, refreshQueueCount]);

  useEffect(() => {
    if (!effectiveOnline) return;
    void Promise.resolve().then(() => flushOfflineQueue());
  }, [effectiveOnline, flushOfflineQueue]);

  useEffect(() => {
    if (!trackingActive || gpsMode !== 'device') {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      return;
    }

    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      queueMicrotask(() => {
        setGpsState('unavailable');
        setGpsError('Geolocation API unavailable. Switch Source to Simulated GPS.');
      });
      return;
    }

    queueMicrotask(() => {
      setGpsState('watching');
      setGpsError(null);
    });

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        if (!user?.driverId) return;
        setGpsState('watching');
        setGpsError(null);
        const fix: SubmitLocationPayload = {
          driverId: user.driverId,
          bookingId: booking?.id ?? null,
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
          accuracy: pos.coords.accuracy ? Math.round(pos.coords.accuracy) : null,
          heading:
            pos.coords.heading !== null && !Number.isNaN(pos.coords.heading)
              ? Number(pos.coords.heading.toFixed(1))
              : null,
          speed:
            pos.coords.speed !== null && !Number.isNaN(pos.coords.speed)
              ? Number(pos.coords.speed.toFixed(2))
              : null,
          recordedAt: new Date(pos.timestamp || Date.now()).toISOString(),
        };
        latestFixRef.current = fix;
        setLastCoords(fix);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setGpsState('denied');
          setGpsError('Location permission denied. Enable GPS or use Simulated GPS.');
        } else {
          setGpsState('unavailable');
          setGpsError('GPS signal unavailable. Switch Source to Simulated GPS to test.');
        }
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 3000 },
    );

    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [trackingActive, gpsMode, user?.driverId, booking?.id]);

  useEffect(() => {
    if (!trackingActive || !user?.driverId) return;

    const transmit = async () => {
      let payload: SubmitLocationPayload | null = null;

      if (gpsMode === 'simulated') {
        const step = simStepRef.current++;
        const baseLat = booking?.pickupLat ?? 51.5074;
        const baseLng = booking?.pickupLng ?? -0.1278;
        const endLat = booking?.dropoffLat ?? 51.47;
        const endLng = booking?.dropoffLng ?? -0.488;
        const t = Math.min(1, (step % 25) / 24);
        payload = {
          driverId: user.driverId!,
          bookingId: booking?.id ?? null,
          latitude: Number((baseLat + (endLat - baseLat) * t).toFixed(6)),
          longitude: Number((baseLng + (endLng - baseLng) * t).toFixed(6)),
          accuracy: 6,
          heading: 255,
          speed: 12.5,
          recordedAt: new Date().toISOString(),
        };
        setLastCoords(payload);
      } else if (latestFixRef.current) {
        payload = {
          ...latestFixRef.current,
          bookingId: booking?.id ?? null,
          recordedAt: new Date().toISOString(),
        };
      }

      if (!payload) return;

      if (!effectiveOnline) {
        const q = enqueueOfflineLocation(user.driverId!, payload);
        setOfflineQueueCount(q.length);
        setLastSentStatus(`Offline · buffered #${q.length}`);
        return;
      }

      try {
        await submitDriverLocation(payload);
        setSentCount((c) => c + 1);
        setLastSentStatus(`Sent at ${new Date().toLocaleTimeString()}`);
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (!status || status >= 500) {
          const q = enqueueOfflineLocation(user.driverId!, payload);
          setOfflineQueueCount(q.length);
          setLastSentStatus(`Connection lost · buffered #${q.length}`);
        } else {
          setLastSentStatus(`Rejected (${status}): ${(err as Error).message}`);
        }
      }
    };

    transmit();
    const timer = setInterval(transmit, intervalMs);
    return () => clearInterval(timer);
  }, [trackingActive, intervalMs, gpsMode, effectiveOnline, user?.driverId, booking]);

  const handleToggleAvailability = async () => {
    if (!user?.driverId) return;
    const next = availability === 'AVAILABLE' ? 'OFFLINE' : 'AVAILABLE';
    setAvailability(next);
    if (next === 'OFFLINE') setTrackingActive(false);
    try {
      await updateDriverStatus(user.driverId, next, next === 'OFFLINE' ? false : trackingActive);
    } catch {
      // handled gracefully
    }
  };

  const handleStartTracking = async () => {
    if (!user?.driverId) return;
    setTrackingActive(true);
    try {
      if (booking && booking.status === 'ASSIGNED') {
        const updated = await startBooking(booking.id);
        setBooking(updated);
      } else {
        await updateDriverStatus(user.driverId, booking ? 'ON_TRIP' : 'AVAILABLE', true);
      }
    } catch (err) {
      setLastSentStatus((err as Error).message);
    }
  };

  const handleStopTracking = async () => {
    if (!user?.driverId) return;
    setTrackingActive(false);
    setGpsState('idle');
    setLastSentStatus('Tracking stopped');
    try {
      await updateDriverStatus(user.driverId, availability, false);
    } catch {
      // ignore
    }
  };

  const handleCompleteBooking = async () => {
    if (!booking) return;
    setTrackingActive(false);
    setGpsState('idle');
    try {
      await completeBooking(booking.id);
      setBooking(null);
      setLastSentStatus(`Completed ${booking.id} · tracking stopped`);
    } catch (err) {
      setLastSentStatus((err as Error).message);
    }
  };

  const handleSwitchToDispatcher = async () => {
    try {
      const res = await loginRequest('dispatch@luxdrive.io', 'Chauffeur@2026');
      setAuthSession(res.accessToken, res.user);
      router.push('/dispatch');
    } catch {
      router.push('/login');
    }
  };

  return (
    <main className="min-h-screen bg-[#f8f9fa] px-4 py-6 text-zinc-900">
      <div className="mx-auto max-w-md space-y-4">
        {/* Header */}
        <header className="flex items-center justify-between rounded-lg border border-zinc-200 bg-white px-4 py-3">
          <div>
            <div className="flex items-center gap-2 text-xs text-zinc-500">
              <span className="font-mono font-medium text-zinc-800">{user?.driverId}</span>
              <span>·</span>
              <span className="inline-flex items-center gap-1">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    effectiveOnline ? 'bg-emerald-600' : 'bg-red-500'
                  }`}
                />
                {effectiveOnline ? 'Online' : 'Offline'}
              </span>
            </div>
            <h1 className="text-sm font-semibold text-zinc-900">{user?.fullName}</h1>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <button
              onClick={handleSwitchToDispatcher}
              className="font-medium text-zinc-700 hover:text-zinc-900"
            >
              Dispatch
            </button>
            <Link
              href="/login"
              onClick={() => clearAuthSession()}
              className="text-zinc-500 hover:text-zinc-900"
            >
              Sign out
            </Link>
          </div>
        </header>

        {/* Duty Toggle */}
        <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-white px-4 py-3">
          <div>
            <div className="text-xs font-medium text-zinc-900">Duty status</div>
            <div className="text-[11px] text-zinc-500">
              {availability === 'AVAILABLE' ? 'Ready for assignments' : 'Off duty'}
            </div>
          </div>
          <button
            onClick={handleToggleAvailability}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
              availability === 'AVAILABLE'
                ? 'bg-zinc-900 text-white'
                : 'border border-zinc-300 bg-white text-zinc-600'
            }`}
          >
            {availability === 'AVAILABLE' ? 'Available' : 'Offline'}
          </button>
        </div>

        {/* Assigned Booking */}
        <div className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-zinc-500">Assigned booking</span>
            {booking && (
              <span className="font-mono text-[11px] text-zinc-700">
                {booking.id} · {booking.status}
              </span>
            )}
          </div>

          {booking ? (
            <>
              <div className="text-sm font-medium text-zinc-900">{booking.passengerName}</div>
              <div className="space-y-1 border-l-2 border-zinc-200 pl-3 text-xs text-zinc-600">
                <div>{booking.pickupAddress}</div>
                <div>{booking.dropoffAddress}</div>
              </div>
              <button
                onClick={handleCompleteBooking}
                className="w-full rounded-md border border-zinc-300 bg-white py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
              >
                Complete booking
              </button>
            </>
          ) : (
            <div className="flex items-center justify-between text-xs text-zinc-500">
              <span>No active booking assigned.</span>
              <button
                onClick={loadBooking}
                className="font-medium text-zinc-800 underline hover:text-zinc-900"
              >
                Refresh
              </button>
            </div>
          )}
        </div>

        {/* GPS Controls */}
        <div className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-zinc-500">Location sharing</span>
            <span className="font-medium text-zinc-800">
              {trackingActive ? 'Active' : 'Stopped'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <label className="mb-1 block text-[11px] text-zinc-500">Source</label>
              <select
                value={gpsMode}
                onChange={(e) => setGpsMode(e.target.value as 'device' | 'simulated')}
                className="w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900"
              >
                <option value="device">Device GPS</option>
                <option value="simulated">Simulated route</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-zinc-500">Interval</label>
              <select
                value={intervalMs}
                onChange={(e) => setIntervalMs(Number(e.target.value))}
                className="w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900"
              >
                {INTERVAL_OPTIONS.map((opt) => (
                  <option key={opt.ms} value={opt.ms}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {gpsError && (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800">
              <div className="font-medium">
                {gpsState === 'denied' ? 'Permission denied' : 'GPS unavailable'}
              </div>
              <div className="mt-0.5 text-[11px]">{gpsError}</div>
            </div>
          )}

          {!trackingActive ? (
            <button
              onClick={handleStartTracking}
              className="w-full rounded-md bg-zinc-900 py-2 text-xs font-medium text-white transition hover:bg-zinc-800"
            >
              Start tracking
            </button>
          ) : (
            <button
              onClick={handleStopTracking}
              className="w-full rounded-md bg-red-600 py-2 text-xs font-medium text-white transition hover:bg-red-700"
            >
              Stop tracking
            </button>
          )}
        </div>

        {/* Network Recovery & Telemetry */}
        <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200 bg-white text-xs">
          <div className="flex items-center justify-between px-4 py-3">
            <label className="flex cursor-pointer items-center gap-2 text-zinc-700">
              <input
                type="checkbox"
                checked={simulateOffline}
                onChange={(e) => setSimulateOffline(e.target.checked)}
                className="h-3.5 w-3.5 accent-zinc-900"
              />
              Simulate network disconnect
            </label>
            <span className="tabular-nums text-zinc-500">{offlineQueueCount} queued</span>
          </div>

          {!effectiveOnline && (
            <div className="bg-red-50 px-4 py-2 text-[11px] text-red-700">
              Disconnected — buffering updates locally until network returns.
            </div>
          )}

          <div className="space-y-1.5 px-4 py-3">
            <div className="flex justify-between">
              <span className="text-zinc-500">Coordinates</span>
              <span className="font-mono tabular-nums text-zinc-900">
                {lastCoords
                  ? `${lastCoords.latitude.toFixed(5)}, ${lastCoords.longitude.toFixed(5)}`
                  : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Speed / Heading</span>
              <span className="tabular-nums text-zinc-900">
                {lastCoords?.speed !== null && lastCoords?.speed !== undefined
                  ? `${(lastCoords.speed * 3.6).toFixed(1)} km/h`
                  : '—'}{' '}
                / {lastCoords?.heading !== null && lastCoords?.heading !== undefined ? `${Math.round(lastCoords.heading)}°` : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Transmission ({sentCount} sent)</span>
              <span className="tabular-nums text-zinc-700">{lastSentStatus}</span>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
