import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  Ban,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  KeyRound,
  Phone,
  Plus,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Scale,
  X,
} from 'lucide-react';
import type {
  AuditLog,
  BlockedEntity,
  CitySector,
  Company,
  Courier,
  DeliveryOrder,
  PriceBreakdown,
  PricingConfig,
  Restaurant,
} from '../lib/types';
import { formatCOPShort } from '../lib/pricing';
import { LiveMap } from './LiveMap';
import { QRShareCard } from './QRShareCard';
import { PriceBreakdownCard } from './PriceBreakdownCard';

interface GerenteViewProps {
  company: Company;
  sectors: CitySector[];
  restaurants: Restaurant[];
  couriers: Courier[];
  orders: DeliveryOrder[];
  auditLogs: AuditLog[];
  blockedEntities: BlockedEntity[];
  darkMode: boolean;
  onUpdateCompany: (companyId: string, body: Record<string, unknown>) => Promise<void>;
  onCreateRestaurant: (body: Record<string, unknown>) => Promise<void>;
  onCreateCourier: (body: Record<string, unknown>) => Promise<void>;
  onCourierPatch: (courierId: string, body: Record<string, unknown>) => Promise<void>;
  onBlockEntity: (body: Record<string, unknown>) => Promise<void>;
  onSetStaffPassword: (body: {
    email: string;
    password: string;
    name: string;
    role: 'domiciliario' | 'restaurante';
    companyId: string;
    entityId?: string;
  }) => Promise<void>;
}

export const GerenteView: React.FC<GerenteViewProps> = ({
  company,
  sectors,
  restaurants,
  couriers,
  orders,
  auditLogs,
  blockedEntities,
  darkMode,
  onUpdateCompany,
  onCreateRestaurant,
  onCreateCourier,
  onCourierPatch,
  onBlockEntity,
  onSetStaffPassword,
}) => {
  const [tab, setTab] = useState<'resumen' | 'tarifas' | 'flota' | 'corte' | 'registro'>('resumen');
  const [pricing, setPricing] = useState<PricingConfig>(company.pricing);
  const [baseAddress, setBaseAddress] = useState(company.baseAddress);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    setPricing(company.pricing);
    setBaseAddress(company.baseAddress);
  }, [company.id, company.pricing, company.baseAddress]);

  // Price proof comparison (Pasollano vs La Vanguardia)
  const [compareResult, setCompareResult] = useState<{
    near: PriceBreakdown | null;
    far: PriceBreakdown | null;
  }>({ near: null, far: null });
  const [comparing, setComparing] = useState(false);

  // Add forms
  const [newRestName, setNewRestName] = useState('');
  const [newRestCat, setNewRestCat] = useState('Hamburguesas');
  const [newRestEmail, setNewRestEmail] = useState('');
  const [newRestPassword, setNewRestPassword] = useState('');
  const [newCourierName, setNewCourierName] = useState('');
  const [newCourierPlate, setNewCourierPlate] = useState('');
  const [newCourierVehicle, setNewCourierVehicle] = useState<'Moto' | 'Bicicleta' | 'Auto'>('Moto');
  const [newCourierEmail, setNewCourierEmail] = useState('');
  const [newCourierPassword, setNewCourierPassword] = useState('');
  const [blockName, setBlockName] = useState('');
  const [blockReason, setBlockReason] = useState('');
  const [pwdCourier, setPwdCourier] = useState<Courier | null>(null);
  const [pwdRest, setPwdRest] = useState<Restaurant | null>(null);
  const [pwdEmail, setPwdEmail] = useState('');
  const [pwdValue, setPwdValue] = useState('');
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const membershipInfo = useMemo(() => {
    const m = company.membership;
    if (!m) return { active: false, daysLeft: 0, warning: true, expired: true, label: 'Sin membresía activa' };
    const msLeft = new Date(m.expiresAt).getTime() - Date.now();
    const daysLeft = Math.max(0, Math.ceil(msLeft / 86400000));
    const expired = !m.active || msLeft <= 0;
    const warning = !expired && daysLeft <= 2;
    const label = expired
      ? 'Membresía vencida — empresa pausada para nuevos pedidos'
      : daysLeft === 0
      ? 'Tu membresía semanal vence HOY'
      : daysLeft === 1
      ? 'Aviso: tu membresía semanal vence mañana (1 día restante)'
      : warning
      ? `Aviso: tu membresía semanal vence en ${daysLeft} días`
      : `Membresía activa · ${daysLeft} días restantes`;
    return { active: !expired, daysLeft, warning, expired, label };
  }, [company.membership]);

  const citySectors = useMemo(
    () => sectors.filter((s) => s.city.toLowerCase() === company.city.toLowerCase()),
    [sectors, company.city]
  );

  const freeCouriers = couriers.filter((c) => c.status === 'LIBRE' && !c.isBlocked);
  const activeOrders = orders.filter((o) => !['delivered', 'cancelled'].includes(o.status));
  const deliveredOrders = orders.filter((o) => o.status === 'delivered');

  const kpis = useMemo(() => {
    const sales = orders.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.totalAmount, 0);
    const companyEarned = deliveredOrders.reduce(
      (s, o) => s + o.breakdown.companyShare + o.breakdown.restaurantCommission,
      0
    );
    const cashToDeliver = couriers.reduce((s, c) => s + c.cashToDeliver, 0);
    const nequi = deliveredOrders.filter((o) => o.paymentMethod === 'nequi').reduce((s, o) => s + o.totalAmount, 0);
    const transfer = deliveredOrders
      .filter((o) => o.paymentMethod === 'transferencia')
      .reduce((s, o) => s + o.totalAmount, 0);
    return { sales, companyEarned, cashToDeliver, nequi, transfer };
  }, [orders, deliveredOrders, couriers]);

  const chartData = useMemo(() => {
    const map = new Map<string, { name: string; pedidos: number; ingresos: number }>();
    orders.forEach((o) => {
      const key = o.paymentMethod;
      const prev = map.get(key) || { name: key, pedidos: 0, ingresos: 0 };
      prev.pedidos += 1;
      prev.ingresos += Math.round(o.totalAmount / 1000);
      map.set(key, prev);
    });
    if (map.size === 0) {
      return [
        { name: 'nequi', pedidos: 4, ingresos: 145 },
        { name: 'efectivo', pedidos: 3, ingresos: 98 },
        { name: 'transferencia', pedidos: 2, ingresos: 76 },
      ];
    }
    return Array.from(map.values());
  }, [orders]);

  const handleSavePricing = async () => {
    setSaving(true);
    try {
      await onUpdateCompany(company.id, {
        pricing,
        baseAddress,
        actorRole: 'gerente',
        actorName: company.managerName,
      });
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  const runPricingComparison = async () => {
    setComparing(true);
    try {
      // Save current pricing first so server calculates with exact edited rules
      await onUpdateCompany(company.id, { pricing, baseAddress });
      const [nearRes, farRes] = await Promise.all([
        fetch('/api/pricing/quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            companyId: company.id,
            pickupLocation: company.baseLocation,
            dropoffLocation: { lat: 4.1325, lng: -73.6148, label: 'Pasollano' },
          }),
        }),
        fetch('/api/pricing/quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            companyId: company.id,
            pickupLocation: company.baseLocation,
            dropoffLocation: { lat: 4.1726, lng: -73.6184, label: 'La Vanguardia' },
          }),
        }),
      ]);
      const nearJson = await nearRes.json();
      const farJson = await farRes.json();
      setCompareResult({ near: nearJson.breakdown, far: farJson.breakdown });
    } finally {
      setComparing(false);
    }
  };

  const toggle = (key: keyof PricingConfig) =>
    setPricing((prev) => ({ ...prev, [key]: !prev[key] }));

  const exportDailyCutCsv = () => {
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const header = ['Domiciliario', 'Vehiculo', 'Placa', 'Estado', 'Pedidos hoy', 'Ganado COP', 'Efectivo a entregar COP'];
    const rows = couriers.map((c) =>
      [c.name, c.vehicle, c.plate, c.status, c.completedToday, c.earnedToday, c.cashToDeliver].map(esc).join(',')
    );
    const csv = '\uFEFF' + [header.map(esc).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `corte-${company.slug}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyDailyCutSummary = async () => {
    const lines = [
      `CORTE DIARIO — ${company.name} (${new Date().toLocaleDateString('es-CO')})`,
      `Pedidos entregados: ${deliveredOrders.length}`,
      `Ventas totales: ${formatCOPShort(kpis.sales)}`,
      `Ganancia empresa: ${formatCOPShort(kpis.companyEarned)}`,
      `Efectivo a entregar: ${formatCOPShort(kpis.cashToDeliver)}`,
      `Nequi: ${formatCOPShort(kpis.nequi)} | Transferencias: ${formatCOPShort(kpis.transfer)}`,
      '',
      'POR DOMICILIARIO:',
      ...couriers.map(
        (c) =>
          `• ${c.name}: ${c.completedToday} ped. | Ganado ${formatCOPShort(c.earnedToday)} | Entrega ${formatCOPShort(c.cashToDeliver)}`
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setFeedbackMsg('Resumen del corte copiado (listo para pegar en WhatsApp).');
      setTimeout(() => setFeedbackMsg(null), 3500);
    } catch {
      setFeedbackMsg('No se pudo copiar automáticamente al portapapeles.');
    }
  };

  return (
    <div className="space-y-6 pb-24">
      {/* Weekly Company Membership Banner */}
      <div
        className={`rounded-3xl border p-5 flex flex-wrap items-center justify-between gap-4 ${
          membershipInfo.expired
            ? 'border-red-300 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200'
            : membershipInfo.warning
            ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
            : 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'
        }`}
      >
        <div>
          <div className="text-xs font-semibold opacity-80">
            Membresía semanal por empresa completa · {company.membership?.planName || 'Sin plan'}
          </div>
          <div className="mt-0.5 text-base font-extrabold">{membershipInfo.label}</div>
          {company.membership && (
            <div className="mt-1 text-xs font-mono-num opacity-85">
              Inicio: {new Date(company.membership.startedAt).toLocaleDateString('es-CO')} · Vence:{' '}
              {new Date(company.membership.expiresAt).toLocaleDateString('es-CO')}
            </div>
          )}
        </div>
        <div className="text-right">
          <div className="font-mono-num text-2xl font-extrabold">
            {membershipInfo.expired ? '0' : membershipInfo.daysLeft} días
          </div>
          <div className="text-[11px] opacity-75">
            {membershipInfo.expired
              ? 'Historial y cortes activos; pedidos pausados'
              : 'Incluye gerente, domis y restaurantes'}
          </div>
        </div>
      </div>

      <QRShareCard company={company} />

      {feedbackMsg && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          {feedbackMsg}
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {(
          [
            ['resumen', 'Dashboard y mapa'],
            ['tarifas', 'Tarifas y reglas'],
            ['flota', 'Domis y aliados'],
            ['corte', 'Corte diario'],
            ['registro', 'Registro completo'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition ${
              tab === id
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* RESUMEN */}
      {tab === 'resumen' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">Pedidos activos</div>
              <div className="mt-1 font-mono-num text-2xl font-extrabold">{activeOrders.length}</div>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">Domis libres</div>
              <div className="mt-1 font-mono-num text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
                {freeCouriers.length} / {couriers.length}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">Ventas del día</div>
              <div className="mt-1 font-mono-num text-2xl font-extrabold">{formatCOPShort(kpis.sales)}</div>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">Ganancia empresa</div>
              <div className="mt-1 font-mono-num text-2xl font-extrabold text-[#FF4D2D]">
                {formatCOPShort(kpis.companyEarned)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 space-y-2">
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                Mapa en vivo · {company.city} (sectores heredados: {citySectors.length})
              </div>
              <LiveMap
                center={company.baseLocation}
                zoom={12.5}
                city={company.city}
                darkMode={darkMode}
                primaryColor={company.primaryColor}
                baseLocation={company.baseLocation}
                couriers={couriers}
                sectors={citySectors}
                className="h-80 w-full"
              />
            </div>

            <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
                Ventas por método (miles {company.currency})
              </h3>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="ingresos" fill={company.primaryColor} radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TARIFAS Y REGLAS */}
      {tab === 'tarifas' && (
        <div className="space-y-6">
          <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-5 w-5 text-[#FF4D2D]" />
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                  Configuración simple de precios y porcentajes
                </h2>
              </div>
              <div className="flex items-center gap-2">
                {savedToast && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600">
                    <CheckCircle2 className="h-4 w-4" />
                    Guardado
                  </span>
                )}
                <button
                  onClick={handleSavePricing}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF4D2D] px-4 py-2 text-xs font-bold text-white hover:bg-[#e54022]"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{saving ? 'Guardando...' : 'Guardar tarifas'}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-8">
                <label className="block text-xs font-semibold text-slate-500 mb-1">Ubicación oficina / base</label>
                <input
                  value={baseAddress}
                  onChange={(e) => setBaseAddress(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div className="md:col-span-4 flex items-center gap-2">
                {company.logoUrl ? (
                  <img src={company.logoUrl} alt={company.name} className="h-9 w-9 rounded-xl object-cover border border-slate-200 dark:border-slate-700" />
                ) : (
                  <span
                    className="h-9 w-9 rounded-xl flex items-center justify-center text-xs font-extrabold text-white shrink-0"
                    style={{ backgroundColor: company.primaryColor }}
                  >
                    {company.logoText}
                  </span>
                )}
                <label className="flex-1 text-center cursor-pointer rounded-xl border border-dashed border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold hover:border-[#FF4D2D]">
                  <span>{company.logoUrl ? 'Cambiar logo' : 'Subir logo empresa'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        const img = new Image();
                        img.onload = async () => {
                          const scale = Math.min(1, 256 / Math.max(img.width, img.height));
                          const canvas = document.createElement('canvas');
                          canvas.width = Math.max(1, Math.round(img.width * scale));
                          canvas.height = Math.max(1, Math.round(img.height * scale));
                          const ctx = canvas.getContext('2d');
                          if (!ctx) return;
                          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                          await onUpdateCompany(company.id, { logoUrl: canvas.toDataURL('image/png') });
                          setFeedbackMsg('Logo de empresa actualizado.');
                          setTimeout(() => setFeedbackMsg(null), 3000);
                        };
                        img.src = String(reader.result);
                      };
                      reader.readAsDataURL(file);
                    }}
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Valor por km ({company.currency})</label>
                <input
                  type="number"
                  value={pricing.pricePerKm}
                  onChange={(e) => setPricing({ ...pricing, pricePerKm: Number(e.target.value) })}
                  className="w-full font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Mín. mismo sector</label>
                <input
                  type="number"
                  value={pricing.sameSectorPrice}
                  onChange={(e) => setPricing({ ...pricing, sameSectorPrice: Number(e.target.value) })}
                  className="w-full font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Mín. sector cercano</label>
                <input
                  type="number"
                  value={pricing.nearSectorPrice}
                  onChange={(e) => setPricing({ ...pricing, nearSectorPrice: Number(e.target.value) })}
                  className="w-full font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Mín. sector lejano</label>
                <input
                  type="number"
                  value={pricing.farSectorPrice}
                  onChange={(e) => setPricing({ ...pricing, farSectorPrice: Number(e.target.value) })}
                  className="w-full font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                <label className="flex items-center justify-between text-xs font-bold cursor-pointer">
                  <span>Cobro regreso vacío a oficina</span>
                  <input
                    type="checkbox"
                    checked={pricing.enableReturnCharge}
                    onChange={() => toggle('enableReturnCharge')}
                    className="h-4 w-4 accent-[#FF4D2D]"
                  />
                </label>
                <input
                  type="number"
                  value={pricing.returnPercentage}
                  onChange={(e) => setPricing({ ...pricing, returnPercentage: Number(e.target.value) })}
                  className="w-full font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-sm"
                />
                <div className="text-[11px] text-slate-500">% sobre los km de vuelta vacía a la base</div>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                <label className="flex items-center justify-between text-xs font-bold cursor-pointer">
                  <span>Recargo lejano a más lejano</span>
                  <input
                    type="checkbox"
                    checked={pricing.enableFarToFar}
                    onChange={() => toggle('enableFarToFar')}
                    className="h-4 w-4 accent-[#FF4D2D]"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    value={pricing.farToFarPercent}
                    onChange={(e) => setPricing({ ...pricing, farToFarPercent: Number(e.target.value) })}
                    className="font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-sm"
                    title="% recargo"
                  />
                  <input
                    type="number"
                    step="0.5"
                    value={pricing.farThresholdKm}
                    onChange={(e) => setPricing({ ...pricing, farThresholdKm: Number(e.target.value) })}
                    className="font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-sm"
                    title="Umbral km desde oficina"
                  />
                </div>
                <div className="text-[11px] text-slate-500">% extra · umbral desde oficina (km)</div>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                <div className="text-xs font-bold">Redondeo y quién paga</div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={pricing.roundingUnit}
                    onChange={(e) => setPricing({ ...pricing, roundingUnit: Number(e.target.value) as 100 | 500 })}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1.5 text-xs font-semibold"
                  >
                    <option value={100}>A $100</option>
                    <option value={500}>A $500</option>
                  </select>
                  <select
                    value={pricing.deliveryPayer}
                    onChange={(e) => setPricing({ ...pricing, deliveryPayer: e.target.value as PricingConfig['deliveryPayer'] })}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1.5 text-xs font-semibold"
                  >
                    <option value="cliente">Paga cliente</option>
                    <option value="restaurante">Paga restaurante</option>
                    <option value="compartido">Compartido 50/50</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {(
                [
                  ['enableRainSurcharge', 'rainPercent', 'Recargo lluvia (%)'],
                  ['enableNightSurcharge', 'nightPercent', 'Recargo noche (%)'],
                  ['enablePeakSurcharge', 'peakPercent', 'Recargo hora pico (%)'],
                ] as const
              ).map(([toggleKey, pctKey, label]) => (
                <div key={toggleKey} className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 px-4 py-3">
                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(pricing[toggleKey])}
                      onChange={() => toggle(toggleKey)}
                      className="h-4 w-4 accent-[#FF4D2D]"
                    />
                    <span>{label}</span>
                  </label>
                  <input
                    type="number"
                    value={Number(pricing[pctKey])}
                    onChange={(e) => setPricing({ ...pricing, [pctKey]: Number(e.target.value) })}
                    className="w-16 font-mono-num rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1 text-xs text-right"
                  />
                </div>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800 text-sm">
              <div>
                <label className="block text-xs text-slate-500 mb-1">% Empresa</label>
                <input
                  type="number"
                  value={pricing.companyPercent}
                  onChange={(e) => {
                    const v = Math.max(0, Math.min(100, Number(e.target.value)));
                    setPricing({ ...pricing, companyPercent: v, courierPercent: 100 - v });
                  }}
                  className="w-full font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">% Domiciliario</label>
                <input
                  type="number"
                  value={pricing.courierPercent}
                  onChange={(e) => {
                    const v = Math.max(0, Math.min(100, Number(e.target.value)));
                    setPricing({ ...pricing, courierPercent: v, companyPercent: 100 - v });
                  }}
                  className="w-full font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">% Com. Restaurante</label>
                <input
                  type="number"
                  value={pricing.restaurantCommissionPercent}
                  onChange={(e) => setPricing({ ...pricing, restaurantCommissionPercent: Number(e.target.value) })}
                  className="w-full font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
                />
              </div>
            </div>
          </div>

          {/* Proof Simulator: Villa Bolívar → Pasollano vs La Vanguardia */}
          <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 font-bold text-base text-slate-900 dark:text-white">
                  <Scale className="h-5 w-5 text-[#FF4D2D]" />
                  <span>Prueba real: Pasollano vs La Vanguardia</span>
                </div>
                <p className="text-xs text-slate-500">
                  Verifica que desde la base en {company.baseAddress}, Pasollano siempre salga más barato que La Vanguardia por el regreso vacío.
                </p>
              </div>
              <button
                onClick={runPricingComparison}
                disabled={comparing}
                className="rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-4 py-2 text-xs font-bold"
              >
                {comparing ? 'Calculando OSRM...' : 'Ejecutar comparativa'}
              </button>
            </div>

            {(compareResult.near || compareResult.far) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {compareResult.near && (
                  <div>
                    <div className="text-xs font-bold text-emerald-600 mb-2">Destino cercano: Pasollano</div>
                    <PriceBreakdownCard breakdown={compareResult.near} currency={company.currency} />
                  </div>
                )}
                {compareResult.far && (
                  <div>
                    <div className="text-xs font-bold text-amber-600 mb-2">Destino lejano: La Vanguardia</div>
                    <PriceBreakdownCard breakdown={compareResult.far} currency={company.currency} />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* FLOTA Y ALIADOS */}
      {tab === 'flota' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h3 className="text-sm font-bold">Registrar domiciliario</h3>
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={newCourierName}
                  onChange={(e) => setNewCourierName(e.target.value)}
                  placeholder="Nombre completo"
                  className="col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
                />
                <input
                  value={newCourierPlate}
                  onChange={(e) => setNewCourierPlate(e.target.value)}
                  placeholder="Placa (ej. ABC-12D)"
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
                />
                <select
                  value={newCourierVehicle}
                  onChange={(e) => setNewCourierVehicle(e.target.value as 'Moto' | 'Bicicleta' | 'Auto')}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="Moto">Moto</option>
                  <option value="Bicicleta">Bicicleta</option>
                  <option value="Auto">Auto</option>
                </select>
                <input
                  type="email"
                  value={newCourierEmail}
                  onChange={(e) => setNewCourierEmail(e.target.value)}
                  placeholder="Correo login único"
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
                />
                <input
                  type="password"
                  value={newCourierPassword}
                  onChange={(e) => setNewCourierPassword(e.target.value)}
                  placeholder="Clave (mín 6)"
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <button
                onClick={async () => {
                  if (!newCourierName.trim()) return;
                  await onCreateCourier({
                    companyId: company.id,
                    name: newCourierName,
                    plate: newCourierPlate || 'NUE-01',
                    vehicle: newCourierVehicle,
                    loginEmail: newCourierEmail || undefined,
                    loginPassword: newCourierPassword || undefined,
                  });
                  setNewCourierName('');
                  setNewCourierPlate('');
                  setNewCourierEmail('');
                  setNewCourierPassword('');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-4 py-2 text-xs font-bold"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Agregar domi</span>
              </button>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h3 className="text-sm font-bold">Registrar restaurante o tienda</h3>
              <input
                value={newRestName}
                onChange={(e) => setNewRestName(e.target.value)}
                placeholder="Nombre del aliado"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <input
                value={newRestCat}
                onChange={(e) => setNewRestCat(e.target.value)}
                placeholder="Categoría"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="email"
                  value={newRestEmail}
                  onChange={(e) => setNewRestEmail(e.target.value)}
                  placeholder="Correo login único"
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
                />
                <input
                  type="password"
                  value={newRestPassword}
                  onChange={(e) => setNewRestPassword(e.target.value)}
                  placeholder="Clave (mín 6)"
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <button
                onClick={async () => {
                  if (!newRestName.trim()) return;
                  await onCreateRestaurant({
                    companyId: company.id,
                    name: newRestName,
                    category: newRestCat,
                    loginEmail: newRestEmail || undefined,
                    loginPassword: newRestPassword || undefined,
                  });
                  setNewRestName('');
                  setNewRestEmail('');
                  setNewRestPassword('');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF4D2D] text-white px-4 py-2 text-xs font-bold"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Agregar aliado</span>
              </button>
            </div>
          </div>

          {/* Courier directory with phone release gate & block */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500">
                <tr>
                  <th className="p-4">Domiciliario</th>
                  <th className="p-4">Estado</th>
                  <th className="p-4">Contacto (solo autorizado)</th>
                  <th className="p-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {couriers.map((c) => (
                  <tr key={c.id}>
                    <td className="p-4">
                      <div className="font-semibold text-slate-900 dark:text-white">{c.name}</div>
                      <div className="text-xs text-slate-500">
                        {c.vehicle} · {c.plate}
                      </div>
                    </td>
                    <td className="p-4 text-xs font-semibold">
                      {c.emergencyActive ? 'SOS ACTIVO' : c.isBlocked ? 'BLOQUEADO' : c.status}
                    </td>
                    <td className="p-4 text-xs">
                      {c.phoneReleasedByManager && c.phonePrivate !== 'OCULTO' ? (
                        <span className="font-mono-num font-bold text-emerald-600">{c.phonePrivate}</span>
                      ) : c.phoneAuthorizedByCourier ? (
                        <button
                          onClick={() => onCourierPatch(c.id, { phoneReleasedByManager: true })}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-white font-semibold"
                        >
                          <Phone className="h-3 w-3" />
                          <span>Liberar número</span>
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-400">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Sin autorización del domi
                        </span>
                      )}
                    </td>
                    <td className="p-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setPwdCourier(c);
                            setPwdEmail(c.loginEmail || '');
                            setPwdValue('');
                            setPwdError(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold hover:border-[#FF4D2D]"
                        >
                          <KeyRound className="h-3 w-3 text-[#FF4D2D]" />
                          <span>Clave</span>
                        </button>
                        <button
                          onClick={() => onCourierPatch(c.id, { isBlocked: !c.isBlocked })}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold"
                        >
                          {c.isBlocked ? 'Reactivar' : 'Bloquear'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Restaurant directory with login password assignment */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white">
              Restaurantes aliados ({restaurants.length})
            </div>
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 dark:border-slate-800 text-xs text-slate-500">
                <tr>
                  <th className="p-4">Restaurante</th>
                  <th className="p-4">Estado</th>
                  <th className="p-4">Correo login</th>
                  <th className="p-4 text-right">Acceso</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {restaurants.map((r) => (
                  <tr key={r.id}>
                    <td className="p-4">
                      <div className="font-semibold text-slate-900 dark:text-white">{r.name}</div>
                      <div className="text-xs text-slate-500">{r.category} · {r.menu.length} platos</div>
                    </td>
                    <td className="p-4 text-xs font-semibold">
                      <span className={r.isOpen ? 'text-emerald-600' : 'text-slate-400'}>
                        {r.isOpen ? 'Abierto' : 'Cerrado'}
                      </span>
                    </td>
                    <td className="p-4 text-xs text-slate-500">{r.loginEmail || 'Sin correo'}</td>
                    <td className="p-4 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setPwdRest(r);
                          setPwdCourier(null);
                          setPwdEmail(r.loginEmail || '');
                          setPwdValue('');
                          setPwdError(null);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold hover:border-[#FF4D2D]"
                      >
                        <KeyRound className="h-3 w-3 text-[#FF4D2D]" />
                        <span>Clave</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Block client form */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Ban className="h-4 w-4 text-red-500" />
              <span>Bloquear cliente problemático ({blockedEntities.length})</span>
            </h3>
            <div className="flex flex-wrap gap-2">
              <input
                value={blockName}
                onChange={(e) => setBlockName(e.target.value)}
                placeholder="Nombre del cliente"
                className="flex-1 min-w-[160px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <input
                value={blockReason}
                onChange={(e) => setBlockReason(e.target.value)}
                placeholder="Motivo del bloqueo"
                className="flex-1 min-w-[180px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <button
                onClick={async () => {
                  if (!blockName.trim()) return;
                  await onBlockEntity({
                    companyId: company.id,
                    type: 'cliente',
                    name: blockName,
                    reason: blockReason || 'Comportamiento inapropiado',
                  });
                  setBlockName('');
                  setBlockReason('');
                }}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white"
              >
                Bloquear
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CORTE DIARIO */}
      {tab === 'corte' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">Efectivo a entregar</div>
              <div className="mt-1 font-mono-num text-xl font-extrabold">{formatCOPShort(kpis.cashToDeliver)}</div>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">Nequi recibido</div>
              <div className="mt-1 font-mono-num text-xl font-extrabold">{formatCOPShort(kpis.nequi)}</div>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">Transferencias</div>
              <div className="mt-1 font-mono-num text-xl font-extrabold">{formatCOPShort(kpis.transfer)}</div>
            </div>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">Total pedidos hoy</div>
              <div className="mt-1 font-mono-num text-xl font-extrabold">{deliveredOrders.length}</div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <div className="p-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800">
              <div className="font-bold text-sm">Corte por domiciliario</div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={copyDailyCutSummary}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-3 py-1.5 text-xs font-bold hover:bg-emerald-700 transition"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copiar resumen</span>
                </button>
                <button
                  type="button"
                  onClick={exportDailyCutCsv}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                >
                  <Download className="h-3.5 w-3.5 text-[#FF4D2D]" />
                  <span>Exportar CSV</span>
                </button>
              </div>
            </div>
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800">
                <tr>
                  <th className="p-4">Domiciliario</th>
                  <th className="p-4 text-right">Pedidos</th>
                  <th className="p-4 text-right">Ganado</th>
                  <th className="p-4 text-right">Efectivo a entregar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {couriers.map((c) => (
                  <tr key={c.id}>
                    <td className="p-4 font-semibold">{c.name}</td>
                    <td className="p-4 text-right font-mono-num">{c.completedToday}</td>
                    <td className="p-4 text-right font-mono-num text-emerald-600">{formatCOPShort(c.earnedToday)}</td>
                    <td className="p-4 text-right font-mono-num text-amber-600">{formatCOPShort(c.cashToDeliver)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* REGISTRO COMPLETO */}
      {tab === 'registro' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex items-center gap-2 font-bold text-sm">
            <ClipboardList className="h-4 w-4 text-[#FF4D2D]" />
            <span>Registro completo de auditoría ({auditLogs.length})</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {auditLogs.map((log) => (
              <div key={log.id} className="py-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-white">{log.action}</span>
                  <span className="font-mono-num text-[11px] text-slate-400">
                    {new Date(log.createdAt).toLocaleTimeString('es-CO')}
                  </span>
                </div>
                <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                  {log.actorName} ({log.actorRole}) · {log.detail}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {(pwdCourier || pwdRest) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <KeyRound className="h-4 w-4 text-[#FF4D2D]" />
                <span>
                  {pwdRest ? `Acceso local · ${pwdRest.name}` : `Acceso domi · ${pwdCourier?.name}`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPwdCourier(null);
                  setPwdRest(null);
                }}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {pwdError && (
              <div className="rounded-xl bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300">
                {pwdError}
              </div>
            )}
            <div className="space-y-2 text-xs">
              <input
                type="email"
                value={pwdEmail}
                onChange={(e) => setPwdEmail(e.target.value)}
                placeholder={pwdRest ? 'Correo login del restaurante' : 'Correo login del domiciliario'}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 outline-none"
              />
              <input
                type="password"
                value={pwdValue}
                onChange={(e) => setPwdValue(e.target.value)}
                placeholder="Nueva clave (mín. 6 caracteres)"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setPwdCourier(null);
                  setPwdRest(null);
                }}
                className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  setPwdError(null);
                  if (!pwdEmail.includes('@') || pwdValue.length < 6) {
                    setPwdError('Ingresa un correo válido y una clave de mínimo 6 caracteres.');
                    return;
                  }
                  const target = pwdRest || pwdCourier;
                  if (!target) return;
                  try {
                    await onSetStaffPassword({
                      email: pwdEmail.trim().toLowerCase(),
                      password: pwdValue,
                      name: target.name,
                      role: pwdRest ? 'restaurante' : 'domiciliario',
                      companyId: company.id,
                      entityId: target.id,
                    });
                    setFeedbackMsg(`Clave actualizada para ${target.name} (${pwdEmail.trim().toLowerCase()}).`);
                    setPwdCourier(null);
                    setPwdRest(null);
                    setPwdValue('');
                    setTimeout(() => setFeedbackMsg(null), 3500);
                  } catch (err) {
                    setPwdError(err instanceof Error ? err.message : 'No se pudo guardar la clave.');
                  }
                }}
                className="rounded-xl bg-[#FF4D2D] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#e54022]"
              >
                Guardar clave
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
