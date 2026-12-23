'use client';

import { GpsState } from '@/hooks/useDriverTracker';

const INTERVAL_OPTIONS = [
  { label: '2s', ms: 2000 },
  { label: '5s (default)', ms: 5000 },
  { label: '10s', ms: 10000 },
  { label: '15s', ms: 15000 },
];

interface TrackingControlsCardProps {
  trackingActive: boolean;
  gpsMode: 'device' | 'simulated';
  intervalMs: number;
  gpsState: GpsState;
  gpsError: string | null;
  onGpsModeChange: (mode: 'device' | 'simulated') => void;
  onIntervalChange: (ms: number) => void;
  onStart: () => void;
  onStop: () => void;
}

export default function TrackingControlsCard({
  trackingActive,
  gpsMode,
  intervalMs,
  gpsState,
  gpsError,
  onGpsModeChange,
  onIntervalChange,
  onStart,
  onStop,
}: TrackingControlsCardProps) {
  return (
    <div className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-zinc-500">Location sharing</span>
        <span className="font-medium text-zinc-800">{trackingActive ? 'Active' : 'Stopped'}</span>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <div>
          <label className="mb-1 block text-[11px] text-zinc-500">Source</label>
          <select
            value={gpsMode}
            onChange={(e) => onGpsModeChange(e.target.value as 'device' | 'simulated')}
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
            onChange={(e) => onIntervalChange(Number(e.target.value))}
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
          onClick={onStart}
          className="w-full rounded-md bg-zinc-900 py-2 text-xs font-medium text-white transition hover:bg-zinc-800"
        >
          Start tracking
        </button>
      ) : (
        <button
          onClick={onStop}
          className="w-full rounded-md bg-red-600 py-2 text-xs font-medium text-white transition hover:bg-red-700"
        >
          Stop tracking
        </button>
      )}
    </div>
  );
}

