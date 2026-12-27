import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { CitySector, Courier, GeoPoint } from '../lib/types';
import { findSectorForPoint } from '../lib/pricing';

if (typeof window !== 'undefined' && typeof maplibregl.setWorkerUrl === 'function') {
  maplibregl.setWorkerUrl(`${window.location.origin}/maplibre-gl-worker.js`);
}

interface LiveMapProps {
  center: GeoPoint;
  zoom?: number;
  darkMode: boolean;
  city?: string;
  primaryColor?: string;
  baseLocation?: GeoPoint;
  pickupLocation?: GeoPoint;
  dropoffLocation?: GeoPoint;
  routePickupToDrop?: [number, number][];
  routeReturnToBase?: [number, number][];
  couriers?: Courier[];
  sectors?: CitySector[];
  showSectorLabels?: boolean;
  pickMode?: 'pickup' | 'dropoff' | 'base' | 'sector' | null;
  onMapPick?: (point: GeoPoint) => void;
  onSectorClick?: (sector: CitySector) => void;
  className?: string;
}

const ZONE_LABELS: Record<'same' | 'near' | 'far', string> = {
  same: 'Mismo',
  near: 'Cercano',
  far: 'Lejano',
};

function makeCirclePolygon(lng: number, lat: number, radiusKm: number, points = 48): [number, number][] {
  const coords: [number, number][] = [];
  const dLat = radiusKm / 111.32;
  const dLng = radiusKm / (111.32 * Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i <= points; i++) {
    const angle = (i / points) * Math.PI * 2;
    coords.push([lng + Math.cos(angle) * dLng, lat + Math.sin(angle) * dLat]);
  }
  return coords;
}

function buildRasterStyle(darkMode: boolean, useOsmFallback: boolean): maplibregl.StyleSpecification {
  if (useOsmFallback) {
    return {
      version: 8,
      sources: {
        basemap: {
          type: 'raster',
          tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
          tileSize: 256,
          attribution: '© OpenStreetMap',
        },
      },
      layers: [
        {
          id: 'basemap-layer',
          type: 'raster',
          source: 'basemap',
          minzoom: 0,
          maxzoom: 19,
        },
      ],
    };
  }

  if (darkMode) {
    return {
      version: 8,
      sources: {
        basemap: {
          type: 'raster',
          tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
          tileSize: 256,
          attribution: '© Esri · © OpenStreetMap',
        },
        labels: {
          type: 'raster',
          tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}'],
          tileSize: 256,
        },
      },
      layers: [
        {
          id: 'basemap-layer',
          type: 'raster',
          source: 'basemap',
          minzoom: 0,
          maxzoom: 16,
        },
        {
          id: 'labels-layer',
          type: 'raster',
          source: 'labels',
          minzoom: 0,
          maxzoom: 16,
        },
      ],
    };
  }

  return {
    version: 8,
    sources: {
      basemap: {
        type: 'raster',
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'],
        tileSize: 256,
        attribution: '© Esri · © OpenStreetMap',
      },
    },
    layers: [
      {
        id: 'basemap-layer',
        type: 'raster',
        source: 'basemap',
        minzoom: 0,
        maxzoom: 19,
      },
    ],
  };
}

// Create marker DOM element safely without innerHTML (prevents XSS)
function createMarkerElement(bg: string, label: string, subtle = false): HTMLDivElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'flex flex-col items-center pointer-events-auto cursor-pointer select-none transition-transform duration-150 hover:scale-105';

  const badge = document.createElement('div');
  badge.style.backgroundColor = bg;
  badge.className = subtle
    ? 'px-1.5 py-0.5 mb-0.5 rounded text-[9px] font-bold text-white shadow whitespace-nowrap opacity-90'
    : 'px-2 py-0.5 mb-1 rounded-md text-[10px] font-bold text-white shadow-md whitespace-nowrap';
  badge.textContent = label;

  const dot = document.createElement('div');
  dot.style.backgroundColor = bg;
  dot.className = subtle
    ? 'w-2.5 h-2.5 rounded-full border border-white shadow'
    : 'w-4 h-4 rounded-full border-2 border-white shadow-lg';

  wrapper.appendChild(badge);
  wrapper.appendChild(dot);
  return wrapper;
}

// Pure DOM 2D slippy tile fallback (CARTO/OSM <img> tiles + SVG sectors/routes) if WebGL is unavailable
function latLngToWorldPx(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const scale = 256 * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * scale;
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function worldPxToLatLng(x: number, y: number, zoom: number): { lat: number; lng: number } {
  const scale = 256 * Math.pow(2, zoom);
  const lng = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat, lng };
}

const SlippyFallbackMap: React.FC<LiveMapProps> = ({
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
  pickMode,
  onMapPick,
  onSectorClick,
  className = 'h-72 w-full',
}) => {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 600, h: 320 });
  const [viewZoom, setViewZoom] = useState(Math.round(zoom));
  const [viewCenter, setViewCenter] = useState<GeoPoint>(center);

  useEffect(() => {
    setViewCenter(center);
  }, [center.lat, center.lng]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 0 && r.height > 0) {
        setSize({ w: r.width, h: r.height });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const z = Math.max(10, Math.min(17, viewZoom));
  const cPx = latLngToWorldPx(viewCenter.lat, viewCenter.lng, z);
  const topLeftX = cPx.x - size.w / 2;
  const topLeftY = cPx.y - size.h / 2;
  const maxTile = Math.pow(2, z);

  const tiles: { key: string; url: string; left: number; top: number }[] = [];
  const startTX = Math.floor(topLeftX / 256);
  const endTX = Math.floor((topLeftX + size.w) / 256);
  const startTY = Math.floor(topLeftY / 256);
  const endTY = Math.floor((topLeftY + size.h) / 256);

  for (let tx = startTX; tx <= endTX; tx++) {
    for (let ty = startTY; ty <= endTY; ty++) {
      if (ty < 0 || ty >= maxTile) continue;
      const wtx = ((tx % maxTile) + maxTile) % maxTile;
      const url = darkMode
        ? `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/${z}/${ty}/${wtx}`
        : `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${ty}/${wtx}`;
      tiles.push({
        key: `${z}-${wtx}-${ty}`,
        url,
        left: tx * 256 - topLeftX,
        top: ty * 256 - topLeftY,
      });
    }
  }

  const project = (lat: number, lng: number) => {
    const p = latLngToWorldPx(lat, lng, z);
    return { x: p.x - topLeftX, y: p.y - topLeftY };
  };

  const toPath = (coords?: [number, number][]) => {
    if (!coords || coords.length < 2) return '';
    return coords
      .map((c, idx) => {
        const p = project(c[1], c[0]);
        return `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      })
      .join(' ');
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!pickMode || !onMapPick || !boxRef.current) return;
    const rect = boxRef.current.getBoundingClientRect();
    const pt = worldPxToLatLng(topLeftX + (e.clientX - rect.left), topLeftY + (e.clientY - rect.top), z);
    onMapPick({
      lat: Number(pt.lat.toFixed(5)),
      lng: Number(pt.lng.toFixed(5)),
      label: `${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)}`,
    });
  };

  const pin = (pt: GeoPoint, bg: string, label: string) => {
    const p = project(pt.lat, pt.lng);
    return (
      <div
        key={`${label}-${pt.lat}-${pt.lng}`}
        className="pointer-events-none absolute -translate-x-1/2 -translate-y-full flex flex-col items-center z-20"
        style={{ left: p.x, top: p.y }}
      >
        <div style={{ backgroundColor: bg }} className="px-2 py-0.5 mb-0.5 rounded text-[10px] font-bold text-white shadow whitespace-nowrap">
          {label}
        </div>
        <div style={{ backgroundColor: bg }} className="w-3.5 h-3.5 rounded-full border-2 border-white shadow" />
      </div>
    );
  };

  return (
    <div
      ref={boxRef}
      onClick={handleClick}
      className={`relative overflow-hidden rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-200 dark:bg-slate-900 select-none ${
        pickMode ? 'cursor-crosshair' : ''
      } ${className}`}
    >
      {tiles.map((t) => (
        <img
          key={t.key}
          src={t.url}
          alt=""
          draggable={false}
          referrerPolicy="no-referrer"
          className="absolute w-[256px] h-[256px] max-w-none pointer-events-none"
          style={{ left: t.left, top: t.top }}
        />
      ))}

      <svg className="absolute inset-0 h-full w-full pointer-events-none z-10">
        {sectors.map((s) => {
          const d = toPath(makeCirclePolygon(s.centerLng, s.centerLat, s.radiusKm));
          return (
            <path
              key={s.id}
              d={`${d} Z`}
              fill={s.color}
              fillOpacity={0.16}
              stroke={s.color}
              strokeWidth={2}
              strokeOpacity={0.85}
              strokeDasharray="5 4"
            />
          );
        })}
        {routeReturnToBase && routeReturnToBase.length > 1 && (
          <path d={toPath(routeReturnToBase)} fill="none" stroke="#64748B" strokeWidth={3} strokeDasharray="6 5" strokeOpacity={0.85} />
        )}
        {routePickupToDrop && routePickupToDrop.length > 1 && (
          <path d={toPath(routePickupToDrop)} fill="none" stroke={primaryColor} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
        )}
      </svg>

      {sectors.map((s) => {
        const p = project(s.centerLat, s.centerLng);
        return (
          <button
            key={`lbl-${s.id}`}
            type="button"
            onClick={(ev) => {
              ev.stopPropagation();
              onSectorClick?.(s);
            }}
            style={{ left: p.x, top: p.y, borderColor: s.color, color: s.color }}
            className="absolute -translate-x-1/2 -translate-y-1/2 z-20 rounded-md border bg-white/90 dark:bg-slate-900/90 px-1.5 py-0.5 text-[9px] font-bold shadow-sm whitespace-nowrap hover:scale-105 transition"
          >
            {s.name}
          </button>
        );
      })}

      {baseLocation && pin(baseLocation, '#0F172A', 'Base')}
      {pickupLocation && pin(pickupLocation, '#10B981', 'Recogida')}
      {dropoffLocation && pin(dropoffLocation, primaryColor, 'Entrega')}
      {couriers.map((c) => {
        const col =
          c.emergencyActive || c.status === 'VARADO' || c.status === 'EN_PROBLEMA'
            ? '#EF4444'
            : c.status === 'LIBRE'
            ? '#10B981'
            : '#F59E0B';
        return pin(c.location, col, c.name.split(' ')[0]);
      })}

      <div className="absolute top-2.5 right-2.5 z-30 flex flex-col gap-1">
        <button
          type="button"
          onClick={(ev) => {
            ev.stopPropagation();
            setViewZoom((v) => Math.min(17, v + 1));
          }}
          className="h-7 w-7 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 text-sm font-bold shadow"
        >
          +
        </button>
        <button
          type="button"
          onClick={(ev) => {
            ev.stopPropagation();
            setViewZoom((v) => Math.max(10, v - 1));
          }}
          className="h-7 w-7 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 text-sm font-bold shadow"
        >
          −
        </button>
      </div>
    </div>
  );
};

export const LiveMap: React.FC<LiveMapProps> = (props) => {
  const {
    center,
    zoom = 13,
    darkMode,
    city,
    primaryColor = '#FF4D2D',
    baseLocation,
    pickupLocation,
    dropoffLocation,
    routePickupToDrop,
    routeReturnToBase,
    couriers = [],
    sectors = [],
    showSectorLabels = true,
    pickMode = null,
    onMapPick,
    onSectorClick,
    className = 'h-72 w-full',
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const styleReadyRef = useRef(false);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const sectorMarkersRef = useRef<maplibregl.Marker[]>([]);
  const errorCountRef = useRef(0);
  const onPickRef = useRef(onMapPick);
  const pickModeRef = useRef(pickMode);
  const onSectorClickRef = useRef(onSectorClick);

  const [useOsmFallback, setUseOsmFallback] = useState(false);
  const [fallbackMode, setFallbackMode] = useState(false);
  const [styleTick, setStyleTick] = useState(0);

  useEffect(() => {
    onPickRef.current = onMapPick;
    pickModeRef.current = pickMode;
    onSectorClickRef.current = onSectorClick;
  }, [onMapPick, pickMode, onSectorClick]);

  // Compute live sector match for dropoff point so users see sectors actively working
  const matchedSector = useMemo(() => {
    if (!dropoffLocation || !city || sectors.length === 0) return null;
    return findSectorForPoint(dropoffLocation, sectors, city);
  }, [dropoffLocation, sectors, city]);

  // Initialize MapLibre GL map with automatic WebGL/tile fallback
  useEffect(() => {
    const el = containerRef.current;
    if (!el || fallbackMode) return;

    styleReadyRef.current = false;
    errorCountRef.current = 0;

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: el,
        style: buildRasterStyle(darkMode, useOsmFallback),
        center: [center.lng, center.lat],
        zoom,
        attributionControl: { compact: true },
      });
    } catch {
      setFallbackMode(true);
      return;
    }

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    map.on('load', () => {
      styleReadyRef.current = true;
      setStyleTick((t) => t + 1);
      map.resize();
    });

    map.on('styledata', () => {
      if (map.getStyle()) {
        styleReadyRef.current = true;
      }
    });

    map.on('error', (ev) => {
      const msg = String((ev as { error?: { message?: string } })?.error?.message || '');
      if (/webgl|gpu|worker|context/i.test(msg)) {
        setFallbackMode(true);
        return;
      }
      errorCountRef.current += 1;
      if (errorCountRef.current >= 4 && !useOsmFallback) {
        setUseOsmFallback(true);
      }
    });

    map.on('click', (e: maplibregl.MapMouseEvent) => {
      if (pickModeRef.current && onPickRef.current) {
        onPickRef.current({
          lat: Number(e.lngLat.lat.toFixed(5)),
          lng: Number(e.lngLat.lng.toFixed(5)),
          label: `${e.lngLat.lat.toFixed(4)}, ${e.lngLat.lng.toFixed(4)}`,
        });
      }
    });

    const ro = new ResizeObserver(() => {
      map.resize();
    });
    ro.observe(el);

    mapRef.current = map;
    return () => {
      ro.disconnect();
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      sectorMarkersRef.current.forEach((m) => m.remove());
      sectorMarkersRef.current = [];
      styleReadyRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, [darkMode, useOsmFallback, fallbackMode]);

  // Smoothly recenter when city/base center changes without routes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current || fallbackMode) return;
    if (!pickupLocation || !dropoffLocation) {
      map.easeTo({ center: [center.lng, center.lat], zoom, duration: 350 });
    }
  }, [center.lat, center.lng, zoom, fallbackMode]);

  // Sync sector polygons, sector labels, routes & markers reliably
  useEffect(() => {
    const map = mapRef.current;
    if (!map || fallbackMode) return;

    const applyLayers = () => {
      if (!map.getStyle()) return;

      const sectorFeatures = sectors.map((s) => ({
        type: 'Feature' as const,
        properties: { id: s.id, name: s.name, zoneType: s.zoneType, color: s.color },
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
          paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.16 },
        });
        map.addLayer({
          id: 'sectors-line',
          type: 'line',
          source: 'sectors-src',
          paint: { 'line-color': ['get', 'color'], 'line-width': 2, 'line-opacity': 0.85, 'line-dasharray': [3, 2] },
        });
      }

      const mainLine = {
        type: 'Feature' as const,
        properties: {},
        geometry: {
          type: 'LineString' as const,
          coordinates: routePickupToDrop && routePickupToDrop.length > 1 ? routePickupToDrop : [],
        },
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
          paint: { 'line-color': primaryColor, 'line-width': 4.5, 'line-opacity': 0.94 },
        });
      }

      const returnLine = {
        type: 'Feature' as const,
        properties: {},
        geometry: {
          type: 'LineString' as const,
          coordinates: routeReturnToBase && routeReturnToBase.length > 1 ? routeReturnToBase : [],
        },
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
          paint: { 'line-color': '#64748B', 'line-width': 3, 'line-dasharray': [2, 2], 'line-opacity': 0.82 },
        });
      }
    };

    if (styleReadyRef.current || map.getStyle()) {
      try {
        applyLayers();
      } catch {
        map.once('load', applyLayers);
      }
    } else {
      map.once('load', applyLayers);
    }

    // Sector interactive center labels (zero innerHTML)
    sectorMarkersRef.current.forEach((m) => m.remove());
    sectorMarkersRef.current = [];
    if (showSectorLabels) {
      sectors.forEach((s) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.style.borderColor = s.color;
        btn.style.color = s.color;
        btn.className =
          'rounded-md border bg-white/95 dark:bg-slate-900/95 px-1.5 py-0.5 text-[9px] font-bold shadow-sm whitespace-nowrap cursor-pointer hover:scale-105 transition';
        btn.textContent = `${s.name} · ${ZONE_LABELS[s.zoneType]}`;
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          onSectorClickRef.current?.(s);
        });
        const m = new maplibregl.Marker({ element: btn, anchor: 'center' })
          .setLngLat([s.centerLng, s.centerLat])
          .addTo(map);
        sectorMarkersRef.current.push(m);
      });
    }

    // Refresh DOM markers safely
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const addMarker = (pt: GeoPoint, bg: string, label: string, sub?: string) => {
      const el = createMarkerElement(bg, label);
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

    // Fit bounds cleanly when both pickup & dropoff exist, or fit city sectors when empty
    if (pickupLocation && dropoffLocation) {
      const bounds = new maplibregl.LngLatBounds();
      bounds.extend([pickupLocation.lng, pickupLocation.lat]);
      bounds.extend([dropoffLocation.lng, dropoffLocation.lat]);
      if (baseLocation) bounds.extend([baseLocation.lng, baseLocation.lat]);
      map.fitBounds(bounds, { padding: 52, maxZoom: 14.5, duration: 450 });
    } else if (sectors.length > 0 && styleReadyRef.current) {
      const bounds = new maplibregl.LngLatBounds();
      sectors.forEach((s) => bounds.extend([s.centerLng, s.centerLat]));
      if (baseLocation) bounds.extend([baseLocation.lng, baseLocation.lat]);
      map.fitBounds(bounds, { padding: 48, maxZoom: 13.5, duration: 450 });
    }
  }, [
    styleTick,
    fallbackMode,
    baseLocation,
    pickupLocation,
    dropoffLocation,
    routePickupToDrop,
    routeReturnToBase,
    couriers,
    sectors,
    showSectorLabels,
    primaryColor,
  ]);

  if (fallbackMode) {
    return (
      <div className="relative">
        <SlippyFallbackMap {...props} />
        {matchedSector && (
          <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-30 rounded-lg bg-slate-900/85 px-2.5 py-1 text-[10px] font-semibold text-white backdrop-blur">
            Sector: {matchedSector.name}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 ${className}`}>
      <div ref={containerRef} className={`h-full w-full min-h-[240px] ${pickMode ? 'cursor-crosshair' : ''}`} />
      {pickMode && (
        <div className="pointer-events-none absolute top-2.5 left-2.5 z-10 rounded-lg bg-slate-900/85 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-md">
          Toca el mapa: {pickMode === 'pickup' ? 'recogida' : pickMode === 'base' ? 'base' : pickMode === 'sector' ? 'centro del sector' : 'entrega'}
        </div>
      )}
      {matchedSector && (
        <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-10 rounded-lg bg-slate-900/85 px-2.5 py-1 text-[10px] font-semibold text-white backdrop-blur-md">
          Sector: {matchedSector.name}
        </div>
      )}
    </div>
  );
};
