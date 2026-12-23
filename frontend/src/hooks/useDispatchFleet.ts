'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  clearAuthSession,
  completeBooking,
  fetchDriverHistory,
  fetchGeofences,
  fetchLiveDrivers,
  getStoredToken,
  getStoredUser,
  loginRequest,
  setAuthSession,
  submitDriverLocation,
} from '@/lib/api';
import { computeBearing } from '@/lib/geo';
import { createDispatchSocket } from '@/lib/socket';
import { AuthUser, GeofenceInfo, HistoryPoint, LiveDriver } from '@/lib/types';

export type WsConnectionStatus = 'connected' | 'reconnecting' | 'disconnected';

const SIM_ROUTES: Record<string, { bookingId: string; waypoints: Array<[number, number]> }> = {
  'DRIVER-001': {
    bookingId: 'BOOKING-001',
    waypoints: [
      [51.5101, -0.1204],
      [51.5088, -0.1265],
      [51.5072, -0.1342],
      [51.5055, -0.1438],
      [51.5032, -0.156],
      [51.5008, -0.1725],
      [51.4975, -0.194],
      [51.4922, -0.223],
    ],
  },
  'DRIVER-002': {
    bookingId: 'BOOKING-002',
    waypoints: [
      [51.5155, -0.1419],
      [51.5141, -0.128],
      [51.5132, -0.111],
      [51.5124, -0.092],
      [51.5108, -0.0725],
      [51.5085, -0.052],
      [51.5062, -0.034],
      [51.505, -0.0195],
    ],
  },
  'DRIVER-003': {
    bookingId: 'BOOKING-003',
    waypoints: [
      [51.5054, -0.0235],
      [51.511, -0.041],
      [51.5162, -0.062],
      [51.5214, -0.085],
      [51.5268, -0.106],
      [51.5319, -0.1263],
    ],
  },
};

export function useDispatchFleet() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [drivers, setDrivers] = useState<LiveDriver[]>([]);
  const [geofences, setGeofences] = useState<GeofenceInfo[]>([]);
  const [showGeofences, setShowGeofences] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>('DRIVER-001');
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>('disconnected');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const [historyRoute, setHistoryRoute] = useState<HistoryPoint[]>([]);
  const [totalDistanceMeters, setTotalDistanceMeters] = useState(0);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [showRouteOnMap, setShowRouteOnMap] = useState(false);
  const [replayIndex, setReplayIndex] = useState<number | null>(null);

  const [simRunning, setSimRunning] = useState(false);
  const simTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const simProgressRef = useRef<Record<string, number>>({
    'DRIVER-001': 0,
    'DRIVER-002': 0,
    'DRIVER-003': 0,
  });

  const loadSnapshot = useCallback(async () => {
    try {
      const [driversRes, geoRes] = await Promise.all([fetchLiveDrivers(), fetchGeofences()]);
      setDrivers(driversRes.drivers);
      setGeofences(geoRes.geofences);
    } catch (err) {
      setNotice((err as Error).message || 'Failed to load fleet data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    const storedUser = getStoredUser();
    if (!token || !storedUser) {
      router.replace('/login');
      return;
    }
    if (storedUser.role === 'DRIVER') {
      router.replace('/driver');
      return;
    }

    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (!cancelled) setUser(storedUser);
      await loadSnapshot();
    })();

    const socket = createDispatchSocket(token);
    socket.on('connect', () => setWsStatus('connected'));
    socket.on('disconnect', () => setWsStatus('disconnected'));
    socket.io.on('reconnect_attempt', () => setWsStatus('reconnecting'));

    socket.on('driver:location_updated', (update) => {
      setDrivers((prev) =>
        prev.map((d) =>
          d.driverId !== update.driverId
            ? d
            : {
                ...d,
                status: update.driverStatus,
                isTracking: update.isTracking,
                isStale: false,
                lastSeenAt: update.receivedAt,
                geofences: update.geofences || [],
                eta: update.eta ?? d.eta,
                location: {
                  bookingId: update.bookingId,
                  latitude: update.latitude,
                  longitude: update.longitude,
                  accuracy: update.accuracy,
                  heading: update.heading,
                  speed: update.speed,
                  recordedAt: update.recordedAt,
                  receivedAt: update.receivedAt,
                },
              },
        ),
      );
    });

    socket.on('driver:status_changed', (evt) => {
      setDrivers((prev) =>
        prev.map((d) =>
          d.driverId !== evt.driverId
            ? d
            : { ...d, status: evt.status, isTracking: evt.isTracking },
        ),
      );
    });

    socket.on('booking:updated', () => {
      void loadSnapshot();
    });

    const staleTimer = setInterval(() => {
      setDrivers((prev) =>
        prev.map((d) => {
          if (!d.location?.recordedAt) return d;
          const ageSec = (Date.now() - Date.parse(d.location.recordedAt)) / 1000;
          return { ...d, isStale: ageSec > 30 };
        }),
      );
    }, 10_000);

    return () => {
      cancelled = true;
      clearInterval(staleTimer);
      socket.disconnect();
    };
  }, [router, loadSnapshot]);

  useEffect(() => {
    return () => {
      if (simTimerRef.current) clearInterval(simTimerRef.current);
    };
  }, []);

  const selectDriver = useCallback((driverId: string | null) => {
    setSelectedDriverId(driverId);
    setHistoryRoute([]);
    setShowRouteOnMap(false);
    setReplayIndex(null);
  }, []);

  const toggleFleetSimulator = useCallback(async () => {
    if (simRunning) {
      if (simTimerRef.current) clearInterval(simTimerRef.current);
      simTimerRef.current = null;
      setSimRunning(false);
      setNotice(null);
      return;
    }

    setSimRunning(true);
    setNotice('Streaming simulated GPS coordinates every 3s.');

    const sendTick = async () => {
      for (const [driverId, cfg] of Object.entries(SIM_ROUTES)) {
        const step = simProgressRef.current[driverId] ?? 0;
        const pts = cfg.waypoints;
        const idx = step % (pts.length - 1);
        const frac = (step % 3) / 3;
        const [lat1, lng1] = pts[idx];
        const [lat2, lng2] = pts[idx + 1];
        const lat = lat1 + (lat2 - lat1) * frac;
        const lng = lng1 + (lng2 - lng1) * frac;
        const heading = computeBearing(lat1, lng1, lat2, lng2);

        try {
          await submitDriverLocation({
            driverId,
            bookingId: cfg.bookingId,
            latitude: Number(lat.toFixed(6)),
            longitude: Number(lng.toFixed(6)),
            accuracy: 6 + (step % 5),
            heading: Number(heading.toFixed(1)),
            speed: 10.5 + (step % 4) * 1.2,
            recordedAt: new Date().toISOString(),
          });
        } catch {
          // Completed booking
        }
        simProgressRef.current[driverId] = step + 1;
      }
    };

    await sendTick();
    simTimerRef.current = setInterval(sendTick, 3000);
  }, [simRunning]);

  const filteredDrivers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return drivers.filter((d) => {
      if (statusFilter !== 'ALL' && d.status !== statusFilter) return false;
      if (!q) return true;
      return (
        d.driverId.toLowerCase().includes(q) ||
        d.fullName.toLowerCase().includes(q) ||
        (d.activeBooking?.id.toLowerCase().includes(q) ?? false) ||
        (d.activeBooking?.passengerName.toLowerCase().includes(q) ?? false)
      );
    });
  }, [drivers, statusFilter, searchQuery]);

  const selectedDriver = useMemo(
    () => drivers.find((d) => d.driverId === selectedDriverId) ?? null,
    [drivers, selectedDriverId],
  );

  const loadHistory = useCallback(
    async (bookingOnly: boolean) => {
      if (!selectedDriver) return;
      setLoadingHistory(true);
      try {
        const res = await fetchDriverHistory(selectedDriver.driverId, {
          bookingId: bookingOnly ? selectedDriver.activeBooking?.id : undefined,
          limit: 500,
        });
        setHistoryRoute(res.points);
        setTotalDistanceMeters(res.totalDistanceMeters);
        setShowRouteOnMap(true);
        setReplayIndex(null);
      } catch (err) {
        setNotice((err as Error).message || 'Could not load history');
      } finally {
        setLoadingHistory(false);
      }
    },
    [selectedDriver],
  );

  const clearRoute = useCallback(() => {
    setShowRouteOnMap(false);
    setHistoryRoute([]);
    setReplayIndex(null);
  }, []);

  const finishBooking = useCallback(
    async (bookingId: string) => {
      try {
        await completeBooking(bookingId);
        setNotice(`Completed ${bookingId}. Active tracking stopped.`);
        await loadSnapshot();
      } catch (err) {
        setNotice((err as Error).message || 'Failed to complete booking');
      }
    },
    [loadSnapshot],
  );

  const switchToDriverView = useCallback(async () => {
    try {
      const res = await loginRequest('driver1@luxdrive.io', 'Chauffeur@2026');
      setAuthSession(res.accessToken, res.user);
      router.push('/driver');
    } catch {
      router.push('/login');
    }
  }, [router]);

  const signOut = useCallback(() => {
    clearAuthSession();
  }, []);

  const activeCount = useMemo(
    () => drivers.filter((d) => d.status === 'ON_TRIP' || d.status === 'EN_ROUTE').length,
    [drivers],
  );

  return {
    user,
    drivers,
    filteredDrivers,
    selectedDriver,
    selectedDriverId,
    selectDriver,
    activeCount,
    geofences,
    showGeofences,
    setShowGeofences,
    statusFilter,
    setStatusFilter,
    searchQuery,
    setSearchQuery,
    wsStatus,
    loading,
    notice,
    setNotice,
    historyRoute,
    totalDistanceMeters,
    loadingHistory,
    showRouteOnMap,
    replayIndex,
    setReplayIndex,
    loadHistory,
    clearRoute,
    finishBooking,
    simRunning,
    toggleFleetSimulator,
    loadSnapshot,
    switchToDriverView,
    signOut,
  };
}

