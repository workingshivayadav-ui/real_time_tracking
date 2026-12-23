'use client';

import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import { WsConnectionStatus } from '@/hooks/useDispatchFleet';
import { AuthUser } from '@/lib/types';

interface DispatchHeaderProps {
  user: AuthUser | null;
  activeCount: number;
  totalCount: number;
  wsStatus: WsConnectionStatus;
  simRunning: boolean;
  showGeofences: boolean;
  onToggleSim: () => void;
  onToggleGeofences: () => void;
  onRefresh: () => void;
  onSwitchToDriver: () => void;
  onSignOut: () => void;
}

export default function DispatchHeader({
  user,
  activeCount,
  totalCount,
  wsStatus,
  simRunning,
  showGeofences,
  onToggleSim,
  onToggleGeofences,
  onRefresh,
  onSwitchToDriver,
  onSignOut,
}: DispatchHeaderProps) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 bg-white px-4 py-2.5">
      <div className="flex items-center gap-3">
        <span className="text-sm font-semibold tracking-tight text-zinc-900">
          LuxDrive Dispatch
        </span>
        <span className="text-xs text-zinc-400">·</span>
        <span className="text-xs tabular-nums text-zinc-500">
          {activeCount} active / {totalCount} drivers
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
          onClick={onToggleSim}
          className={`rounded-md px-2.5 py-1.5 font-medium transition ${
            simRunning
              ? 'bg-red-600 text-white hover:bg-red-700'
              : 'bg-zinc-900 text-white hover:bg-zinc-800'
          }`}
        >
          {simRunning ? 'Stop simulation' : 'Simulate fleet'}
        </button>

        <button
          onClick={onToggleGeofences}
          className={`rounded-md border px-2.5 py-1.5 font-medium transition ${
            showGeofences
              ? 'border-zinc-900 bg-zinc-100 text-zinc-900'
              : 'border-zinc-300 bg-white text-zinc-600 hover:bg-zinc-50'
          }`}
        >
          Zones
        </button>

        <button
          onClick={onRefresh}
          className="rounded-md border border-zinc-300 bg-white p-1.5 text-zinc-600 hover:bg-zinc-50"
          title="Refresh"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>

        <button
          onClick={onSwitchToDriver}
          className="rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 font-medium text-zinc-700 hover:bg-zinc-50"
        >
          Driver view
        </button>

        <Link
          href="/login"
          onClick={onSignOut}
          className="px-2 py-1.5 text-zinc-500 hover:text-zinc-900"
        >
          Sign out
        </Link>
      </div>
    </header>
  );
}

