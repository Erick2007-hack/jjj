import type { CitySector, GeoPoint, PriceBreakdown, PricingConfig, SectorApplied } from './types.ts';

const EARTH_RADIUS_KM = 6371;
const ROAD_FACTOR_FALLBACK = 1.32;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearingDegrees(a: GeoPoint, b: GeoPoint): number {
  const y = Math.sin(toRad(b.lng - a.lng)) * Math.cos(toRad(b.lat));
  const x =
    Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) -
    Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function angleDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

export function roundToUnit(amount: number, unit: 100 | 500): number {
  return Math.max(unit, Math.ceil(amount / unit) * unit);
}

export function formatCOP(amount: number, currency = 'COP'): string {
  const rounded = Math.round(amount);
  return `$${rounded.toLocaleString('es-CO')} ${currency}`;
}

export function formatCOPShort(amount: number): string {
  return `$${Math.round(amount).toLocaleString('es-CO')}`;
}

export interface RouteResult {
  distanceKm: number;
  geometry: [number, number][];
  usedOsrm: boolean;
}

function interpolateLine(a: GeoPoint, b: GeoPoint, steps = 8): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push([a.lng + (b.lng - a.lng) * t, a.lat + (b.lat - a.lat) * t]);
  }
  return pts;
}

export async function fetchStreetRoute(from: GeoPoint, to: GeoPoint): Promise<RouteResult> {
  const straight = haversineKm(from, to);
  if (straight < 0.03) {
    return { distanceKm: 0.1, geometry: [[from.lng, from.lat], [to.lng, to.lat]], usedOsrm: false };
  }
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error('OSRM HTTP error');
    const data = await res.json();
    const route = data?.routes?.[0];
    if (!route || typeof route.distance !== 'number') throw new Error('OSRM invalid route');
    const distanceKm = Math.max(0.1, Number((route.distance / 1000).toFixed(2)));
    const geometry: [number, number][] = route.geometry?.coordinates || interpolateLine(from, to);
    return { distanceKm, geometry, usedOsrm: true };
  } catch {
    const fallbackKm = Math.max(0.2, Number((straight * ROAD_FACTOR_FALLBACK).toFixed(2)));
    return {
      distanceKm: fallbackKm,
      geometry: interpolateLine(from, to),
      usedOsrm: false,
    };
  }
}

export function findSectorForPoint(
  point: GeoPoint,
  sectors: CitySector[],
  city: string
): { zoneType: SectorApplied; name: string } {
  const citySectors = sectors.filter((s) => s.city.toLowerCase() === city.toLowerCase());
  let best: { sector: CitySector; dist: number } | null = null;
  for (const s of citySectors) {
    const d = haversineKm(point, { lat: s.centerLat, lng: s.centerLng });
    if (d <= s.radiusKm && (!best || d < best.dist)) {
      best = { sector: s, dist: d };
    }
  }
  if (best) {
    return { zoneType: best.sector.zoneType, name: best.sector.name };
  }
  // Never fail outside sectors!
  return { zoneType: 'outside', name: 'Fuera de sector (ruta real)' };
}

export interface ReferenceQuote {
  pickupToDropKm: number;
  bearingDeg: number;
  finalDeliveryFee: number;
}

export interface CalculatePriceInput {
  baseLocation: GeoPoint;
  pickupLocation: GeoPoint;
  dropoffLocation: GeoPoint;
  city: string;
  sectors: CitySector[];
  pricing: PricingConfig;
  orderSubtotal?: number;
  referenceQuotes?: ReferenceQuote[];
  useOsrm?: boolean;
}

export async function calculateDeliveryPrice(
  input: CalculatePriceInput
): Promise<PriceBreakdown> {
  const {
    baseLocation,
    pickupLocation,
    dropoffLocation,
    city,
    sectors,
    pricing,
    orderSubtotal = 0,
    referenceQuotes = [],
    useOsrm = true,
  } = input;

  const [tripRoute, returnRoute, pickupToBaseRoute] = useOsrm
    ? await Promise.all([
        fetchStreetRoute(pickupLocation, dropoffLocation),
        fetchStreetRoute(dropoffLocation, baseLocation),
        fetchStreetRoute(baseLocation, pickupLocation),
      ])
    : [
        {
          distanceKm: Math.max(0.2, Number((haversineKm(pickupLocation, dropoffLocation) * ROAD_FACTOR_FALLBACK).toFixed(2))),
          geometry: interpolateLine(pickupLocation, dropoffLocation),
          usedOsrm: false,
        },
        {
          distanceKm: Math.max(0.2, Number((haversineKm(dropoffLocation, baseLocation) * ROAD_FACTOR_FALLBACK).toFixed(2))),
          geometry: interpolateLine(dropoffLocation, baseLocation),
          usedOsrm: false,
        },
        {
          distanceKm: Math.max(0.2, Number((haversineKm(baseLocation, pickupLocation) * ROAD_FACTOR_FALLBACK).toFixed(2))),
          geometry: interpolateLine(baseLocation, pickupLocation),
          usedOsrm: false,
        },
      ];

  const pickupToDropKm = tripRoute.distanceKm;
  const returnToBaseKm = returnRoute.distanceKm;
  const pickupToBaseKm = pickupToBaseRoute.distanceKm;

  // Determine sector based on dropoff (never fails if outside sector)
  const sectorMatch = findSectorForPoint(dropoffLocation, sectors, city);
  let sectorMinPrice = 0;
  if (sectorMatch.zoneType === 'same') sectorMinPrice = pricing.sameSectorPrice;
  else if (sectorMatch.zoneType === 'near') sectorMinPrice = pricing.nearSectorPrice;
  else if (sectorMatch.zoneType === 'far') sectorMinPrice = pricing.farSectorPrice;
  else sectorMinPrice = 0;

  // Mandatory route formula: real km * COP/km + % empty return to base
  const baseTripPrice = Math.round(pickupToDropKm * pricing.pricePerKm);
  const returnEmptyCost = pricing.enableReturnCharge
    ? Math.round(returnToBaseKm * pricing.pricePerKm * (pricing.returnPercentage / 100))
    : 0;
  const calculatedRoutePrice = baseTripPrice + returnEmptyCost;

  // CRITICAL: Final base is ALWAYS the GREATER of sector min vs route + return
  const winnerBasis = calculatedRoutePrice >= sectorMinPrice ? 'route_plus_return' : 'sector_min';
  const rawBeforeSurcharges = Math.max(sectorMinPrice, calculatedRoutePrice);

  let runningTotal = rawBeforeSurcharges;
  const surcharges: { label: string; percent: number; amount: number }[] = [];

  // Far-to-farther surcharge: pickup already far from base AND dropoff is even farther
  const farToFarApplied =
    pricing.enableFarToFar &&
    pickupToBaseKm >= pricing.farThresholdKm &&
    returnToBaseKm > pickupToBaseKm + 0.15;
  let farToFarAmount = 0;
  if (farToFarApplied) {
    farToFarAmount = Math.round(rawBeforeSurcharges * (pricing.farToFarPercent / 100));
    runningTotal += farToFarAmount;
    surcharges.push({
      label: 'Recargo lejano a más lejano',
      percent: pricing.farToFarPercent,
      amount: farToFarAmount,
    });
  }

  if (pricing.enableRainSurcharge && pricing.rainPercent > 0) {
    const amount = Math.round(rawBeforeSurcharges * (pricing.rainPercent / 100));
    runningTotal += amount;
    surcharges.push({ label: 'Recargo por lluvia', percent: pricing.rainPercent, amount });
  }
  if (pricing.enableNightSurcharge && pricing.nightPercent > 0) {
    const amount = Math.round(rawBeforeSurcharges * (pricing.nightPercent / 100));
    runningTotal += amount;
    surcharges.push({ label: 'Recargo nocturno', percent: pricing.nightPercent, amount });
  }
  if (pricing.enablePeakSurcharge && pricing.peakPercent > 0) {
    const amount = Math.round(rawBeforeSurcharges * (pricing.peakPercent / 100));
    runningTotal += amount;
    surcharges.push({ label: 'Recargo hora pico', percent: pricing.peakPercent, amount });
  }

  // Anti-error monotonicity check: a longer trip in the same directional corridor can NEVER cost less than a shorter trip
  const bearingDeg = Math.round(bearingDegrees(pickupLocation, dropoffLocation));
  let antiErrorCorrected = false;
  let antiErrorNote: string | null = null;
  let adjustedTotal = runningTotal;

  for (const ref of referenceQuotes) {
    if (angleDiff(ref.bearingDeg, bearingDeg) <= 40 && pickupToDropKm > ref.pickupToDropKm + 0.25) {
      if (adjustedTotal <= ref.finalDeliveryFee) {
        const corrected = ref.finalDeliveryFee + pricing.roundingUnit;
        antiErrorNote = `Ajustado automáticamente: ${pickupToDropKm} km no puede costar menos que un trayecto más corto (${ref.pickupToDropKm} km, ${formatCOPShort(ref.finalDeliveryFee)}) en la misma dirección.`;
        adjustedTotal = corrected;
        antiErrorCorrected = true;
      }
    }
  }

  const finalDeliveryFee = roundToUnit(adjustedTotal, pricing.roundingUnit);
  const courierShare = Math.round((finalDeliveryFee * pricing.courierPercent) / 100);
  const companyShare = finalDeliveryFee - courierShare;
  const restaurantCommission = Math.round((orderSubtotal * pricing.restaurantCommissionPercent) / 100);

  return {
    pickupToDropKm,
    returnToBaseKm,
    pickupToBaseKm,
    usedOsrm: tripRoute.usedOsrm || returnRoute.usedOsrm,
    sectorApplied: sectorMatch.zoneType,
    sectorName: sectorMatch.name,
    sectorMinPrice,
    baseTripPrice,
    returnEmptyCost,
    calculatedRoutePrice,
    winnerBasis,
    rawBeforeSurcharges,
    farToFarApplied,
    farToFarAmount,
    surcharges,
    antiErrorCorrected,
    antiErrorNote,
    unroundedTotal: adjustedTotal,
    finalDeliveryFee,
    roundingUnit: pricing.roundingUnit,
    companyShare,
    courierShare,
    restaurantCommission,
    routePickupToDrop: tripRoute.geometry,
    routeReturnToBase: returnRoute.geometry,
    bearingDeg,
  };
}
