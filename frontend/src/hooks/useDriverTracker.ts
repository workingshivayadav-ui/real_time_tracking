'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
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

export type GpsState = 'idle' | 'watching' | 'denied' | 'unavailable';

export function useDriverTracker() {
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

  const toggleAvailability = useCallback(async () => {
    if (!user?.driverId) return;
    const next = availability === 'AVAILABLE' ? 'OFFLINE' : 'AVAILABLE';
    setAvailability(next);
    if (next === 'OFFLINE') setTrackingActive(false);
    try {
      await updateDriverStatus(user.driverId, next, next === 'OFFLINE' ? false : trackingActive);
    } catch {
      // handled gracefully
    }
  }, [user, availability, trackingActive]);

  const startTracking = useCallback(async () => {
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
  }, [user, booking]);

  const stopTracking = useCallback(async () => {
    if (!user?.driverId) return;
    setTrackingActive(false);
    setGpsState('idle');
    setLastSentStatus('Tracking stopped');
    try {
      await updateDriverStatus(user.driverId, availability, false);
    } catch {
      // ignore
    }
  }, [user, availability]);

  const finishBooking = useCallback(async () => {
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
  }, [booking]);

  const switchToDispatcherView = useCallback(async () => {
    try {
      const res = await loginRequest('dispatch@luxdrive.io', 'Chauffeur@2026');
      setAuthSession(res.accessToken, res.user);
      router.push('/dispatch');
    } catch {
      router.push('/login');
    }
  }, [router]);

  const signOut = useCallback(() => {
    clearAuthSession();
  }, []);

  return {
    user,
    booking,
    loadBooking,
    availability,
    toggleAvailability,
    trackingActive,
    startTracking,
    stopTracking,
    finishBooking,
    intervalMs,
    setIntervalMs,
    gpsMode,
    setGpsMode,
    gpsState,
    gpsError,
    effectiveOnline,
    simulateOffline,
    setSimulateOffline,
    offlineQueueCount,
    lastCoords,
    lastSentStatus,
    sentCount,
    switchToDispatcherView,
    signOut,
  };
}
