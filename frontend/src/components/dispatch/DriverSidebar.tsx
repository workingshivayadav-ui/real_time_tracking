'use client';

import { Search } from 'lucide-react';
import { LiveDriver } from '@/lib/types';
import DriverListItem from './DriverListItem';

const STATUS_FILTERS = ['ALL', 'ON_TRIP', 'EN_ROUTE', 'AVAILABLE', 'OFFLINE'] as const;

interface DriverSidebarProps {
  drivers: LiveDriver[];
  loading: boolean;
  searchQuery: string;
  statusFilter: string;
  selectedDriverId: string | null;
  onSearchChange: (q: string) => void;
  onStatusFilterChange: (status: string) => void;
  onSelectDriver: (driverId: string) => void;
}

export default function DriverSidebar({
  drivers,
  loading,
  searchQuery,
  statusFilter,
  selectedDriverId,
  onSearchChange,
  onStatusFilterChange,
  onSelectDriver,
}: DriverSidebarProps) {
  return (
    <aside className="flex w-full shrink-0 flex-col border-b border-zinc-200 bg-white lg:w-72 xl:w-80 lg:border-b-0 lg:border-r">
      <div className="space-y-2 border-b border-zinc-200 p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Filter driver or booking..."
            className="w-full rounded-md border border-zinc-300 bg-white py-1.5 pl-8 pr-2.5 text-xs text-zinc-900 placeholder:text-zinc-400 outline-none focus:border-zinc-900"
          />
        </div>

        <div className="flex flex-wrap gap-1">
          {STATUS_FILTERS.map((st) => (
            <button
              key={st}
              onClick={() => onStatusFilterChange(st)}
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
        ) : drivers.length === 0 ? (
          <div className="p-6 text-center text-xs text-zinc-400">No matching drivers.</div>
        ) : (
          drivers.map((driver) => (
            <DriverListItem
              key={driver.driverId}
              driver={driver}
              selected={driver.driverId === selectedDriverId}
              onSelect={onSelectDriver}
            />
          ))
        )}
      </div>
    </aside>
  );
}

