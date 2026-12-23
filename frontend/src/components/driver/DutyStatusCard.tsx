'use client';

interface DutyStatusCardProps {
  availability: 'AVAILABLE' | 'OFFLINE';
  onToggle: () => void;
}

export default function DutyStatusCard({ availability, onToggle }: DutyStatusCardProps) {
  return (
    <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-white px-4 py-3">
      <div>
        <div className="text-xs font-medium text-zinc-900">Duty status</div>
        <div className="text-[11px] text-zinc-500">
          {availability === 'AVAILABLE' ? 'Ready for assignments' : 'Off duty'}
        </div>
      </div>
      <button
        onClick={onToggle}
        className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
          availability === 'AVAILABLE'
            ? 'bg-zinc-900 text-white'
            : 'border border-zinc-300 bg-white text-zinc-600'
        }`}
      >
        {availability === 'AVAILABLE' ? 'Available' : 'Offline'}
      </button>
    </div>
  );
}

