'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { RefreshCw, Search } from 'lucide-react';
import DriverDetailPanel from '@/components/DriverDetailPanel';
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
import { createDispatchSocket } from '@/lib/socket';
import { AuthUser, GeofenceInfo, HistoryPoint, LiveDriver } from '@/lib/types';

const LiveMap = dynamic(() => import('@/components/LiveMap'), {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-[436px] w-full items-center justify-center rounded-lg border border-zinc-200 bg-zinc-100 text-xs text-zinc-500">
      Loading map...
    </div>
  ),
});

const STATUS_FILTERS = ['ALL', 'ON_TRIP', 'EN_ROUTE', 'AVAILABLE', 'OFFLINE'] as const;

const STATUS_DOT_COLOR: Record<string, string> = {
  ON_TRIP: 'bg-blue-600',
  EN_ROUTE: 'bg-amber-600',
  AVAILABLE: 'bg-emerald-600',
  OFFLINE: 'bg-zinc-400',
};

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

function computeBearing(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export default function DispatchDashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [drivers, setDrivers] = useState<LiveDriver[]>([]);
  const [geofences, setGeofences] = useState<GeofenceInfo[]>([]);
  const [showGeofences, setShowGeofences] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>('DRIVER-001');
  const [wsStatus, setWsStatus] = useState<'connected' | 'reconnecting' | 'disconnected'>(
    'disconnected',
  );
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
      loadSnapshot();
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

  const toggleFleetSimulator = async () => {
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
  };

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

  const handleLoadHistory = async (bookingOnly: boolean) => {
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
  };

  const handleCompleteBooking = async (bookingId: string) => {
    try {
      await completeBooking(bookingId);
      setNotice(`Completed ${bookingId}. Active tracking stopped.`);
      await loadSnapshot();
    } catch (err) {
      setNotice((err as Error).message || 'Failed to complete booking');
    }
  };

  const handleSwitchToDriver = async () => {
    try {
      const res = await loginRequest('driver1@luxdrive.io', 'Chauffeur@2026');
      setAuthSession(res.accessToken, res.user);
      router.push('/driver');
    } catch {
      router.push('/login');
    }
  };

  const activeCount = drivers.filter((d) => d.status === 'ON_TRIP' || d.status === 'EN_ROUTE').length;

  return (
    <div className="flex h-screen flex-col bg-[#f8f9fa] text-zinc-900">
      {/* Minimal Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 bg-white px-4 py-2.5">
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold tracking-tight text-zinc-900">
            LuxDrive Dispatch
          </span>
          <span className="text-xs text-zinc-400">·</span>
          <span className="text-xs tabular-nums text-zinc-500">
            {activeCount} active / {drivers.length} drivers
          </span>
          {user && (
            <span className="hidden text-xs text-zinc-400 md:inline">· {user.fullName}</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 px-2 py-1 text-zinc-600">
            <span
              className={`h-2 w-2 rounded-full ${
                wsStatus === 'connected'
                  ? 'bg-emerald-600'
                  : wsStatus === 'reconnecting'
                    ? 'bg-amber-500'
                    : 'bg-red-500'
              }`}
            />
            {wsStatus === 'connected'
              ? 'Live'
              : wsStatus === 'reconnecting'
                ? 'Reconnecting'
                : 'Offline'}
          </span>

          <button
            onClick={toggleFleetSimulator}
            className={`rounded-md px-2.5 py-1.5 font-medium transition ${
              simRunning
                ? 'bg-red-600 text-white hover:bg-red-700'
                : 'bg-zinc-900 text-white hover:bg-zinc-800'
            }`}
          >
            {simRunning ? 'Stop simulation' : 'Simulate fleet'}
          </button>

          <button
            onClick={() => setShowGeofences((v) => !v)}
            className={`rounded-md border px-2.5 py-1.5 font-medium transition ${
              showGeofences
                ? 'border-zinc-900 bg-zinc-100 text-zinc-900'
                : 'border-zinc-300 bg-white text-zinc-600 hover:bg-zinc-50'
            }`}
          >
            Zones
          </button>

          <button
            onClick={loadSnapshot}
            className="rounded-md border border-zinc-300 bg-white p-1.5 text-zinc-600 hover:bg-zinc-50"
            title="Refresh"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>

          <button
            onClick={handleSwitchToDriver}
            className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-medium text-zinc-700 hover:bg-zinc-50"
          >
            Driver view
          </button>

          <Link
            href="/login"
            onClick={() => clearAuthSession()}
            className="px-2 py-1.5 text-zinc-500 hover:text-zinc-900"
          >
            Sign out
          </Link>
        </div>
      </header>

      {notice && (
        <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-100 px-4 py-1.5 text-xs text-zinc-700">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="text-zinc-500 hover:text-zinc-900">
            Dismiss
          </button>
        </div>
      )}

      {/* 3-Column Operations Workspace */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        {/* Left Fleet List */}
        <aside className="flex w-full shrink-0 flex-col border-b border-zinc-200 bg-white lg:w-72 xl:w-80 lg:border-b-0 lg:border-r">
          <div className="space-y-2 border-b border-zinc-200 p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter driver or booking..."
                className="w-full rounded-md border border-zinc-300 bg-white py-1.5 pl-8 pr-2.5 text-xs text-zinc-900 placeholder:text-zinc-400 outline-none focus:border-zinc-900"
              />
            </div>

            <div className="flex flex-wrap gap-1">
              {STATUS_FILTERS.map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`rounded px-2 py-1 text-[11px] font-medium transition ${
                    statusFilter === st
                      ? 'bg-zinc-900 text-white'
                      : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900'
                  }`}
                >
                  {st === 'ALL' ? 'All' : st.replace('_', ' ')}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 divide-y divide-zinc-100 overflow-y-auto">
            {loading ? (
              <div className="p-6 text-center text-xs text-zinc-400">Loading drivers...</div>
            ) : filteredDrivers.length === 0 ? (
              <div className="p-6 text-center text-xs text-zinc-400">No matching drivers.</div>
            ) : (
              filteredDrivers.map((d) => {
                const isSelected = d.driverId === selectedDriverId;
                return (
                  <button
                    key={d.driverId}
                    onClick={() => {
                      setSelectedDriverId(d.driverId);
                      setHistoryRoute([]);
                      setShowRouteOnMap(false);
                      setReplayIndex(null);
                    }}
                    className={`w-full px-3.5 py-3 text-left transition ${
                      isSelected ? 'bg-zinc-100' : 'bg-white hover:bg-zinc-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-zinc-900">
                        {d.fullName}
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] text-zinc-600">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            STATUS_DOT_COLOR[d.status] || 'bg-zinc-400'
                          }`}
                        />
                        {d.status.replace('_', ' ')}
                      </span>
                    </div>

                    <div className="mt-1 flex items-center justify-between text-[11px] text-zinc-500">
                      <span className="font-mono">{d.driverId}</span>
                      <span>{d.activeBooking ? d.activeBooking.id : '—'}</span>
                    </div>

                    <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums text-zinc-400">
                      <span className="font-mono">
                        {d.location
                          ? `${d.location.latitude.toFixed(4)}, ${d.location.longitude.toFixed(4)}`
                          : 'No fix'}
                      </span>
                      <span>
                        {d.location
                          ? `${d.isStale ? 'Stale · ' : ''}${new Date(
                              d.location.recordedAt,
                            ).toLocaleTimeString()}`
                          : ''}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Center Map */}
        <section className="relative flex min-h-[460px] min-w-0 flex-1 p-3 lg:min-h-0">
          <div className="relative h-full min-h-[436px] w-full flex-1 lg:min-h-0">
            <LiveMap
              drivers={filteredDrivers}
              selectedDriverId={selectedDriverId}
              onSelectDriver={(id) => {
                setSelectedDriverId(id);
                setHistoryRoute([]);
                setShowRouteOnMap(false);
                setReplayIndex(null);
              }}
              geofences={geofences}
              showGeofences={showGeofences}
              historyRoute={showRouteOnMap ? historyRoute : []}
              replayIndex={replayIndex}
            />
          </div>
        </section>

        {/* Right Detail Panel */}
        {selectedDriver && (
          <div className="h-96 w-full shrink-0 lg:h-full lg:w-80 xl:w-96">
            <DriverDetailPanel
              driver={selectedDriver}
              history={historyRoute}
              totalDistanceMeters={totalDistanceMeters}
              loadingHistory={loadingHistory}
              showRouteOnMap={showRouteOnMap}
              replayIndex={replayIndex}
              onClose={() => setSelectedDriverId(null)}
              onLoadHistory={handleLoadHistory}
              onClearRoute={() => {
                setShowRouteOnMap(false);
                setHistoryRoute([]);
                setReplayIndex(null);
              }}
              onReplayChange={setReplayIndex}
              onCompleteBooking={handleCompleteBooking}
            />
          </div>
        )}
      </div>
    </div>
  );
}
