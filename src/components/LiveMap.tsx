import React, { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { CitySector, Courier, GeoPoint } from '../lib/types';

if (typeof window !== 'undefined' && typeof maplibregl.setWorkerUrl === 'function') {
  maplibregl.setWorkerUrl(`${window.location.origin}/maplibre-gl-worker.js`);
}

interface LiveMapProps {
  center: GeoPoint;
  zoom?: number;
  darkMode: boolean;
  primaryColor?: string;
  baseLocation?: GeoPoint;
  pickupLocation?: GeoPoint;
  dropoffLocation?: GeoPoint;
  routePickupToDrop?: [number, number][];
  routeReturnToBase?: [number, number][];
  couriers?: Courier[];
  sectors?: CitySector[];
  pickMode?: 'pickup' | 'dropoff' | 'base' | null;
  onMapPick?: (point: GeoPoint) => void;
  className?: string;
}

function makeCirclePolygon(lng: number, lat: number, radiusKm: number, points = 40): [number, number][] {
  const coords: [number, number][] = [];
  const dLat = radiusKm / 111.32;
  const dLng = radiusKm / (111.32 * Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i <= points; i++) {
    const angle = (i / points) * Math.PI * 2;
    coords.push([lng + Math.cos(angle) * dLng, lat + Math.sin(angle) * dLat]);
  }
  return coords;
}

function buildCartoStyle(darkMode: boolean): maplibregl.StyleSpecification {
  const tileUrl = darkMode
    ? 'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png'
    : 'https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png';
  return {
    version: 8,
    sources: {
      carto: {
        type: 'raster',
        tiles: [tileUrl],
        tileSize: 256,
        attribution: '© OpenStreetMap · © CARTO',
      },
    },
    layers: [
      {
        id: 'carto-layer',
        type: 'raster',
        source: 'carto',
        minzoom: 0,
        maxzoom: 19,
      },
    ],
  };
}

export const LiveMap: React.FC<LiveMapProps> = ({
  center,
  zoom = 13,
  darkMode,
  primaryColor = '#FF4D2D',
  baseLocation,
  pickupLocation,
  dropoffLocation,
  routePickupToDrop,
  routeReturnToBase,
  couriers = [],
  sectors = [],
  pickMode = null,
  onMapPick,
  className = 'h-72 w-full',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const onPickRef = useRef(onMapPick);
  const pickModeRef = useRef(pickMode);

  useEffect(() => {
    onPickRef.current = onMapPick;
    pickModeRef.current = pickMode;
  }, [onMapPick, pickMode]);

  useEffect(() => {
    if (!containerRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: buildCartoStyle(darkMode),
      center: [center.lng, center.lat],
      zoom,
      attributionControl: { compact: true },
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    map.on('click', (e: maplibregl.MapMouseEvent) => {
      if (pickModeRef.current && onPickRef.current) {
        onPickRef.current({
          lat: Number(e.lngLat.lat.toFixed(5)),
          lng: Number(e.lngLat.lng.toFixed(5)),
          label: `${e.lngLat.lat.toFixed(4)}, ${e.lngLat.lng.toFixed(4)}`,
        });
      }
    });

    mapRef.current = map;
    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, [darkMode]);

  // Sync routes, sector overlays & markers cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const applyLayers = () => {
      if (!map.isStyleLoaded()) return;

      // Sectors overlay
      const sectorFeatures = sectors.map((s) => ({
        type: 'Feature' as const,
        properties: { name: s.name, color: s.color },
        geometry: {
          type: 'Polygon' as const,
          coordinates: [makeCirclePolygon(s.centerLng, s.centerLat, s.radiusKm)],
        },
      }));
      const sectorGeo = { type: 'FeatureCollection' as const, features: sectorFeatures };
      if (map.getSource('sectors-src')) {
        (map.getSource('sectors-src') as maplibregl.GeoJSONSource).setData(sectorGeo);
      } else {
        map.addSource('sectors-src', { type: 'geojson', data: sectorGeo });
        map.addLayer({
          id: 'sectors-fill',
          type: 'fill',
          source: 'sectors-src',
          paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.08 },
        });
        map.addLayer({
          id: 'sectors-line',
          type: 'line',
          source: 'sectors-src',
          paint: { 'line-color': ['get', 'color'], 'line-width': 1.2, 'line-opacity': 0.35, 'line-dasharray': [2, 2] },
        });
      }

      // Main pickup -> dropoff street route
      const mainLine = {
        type: 'Feature' as const,
        properties: {},
        geometry: { type: 'LineString' as const, coordinates: routePickupToDrop && routePickupToDrop.length > 1 ? routePickupToDrop : [] },
      };
      if (map.getSource('route-main')) {
        (map.getSource('route-main') as maplibregl.GeoJSONSource).setData(mainLine);
      } else {
        map.addSource('route-main', { type: 'geojson', data: mainLine });
        map.addLayer({
          id: 'route-main-layer',
          type: 'line',
          source: 'route-main',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': primaryColor, 'line-width': 4.5, 'line-opacity': 0.92 },
        });
      }

      // Empty return route to base office
      const returnLine = {
        type: 'Feature' as const,
        properties: {},
        geometry: { type: 'LineString' as const, coordinates: routeReturnToBase && routeReturnToBase.length > 1 ? routeReturnToBase : [] },
      };
      if (map.getSource('route-return')) {
        (map.getSource('route-return') as maplibregl.GeoJSONSource).setData(returnLine);
      } else {
        map.addSource('route-return', { type: 'geojson', data: returnLine });
        map.addLayer({
          id: 'route-return-layer',
          type: 'line',
          source: 'route-return',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#64748B', 'line-width': 3, 'line-dasharray': [2, 2], 'line-opacity': 0.78 },
        });
      }
    };

    if (map.isStyleLoaded()) {
      applyLayers();
    } else {
      map.once('load', applyLayers);
    }

    // Refresh DOM markers
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const addMarker = (pt: GeoPoint, bg: string, label: string, sub?: string) => {
      const el = document.createElement('div');
      el.className = 'flex flex-col items-center pointer-events-auto cursor-pointer transition-transform duration-200 hover:scale-110';
      el.innerHTML = `
        <div style="background:${bg};" class="px-2 py-0.5 mb-1 rounded-md text-[10px] font-bold text-white shadow-md whitespace-nowrap">
          ${label}
        </div>
        <div style="background:${bg};" class="w-4 h-4 rounded-full border-2 border-white shadow-lg"></div>
      `;
      const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([pt.lng, pt.lat]);
      if (sub) marker.setPopup(new maplibregl.Popup({ offset: 20 }).setText(sub));
      marker.addTo(map);
      markersRef.current.push(marker);
    };

    if (baseLocation) addMarker(baseLocation, '#0F172A', 'Base', baseLocation.label || 'Oficina central');
    if (pickupLocation) addMarker(pickupLocation, '#10B981', 'Recogida', pickupLocation.label || 'Punto de recogida');
    if (dropoffLocation) addMarker(dropoffLocation, primaryColor, 'Entrega', dropoffLocation.label || 'Punto de entrega');

    couriers.forEach((c) => {
      const color =
        c.emergencyActive || c.status === 'VARADO' || c.status === 'EN_PROBLEMA'
          ? '#EF4444'
          : c.status === 'LIBRE'
          ? '#10B981'
          : c.status === 'OCUPADO'
          ? '#F59E0B'
          : '#64748B';
      addMarker(c.location, color, c.name.split(' ')[0], `${c.name} · ${c.status}`);
    });

    // Fit bounds cleanly when both pickup & dropoff exist
    if (pickupLocation && dropoffLocation) {
      const bounds = new maplibregl.LngLatBounds();
      bounds.extend([pickupLocation.lng, pickupLocation.lat]);
      bounds.extend([dropoffLocation.lng, dropoffLocation.lat]);
      if (baseLocation) bounds.extend([baseLocation.lng, baseLocation.lat]);
      map.fitBounds(bounds, { padding: 48, maxZoom: 14.5, duration: 500 });
    }
  }, [baseLocation, pickupLocation, dropoffLocation, routePickupToDrop, routeReturnToBase, couriers, sectors, primaryColor]);

  return (
    <div className={`relative overflow-hidden rounded-2xl border border-slate-200/80 dark:border-slate-800 ${className}`}>
      <div ref={containerRef} className={`h-full w-full ${pickMode ? 'cursor-crosshair' : ''}`} />
      {pickMode && (
        <div className="pointer-events-none absolute top-3 left-3 z-10 rounded-xl bg-slate-900/85 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md">
          Toca el mapa para fijar {pickMode === 'pickup' ? 'recogida' : pickMode === 'base' ? 'oficina base' : 'entrega'}
        </div>
      )}
    </div>
  );
};
