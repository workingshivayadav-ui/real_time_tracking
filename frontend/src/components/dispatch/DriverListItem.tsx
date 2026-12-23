'use client';

import { DRIVER_STATUS_DOT_CLASS } from '@/lib/geo';
import { LiveDriver } from '@/lib/types';

interface DriverListItemProps {
  driver: LiveDriver;
  selected: boolean;
  onSelect: (driverId: string) => void;
}

export default function DriverListItem({ driver, selected, onSelect }: DriverListItemProps) {
  return (
    <button
      onClick={() => onSelect(driver.driverId)}
      className={`w-full px-3.5 py-3 text-left transition ${
        selected ? 'bg-zinc-100' : 'bg-white hover:bg-zinc-50'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs font-medium text-zinc-900">{driver.fullName}</span>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] text-zinc-600">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              DRIVER_STATUS_DOT_CLASS[driver.status] || 'bg-zinc-400'
            }`}
          />
          {driver.status.replace('_', ' ')}
        </span>
      </div>

      <div className="mt-1 flex items-center justify-between text-[11px] text-zinc-500">
        <span className="font-mono">{driver.driverId}</span>
        <span>{driver.activeBooking ? driver.activeBooking.id : '—'}</span>
      </div>

      <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums text-zinc-400">
        <span className="font-mono">
          {driver.location
            ? `${driver.location.latitude.toFixed(4)}, ${driver.location.longitude.toFixed(4)}`
            : 'No fix'}
        </span>
        <span>
          {driver.location
            ? `${driver.isStale ? 'Stale · ' : ''}${new Date(
                driver.location.recordedAt,
              ).toLocaleTimeString()}`
            : ''}
        </span>
      </div>
    </button>
  );
}

