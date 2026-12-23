'use client';

import { SubmitLocationPayload } from '@/lib/types';

interface TelemetryCardProps {
  effectiveOnline: boolean;
  simulateOffline: boolean;
  offlineQueueCount: number;
  lastCoords: SubmitLocationPayload | null;
  lastSentStatus: string;
  sentCount: number;
  onSimulateOfflineChange: (checked: boolean) => void;
}

export default function TelemetryCard({
  effectiveOnline,
  simulateOffline,
  offlineQueueCount,
  lastCoords,
  lastSentStatus,
  sentCount,
  onSimulateOfflineChange,
}: TelemetryCardProps) {
  return (
    <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200 bg-white text-xs">
      <div className="flex items-center justify-between px-4 py-3">
        <label className="flex cursor-pointer items-center gap-2 text-zinc-700">
          <input
            type="checkbox"
            checked={simulateOffline}
            onChange={(e) => onSimulateOfflineChange(e.target.checked)}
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
            /{' '}
            {lastCoords?.heading !== null && lastCoords?.heading !== undefined
              ? `${Math.round(lastCoords.heading)}°`
              : '—'}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-zinc-500">Transmission ({sentCount} sent)</span>
          <span className="tabular-nums text-zinc-700">{lastSentStatus}</span>
        </div>
      </div>
    </div>
  );
}

