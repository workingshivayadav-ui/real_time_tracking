'use client';

import BookingCard from '@/components/driver/BookingCard';
import DriverHeader from '@/components/driver/DriverHeader';
import DutyStatusCard from '@/components/driver/DutyStatusCard';
import TelemetryCard from '@/components/driver/TelemetryCard';
import TrackingControlsCard from '@/components/driver/TrackingControlsCard';
import { useDriverTracker } from '@/hooks/useDriverTracker';

export default function DriverAppPage() {
  const tracker = useDriverTracker();

  return (
    <main className="min-h-screen bg-[#f8f9fa] px-4 py-6 text-zinc-900">
      <div className="mx-auto max-w-md space-y-4">
        <DriverHeader
          user={tracker.user}
          online={tracker.effectiveOnline}
          onSwitchToDispatch={tracker.switchToDispatcherView}
          onSignOut={tracker.signOut}
        />

        <DutyStatusCard
          availability={tracker.availability}
          onToggle={tracker.toggleAvailability}
        />

        <BookingCard
          booking={tracker.booking}
          onRefresh={tracker.loadBooking}
          onComplete={tracker.finishBooking}
        />

        <TrackingControlsCard
          trackingActive={tracker.trackingActive}
          gpsMode={tracker.gpsMode}
          intervalMs={tracker.intervalMs}
          gpsState={tracker.gpsState}
          gpsError={tracker.gpsError}
          onGpsModeChange={tracker.setGpsMode}
          onIntervalChange={tracker.setIntervalMs}
          onStart={tracker.startTracking}
          onStop={tracker.stopTracking}
        />

        <TelemetryCard
          effectiveOnline={tracker.effectiveOnline}
          simulateOffline={tracker.simulateOffline}
          offlineQueueCount={tracker.offlineQueueCount}
          lastCoords={tracker.lastCoords}
          lastSentStatus={tracker.lastSentStatus}
          sentCount={tracker.sentCount}
          onSimulateOfflineChange={tracker.setSimulateOffline}
        />
      </div>
    </main>
  );
}
