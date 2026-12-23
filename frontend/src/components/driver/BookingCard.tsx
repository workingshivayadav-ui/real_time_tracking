'use client';

import { BookingSummary } from '@/lib/types';

interface BookingCardProps {
  booking: BookingSummary | null;
  onRefresh: () => void;
  onComplete: () => void;
}

export default function BookingCard({ booking, onRefresh, onComplete }: BookingCardProps) {
  return (
    <div className="space-y-3 rounded-lg border border-zinc-200 bg-white p-4">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-zinc-500">Assigned booking</span>
        {booking && (
          <span className="font-mono text-[11px] text-zinc-700">
            {booking.id} · {booking.status}
          </span>
        )}
      </div>

      {booking ? (
        <>
          <div className="text-sm font-medium text-zinc-900">{booking.passengerName}</div>
          <div className="space-y-1 border-l-2 border-zinc-200 pl-3 text-xs text-zinc-600">
            <div>{booking.pickupAddress}</div>
            <div>{booking.dropoffAddress}</div>
          </div>
          <button
            onClick={onComplete}
            className="w-full rounded-md border border-zinc-300 bg-white py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
          >
            Complete booking
          </button>
        </>
      ) : (
        <div className="flex items-center justify-between text-xs text-zinc-500">
          <span>No active booking assigned.</span>
          <button
            onClick={onRefresh}
            className="font-medium text-zinc-800 underline hover:text-zinc-900"
          >
            Refresh
          </button>
        </div>
      )}
    </div>
  );
}

