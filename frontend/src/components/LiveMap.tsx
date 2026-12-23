'use client';

import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { GeofenceInfo, HistoryPoint, LiveDriver } from '@/lib/types';

interface LiveMapProps {
  drivers: LiveDriver[];
  selectedDriverId: string | null;
  onSelectDriver: (driverId: string) => void;
  geofences: GeofenceInfo[];
  showGeofences: boolean;
  historyRoute: HistoryPoint[];
  replayIndex: number | null;
}

const STATUS_DOT: Record<string, string> = {
  ON_TRIP: '#2563eb',
  EN_ROUTE: '#d97706',
  AVAILABLE: '#059669',
  OFFLINE: '#71717a',
};

function buildMarkerHtml(driver: LiveDriver, isSelected: boolean): string {
  const color = STATUS_DOT[driver.status] || STATUS_DOT.OFFLINE;
  const heading = driver.location?.heading ?? 0;
  const opacity = driver.isStale ? 'opacity: 0.65;' : '';
  const ring = isSelected
    ? 'box-shadow: 0 0 0 3px #18181b, 0 2px 6px rgba(0,0,0,0.28);'
    : 'box-shadow: 0 1px 4px rgba(0,0,0,0.28);';

  return `
    <div style="width:92px;display:flex;flex-direction:column;align-items:center;${opacity}">
      <div style="
        width:28px;height:28px;border-radius:9999px;
        background:${color};${ring}
        display:flex;align-items:center;justify-content:center;
        border:2px solid #ffffff;
      ">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none"
          style="transform:rotate(${heading}deg);transition:transform 0.35s ease;">
          <path d="M12 2L19 20L12 16L5 20L12 2Z" fill="#ffffff"/>
        </svg>
      </div>
      <div style="
        margin-top:3px;padding:1px 5px;border-radius:4px;
        background:#ffffff;color:#18181b;
        font-size:10px;font-weight:600;white-space:nowrap;
        border:1px solid #d4d4d8;
        box-shadow:0 1px 2px rgba(0,0,0,0.08);
      ">${driver.driverId}</div>
    </div>
  `;
}

export default function LiveMap({
  drivers,
  selectedDriverId,
  onSelectDriver,
  geofences,
  showGeofences,
  historyRoute,
  replayIndex,
}: LiveMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersRef = useRef<Map<string, L.Marker>>(new Map());
  const animFramesRef = useRef<Map<string, number>>(new Map());
  const geofenceLayerRef = useRef<L.LayerGroup | null>(null);
  const bookingPinsLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const replayMarkerRef = useRef<L.CircleMarker | null>(null);
  const [mapTheme, setMapTheme] = useState<'street' | 'dark'>('street');

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [51.5074, -0.1278],
      zoom: 12,
      zoomControl: true,
    });

    tileLayerRef.current = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    geofenceLayerRef.current = L.layerGroup().addTo(map);
    bookingPinsLayerRef.current = L.layerGroup().addTo(map);
    routeLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const invalidateTimer = setTimeout(() => {
      map.invalidateSize();
    }, 150);

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(el);

    const markers = markersRef.current;
    const anims = animFramesRef.current;

    return () => {
      clearTimeout(invalidateTimer);
      resizeObserver.disconnect();
      for (const frame of anims.values()) {
        cancelAnimationFrame(frame);
      }
      anims.clear();
      markers.clear();
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (mapTheme === 'dark') {
      el.classList.add('leaflet-dark-tiles');
    } else {
      el.classList.remove('leaflet-dark-tiles');
    }
  }, [mapTheme]);

  useEffect(() => {
    const layer = geofenceLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (!showGeofences) return;

    for (const zone of geofences) {
      if (zone.centerLat === undefined || zone.centerLng === undefined || !zone.radiusMeters) {
        continue;
      }
      const circle = L.circle([zone.centerLat, zone.centerLng], {
        radius: zone.radiusMeters,
        color: zone.color || '#2563eb',
        fillColor: zone.color || '#2563eb',
        fillOpacity: 0.08,
        weight: 1.5,
        dashArray: '5 4',
      });
      circle.bindTooltip(`${zone.name}`, { sticky: true });
      circle.addTo(layer);
    }
  }, [geofences, showGeofences]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const activeIds = new Set<string>();

    for (const driver of drivers) {
      if (!driver.location) continue;
      activeIds.add(driver.driverId);

      const targetLatLng = L.latLng(driver.location.latitude, driver.location.longitude);
      const isSelected = driver.driverId === selectedDriverId;
      const icon = L.divIcon({
        className: 'driver-marker-icon',
        html: buildMarkerHtml(driver, isSelected),
        iconSize: [92, 50],
        iconAnchor: [46, 14],
      });

      const existing = markersRef.current.get(driver.driverId);
      if (!existing) {
        const marker = L.marker(targetLatLng, { icon }).addTo(map);
        marker.on('click', () => onSelectDriver(driver.driverId));
        markersRef.current.set(driver.driverId, marker);
      } else {
        existing.setIcon(icon);
        const startLatLng = existing.getLatLng();

        if (
          Math.abs(startLatLng.lat - targetLatLng.lat) > 1e-7 ||
          Math.abs(startLatLng.lng - targetLatLng.lng) > 1e-7
        ) {
          const prevAnim = animFramesRef.current.get(driver.driverId);
          if (prevAnim) cancelAnimationFrame(prevAnim);

          const startTime = performance.now();
          const duration = 750;

          const step = (now: number) => {
            const t = Math.min(1, (now - startTime) / duration);
            const eased = 1 - Math.pow(1 - t, 3);
            const lat = startLatLng.lat + (targetLatLng.lat - startLatLng.lat) * eased;
            const lng = startLatLng.lng + (targetLatLng.lng - startLatLng.lng) * eased;
            existing.setLatLng([lat, lng]);
            if (t < 1) {
              const id = requestAnimationFrame(step);
              animFramesRef.current.set(driver.driverId, id);
            } else {
              animFramesRef.current.delete(driver.driverId);
            }
          };

          const id = requestAnimationFrame(step);
          animFramesRef.current.set(driver.driverId, id);
        }
      }
    }

    for (const [driverId, marker] of markersRef.current.entries()) {
      if (!activeIds.has(driverId)) {
        marker.remove();
        markersRef.current.delete(driverId);
      }
    }
  }, [drivers, selectedDriverId, onSelectDriver]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedDriverId) return;
    const selected = drivers.find((d) => d.driverId === selectedDriverId);
    if (selected?.location) {
      map.panTo([selected.location.latitude, selected.location.longitude], {
        animate: true,
        duration: 0.5,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDriverId]);

  const selectedDriver = drivers.find((d) => d.driverId === selectedDriverId);
  const selectedBookingId = selectedDriver?.activeBooking?.id ?? null;
  const pickupLat = selectedDriver?.activeBooking?.pickupLat ?? null;
  const pickupLng = selectedDriver?.activeBooking?.pickupLng ?? null;
  const pickupAddress = selectedDriver?.activeBooking?.pickupAddress ?? '';
  const dropoffLat = selectedDriver?.activeBooking?.dropoffLat ?? null;
  const dropoffLng = selectedDriver?.activeBooking?.dropoffLng ?? null;
  const dropoffAddress = selectedDriver?.activeBooking?.dropoffAddress ?? '';

  useEffect(() => {
    const layer = bookingPinsLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    if (
      selectedBookingId &&
      pickupLat !== null &&
      pickupLng !== null &&
      dropoffLat !== null &&
      dropoffLng !== null
    ) {
      L.circleMarker([pickupLat, pickupLng], {
        radius: 6,
        color: '#ffffff',
        weight: 2,
        fillColor: '#059669',
        fillOpacity: 1,
      })
        .bindTooltip(`Pickup: ${pickupAddress}`)
        .addTo(layer);

      L.circleMarker([dropoffLat, dropoffLng], {
        radius: 6,
        color: '#ffffff',
        weight: 2,
        fillColor: '#dc2626',
        fillOpacity: 1,
      })
        .bindTooltip(`Dropoff: ${dropoffAddress}`)
        .addTo(layer);
    }
  }, [selectedBookingId, pickupLat, pickupLng, pickupAddress, dropoffLat, dropoffLng, dropoffAddress]);

  useEffect(() => {
    const layer = routeLayerRef.current;
    const map = mapRef.current;
    if (!layer || !map) return;
    layer.clearLayers();
    if (replayMarkerRef.current) {
      replayMarkerRef.current.remove();
      replayMarkerRef.current = null;
    }

    if (historyRoute.length > 0) {
      const coords = historyRoute.map((p) => [p.latitude, p.longitude] as [number, number]);
      L.polyline(coords, {
        color: '#2563eb',
        weight: 3.5,
        opacity: 0.9,
      }).addTo(layer);

      L.circleMarker(coords[0], {
        radius: 5,
        color: '#ffffff',
        weight: 2,
        fillColor: '#059669',
        fillOpacity: 1,
      })
        .bindTooltip(`Start (${new Date(historyRoute[0].recordedAt).toLocaleTimeString()})`)
        .addTo(layer);

      if (coords.length > 1) {
        map.fitBounds(L.latLngBounds(coords), { padding: [48, 48], maxZoom: 15 });
      }
    }
  }, [historyRoute]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (replayIndex === null || !historyRoute[replayIndex]) {
      if (replayMarkerRef.current) {
        replayMarkerRef.current.remove();
        replayMarkerRef.current = null;
      }
      return;
    }

    const pt = historyRoute[replayIndex];
    if (!replayMarkerRef.current) {
      replayMarkerRef.current = L.circleMarker([pt.latitude, pt.longitude], {
        radius: 7,
        color: '#ffffff',
        fillColor: '#18181b',
        fillOpacity: 1,
        weight: 2,
      }).addTo(map);
    } else {
      replayMarkerRef.current.setLatLng([pt.latitude, pt.longitude]);
    }
  }, [replayIndex, historyRoute]);

  return (
    <div className="relative h-full min-h-[436px] w-full overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100">
      <div ref={containerRef} className="absolute inset-0 h-full w-full" />
      <div className="absolute right-3 top-3 z-[1000] inline-flex overflow-hidden rounded-md border border-zinc-300 bg-white text-[11px] font-medium shadow-sm">
        <button
          type="button"
          onClick={() => setMapTheme('street')}
          className={`px-2.5 py-1 transition ${
            mapTheme === 'street' ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100'
          }`}
        >
          Light
        </button>
        <button
          type="button"
          onClick={() => setMapTheme('dark')}
          className={`px-2.5 py-1 transition ${
            mapTheme === 'dark' ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100'
          }`}
        >
          Dark
        </button>
      </div>
    </div>
  );
}
