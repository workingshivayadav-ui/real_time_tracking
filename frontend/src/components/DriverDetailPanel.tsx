'use client';

import { X } from 'lucide-react';
import { HistoryPoint, LiveDriver } from '@/lib/types';

interface DriverDetailPanelProps {
  driver: LiveDriver;
  history: HistoryPoint[];
  totalDistanceMeters: number;
  loadingHistory: boolean;
  showRouteOnMap: boolean;
  replayIndex: number | null;
  onClose: () => void;
  onLoadHistory: (bookingOnly: boolean) => void;
  onClearRoute: () => void;
  onReplayChange: (index: number | null) => void;
  onCompleteBooking: (bookingId: string) => void;
}

function formatCompass(heading: number | null): string {
  if (heading === null || heading === undefined) return '—';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return `${Math.round(heading)}° ${dirs[Math.round(heading / 45) % 8]}`;
}

export default function DriverDetailPanel({
  driver,
  history,
  totalDistanceMeters,
  loadingHistory,
  showRouteOnMap,
  replayIndex,
  onClose,
  onLoadHistory,
  onClearRoute,
  onReplayChange,
  onCompleteBooking,
}: DriverDetailPanelProps) {
  const loc = driver.location;
  const speedKmh =
    loc?.speed !== null && loc?.speed !== undefined ? (loc.speed * 3.6).toFixed(1) : '—';

  return (
    <aside className="flex h-full flex-col border-t border-zinc-200 bg-white text-zinc-900 lg:border-l lg:border-t-0">
      <div className="flex items-start justify-between border-b border-zinc-200 px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-sm font-semibold text-zinc-900">{driver.fullName}</h2>
            <span className="shrink-0 font-mono text-[11px] text-zinc-500">{driver.driverId}</span>
          </div>
          <p className="mt-0.5 truncate text-xs text-zinc-500">
            {driver.vehicleModel} · {driver.vehiclePlate}
          </p>
        </div>
        <button
          onClick={onClose}
          className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          title="Close"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 divide-y divide-zinc-100 overflow-y-auto text-xs">
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="font-medium text-zinc-800">{driver.status.replace('_', ' ')}</span>
            {driver.isStale && <span className="text-amber-600">· Stale fix</span>}
          </div>
          <span className="tabular-nums text-zinc-500">{driver.phone}</span>
        </div>

        <div className="space-y-2 px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
            Telemetry
          </div>
          {loc ? (
            <dl className="space-y-1.5">
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Coordinates</dt>
                <dd className="font-mono tabular-nums text-zinc-900">
                  {loc.latitude.toFixed(5)}, {loc.longitude.toFixed(5)}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Accuracy</dt>
                <dd className="tabular-nums text-zinc-900">
                  {loc.accuracy !== null ? `±${Math.round(loc.accuracy)} m` : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Speed</dt>
                <dd className="tabular-nums text-zinc-900">
                  {speedKmh} km/h
                  {loc.speed !== null ? (
                    <span className="text-zinc-400"> ({loc.speed.toFixed(1)} m/s)</span>
                  ) : null}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Heading</dt>
                <dd className="tabular-nums text-zinc-900">{formatCompass(loc.heading)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500">Last update</dt>
                <dd className="tabular-nums text-zinc-900">
                  {new Date(loc.recordedAt).toLocaleTimeString()}
                </dd>
              </div>
              {driver.geofences.length > 0 && (
                <div className="flex justify-between gap-2">
                  <dt className="text-zinc-500">Zone</dt>
                  <dd className="truncate text-zinc-900">
                    {driver.geofences.map((g) => g.name).join(', ')}
                  </dd>
                </div>
              )}
            </dl>
          ) : (
            <p className="text-zinc-400">No GPS coordinates recorded.</p>
          )}
        </div>

        <div className="space-y-2.5 px-4 py-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              Booking
            </span>
            {driver.activeBooking && (
              <span className="font-mono text-[11px] text-zinc-600">
                {driver.activeBooking.id} · {driver.activeBooking.status}
              </span>
            )}
          </div>

          {driver.activeBooking ? (
            <div className="space-y-2.5">
              <div className="font-medium text-zinc-900">{driver.activeBooking.passengerName}</div>
              <div className="space-y-1.5 border-l-2 border-zinc-200 pl-3 text-zinc-600">
                <div>{driver.activeBooking.pickupAddress}</div>
                <div>{driver.activeBooking.dropoffAddress}</div>
              </div>
              {driver.eta && (
                <div className="flex justify-between text-zinc-600">
                  <span>Remaining</span>
                  <span className="font-medium tabular-nums text-zinc-900">
                    {(driver.eta.distanceMeters / 1000).toFixed(1)} km · ~{driver.eta.etaMinutes}{' '}
                    min
                  </span>
                </div>
              )}
              <button
                onClick={() => onCompleteBooking(driver.activeBooking!.id)}
                className="w-full rounded-md border border-zinc-300 bg-white py-1.5 font-medium text-zinc-800 transition hover:bg-zinc-50"
              >
                Complete booking
              </button>
            </div>
          ) : (
            <p className="text-zinc-400">No active assignment.</p>
          )}
        </div>

        <div className="space-y-2.5 px-4 py-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              Route history
            </span>
            {showRouteOnMap && (
              <button onClick={onClearRoute} className="text-zinc-500 underline hover:text-zinc-900">
                Clear
              </button>
            )}
          </div>

          <div className="flex gap-2">
            {driver.activeBooking && (
              <button
                onClick={() => onLoadHistory(true)}
                disabled={loadingHistory}
                className="flex-1 rounded-md bg-zinc-900 py-1.5 font-medium text-white transition hover:bg-zinc-800 disabled:opacity-50"
              >
                {loadingHistory ? 'Loading...' : 'Booking route'}
              </button>
            )}
            <button
              onClick={() => onLoadHistory(false)}
              disabled={loadingHistory}
              className="flex-1 rounded-md border border-zinc-300 bg-white py-1.5 font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-50"
            >
              All history
            </button>
          </div>

          {showRouteOnMap && (
            <div className="space-y-2 rounded-md border border-zinc-200 bg-zinc-50 p-2.5">
              <div className="flex justify-between tabular-nums text-zinc-600">
                <span>{history.length} points</span>
                <span>{(totalDistanceMeters / 1000).toFixed(2)} km</span>
              </div>

              {history.length > 0 && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-500">Replay</span>
                    {replayIndex !== null ? (
                      <button
                        onClick={() => onReplayChange(null)}
                        className="text-zinc-700 underline"
                      >
                        Reset
                      </button>
                    ) : (
                      <button
                        onClick={() => onReplayChange(0)}
                        className="font-medium text-zinc-900 underline"
                      >
                        Scrub
                      </button>
                    )}
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, history.length - 1)}
                    value={replayIndex ?? history.length - 1}
                    onChange={(e) => onReplayChange(Number(e.target.value))}
                    className="w-full accent-zinc-900"
                  />
                  {replayIndex !== null && history[replayIndex] && (
                    <div className="flex justify-between font-mono text-[11px] tabular-nums text-zinc-600">
                      <span>
                        {history[replayIndex].latitude.toFixed(5)},{' '}
                        {history[replayIndex].longitude.toFixed(5)}
                      </span>
                      <span>{new Date(history[replayIndex].recordedAt).toLocaleTimeString()}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
