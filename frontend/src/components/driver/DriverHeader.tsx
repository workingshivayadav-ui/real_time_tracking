'use client';

import Link from 'next/link';
import { AuthUser } from '@/lib/types';

interface DriverHeaderProps {
  user: AuthUser | null;
  online: boolean;
  onSwitchToDispatch: () => void;
  onSignOut: () => void;
}

export default function DriverHeader({
  user,
  online,
  onSwitchToDispatch,
  onSignOut,
}: DriverHeaderProps) {
  return (
    <header className="flex items-center justify-between rounded-lg border border-zinc-200 bg-white px-4 py-3">
      <div>
        <div className="flex items-center gap-2 text-xs text-zinc-500">
          <span className="font-mono font-medium text-zinc-800">{user?.driverId}</span>
          <span>·</span>
          <span className="inline-flex items-center gap-1">
            <span
              className={`h-1.5 w-1.5 rounded-full ${online ? 'bg-emerald-600' : 'bg-red-500'}`}
            />
            {online ? 'Online' : 'Offline'}
          </span>
        </div>
        <h1 className="text-sm font-semibold text-zinc-900">{user?.fullName}</h1>
      </div>

      <div className="flex items-center gap-3 text-xs">
        <button
          onClick={onSwitchToDispatch}
          className="font-medium text-zinc-700 hover:text-zinc-900"
        >
          Dispatch
        </button>
        <Link href="/login" onClick={onSignOut} className="text-zinc-500 hover:text-zinc-900">
          Sign out
        </Link>
      </div>
    </header>
  );
}

