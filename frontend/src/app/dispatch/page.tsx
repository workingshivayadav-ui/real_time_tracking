'use client';

import dynamic from 'next/dynamic';
import DispatchHeader from '@/components/dispatch/DispatchHeader';
import DriverDetailPanel from '@/components/dispatch/DriverDetailPanel';
import DriverSidebar from '@/components/dispatch/DriverSidebar';
import { useDispatchFleet } from '@/hooks/useDispatchFleet';

const LiveMap = dynamic(() => import('@/components/dispatch/LiveMap'), {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-[436px] w-full items-center justify-center rounded-lg border border-zinc-200 bg-zinc-100 text-xs text-zinc-500">
      Loading map...
    </div>
  ),
});

export default function DispatchDashboardPage() {
  const fleet = useDispatchFleet();

  return (
    <div className="flex h-screen flex-col bg-[#f8f9fa] text-zinc-900">
      <DispatchHeader
        user={fleet.user}
        activeCount={fleet.activeCount}
        totalCount={fleet.drivers.length}
        wsStatus={fleet.wsStatus}
        simRunning={fleet.simRunning}
        showGeofences={fleet.showGeofences}
        onToggleSim={fleet.toggleFleetSimulator}
        onToggleGeofences={() => fleet.setShowGeofences((v) => !v)}
        onRefresh={fleet.loadSnapshot}
        onSwitchToDriver={fleet.switchToDriverView}
        onSignOut={fleet.signOut}
      />

      {fleet.notice && (
        <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-100 px-4 py-1.5 text-xs text-zinc-700">
          <span>{fleet.notice}</span>
          <button
            onClick={() => fleet.setNotice(null)}
            className="text-zinc-500 hover:text-zinc-900"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        <DriverSidebar
          drivers={fleet.filteredDrivers}
          loading={fleet.loading}
          searchQuery={fleet.searchQuery}
          statusFilter={fleet.statusFilter}
          selectedDriverId={fleet.selectedDriverId}
          onSearchChange={fleet.setSearchQuery}
          onStatusFilterChange={fleet.setStatusFilter}
          onSelectDriver={fleet.selectDriver}
        />

        <section className="relative flex min-h-[460px] min-w-0 flex-1 p-3 lg:min-h-0">
          <div className="relative h-full min-h-[436px] w-full flex-1 lg:min-h-0">
            <LiveMap
              drivers={fleet.filteredDrivers}
              selectedDriverId={fleet.selectedDriverId}
              onSelectDriver={fleet.selectDriver}
              geofences={fleet.geofences}
              showGeofences={fleet.showGeofences}
              historyRoute={fleet.showRouteOnMap ? fleet.historyRoute : []}
              replayIndex={fleet.replayIndex}
            />
          </div>
        </section>

        {fleet.selectedDriver && (
          <div className="h-96 w-full shrink-0 lg:h-full lg:w-80 xl:w-96">
            <DriverDetailPanel
              driver={fleet.selectedDriver}
              history={fleet.historyRoute}
              totalDistanceMeters={fleet.totalDistanceMeters}
              loadingHistory={fleet.loadingHistory}
              showRouteOnMap={fleet.showRouteOnMap}
              replayIndex={fleet.replayIndex}
              onClose={() => fleet.selectDriver(null)}
              onLoadHistory={fleet.loadHistory}
              onClearRoute={fleet.clearRoute}
              onReplayChange={fleet.setReplayIndex}
              onCompleteBooking={fleet.finishBooking}
            />
          </div>
        )}
      </div>
    </div>
  );
}
