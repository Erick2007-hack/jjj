import React, { useMemo, useState } from 'react';
import {
  Building2,
  CalendarClock,
  CheckCircle2,
  Download,
  Globe,
  KeyRound,
  MapPin,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CitySector,
  Company,
  CompanyPlan,
  CompanyStatus,
  DeliveryOrder,
  MembershipLog,
  MembershipPlan,
} from '../lib/types';
import { formatCOPShort } from '../lib/pricing';
import { LiveMap } from './LiveMap';

interface AdminGeneralViewProps {
  country: string;
  currency: string;
  aiMenuEnabled: boolean;
  darkMode: boolean;
  companies: Company[];
  sectors: CitySector[];
  orders: DeliveryOrder[];
  membershipPlans: MembershipPlan[];
  membershipLogs: MembershipLog[];
  onCreateCompany: (body: Record<string, unknown>) => Promise<void>;
  onUpdateCompany: (companyId: string, body: Record<string, unknown>) => Promise<void>;
  onCreateSector: (body: Record<string, unknown>) => Promise<void>;
  onDeleteSector: (sectorId: string) => Promise<void>;
  onUpdatePlatform: (body: Record<string, unknown>) => Promise<void>;
  onChangeMyPassword: (newPassword: string) => Promise<void>;
  onCreateMembershipPlan: (body: Record<string, unknown>) => Promise<void>;
  onAssignMembership: (companyId: string, planId: string) => Promise<void>;
  onExpireMembership: (companyId: string) => Promise<void>;
  onSetStaffPassword: (body: {
    email: string;
    password: string;
    name: string;
    role: 'gerente';
    companyId: string;
  }) => Promise<void>;
  onSelectCompany: (slug: string) => void;
}

function getDaysRemaining(expiresAt?: string): number {
  if (!expiresAt) return 0;
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86400000));
}

export const AdminGeneralView: React.FC<AdminGeneralViewProps> = ({
  country,
  currency,
  aiMenuEnabled,
  darkMode,
  companies,
  sectors,
  orders,
  membershipPlans,
  membershipLogs,
  onCreateCompany,
  onUpdateCompany,
  onCreateSector,
  onDeleteSector,
  onUpdatePlatform,
  onChangeMyPassword,
  onCreateMembershipPlan,
  onAssignMembership,
  onExpireMembership,
  onSetStaffPassword,
  onSelectCompany,
}) => {
  const [tab, setTab] = useState<'empresas' | 'membresias' | 'sectores' | 'registro'>('empresas');
  const [name, setName] = useState('');
  const [city, setCity] = useState('Villavicencio');
  const [managerName, setManagerName] = useState('');
  const [managerEmail, setManagerEmail] = useState('');
  const [managerPassword, setManagerPassword] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#7C3AED');
  const [plan] = useState<CompanyPlan>('pro');
  const [initialMemPlanId, setInitialMemPlanId] = useState(membershipPlans[0]?.id || '');

  const [secCity, setSecCity] = useState('Villavicencio');
  const [secName, setSecName] = useState('');
  const [secZone, setSecZone] = useState<'same' | 'near' | 'far'>('near');
  const [secLat, setSecLat] = useState(4.145);
  const [secLng, setSecLng] = useState(-73.628);
  const [secRadius, setSecRadius] = useState(1.2);
  const [actionError, setActionError] = useState<string | null>(null);

  const [editCountry, setEditCountry] = useState(country);
  const [editCurrency, setEditCurrency] = useState(currency);

  const [mpName, setMpName] = useState('');
  const [mpPrice, setMpPrice] = useState('65000');
  const [mpIncludes, setMpIncludes] = useState(
    'Empresa completa (domis y restaurantes ilimitados)\nQR único y tarifas reales'
  );
  const [selectedPlanByComp, setSelectedPlanByComp] = useState<Record<string, string>>({});
  const [pwdTarget, setPwdTarget] = useState<Company | null>(null);
  const [pwdEmail, setPwdEmail] = useState('');
  const [pwdValue, setPwdValue] = useState('');
  const [pwdSavedMsg, setPwdSavedMsg] = useState<string | null>(null);
  const [myPwdOpen, setMyPwdOpen] = useState(false);
  const [myNewPwd, setMyNewPwd] = useState('');

  const totalSales = useMemo(
    () => orders.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.totalAmount, 0),
    [orders]
  );

  const visibleSectors = useMemo(
    () => sectors.filter((s) => s.city.toLowerCase() === secCity.trim().toLowerCase()),
    [sectors, secCity]
  );

  const previewSectors = useMemo<CitySector[]>(() => {
    const base = [...visibleSectors];
    if (secName.trim()) {
      base.push({
        id: 'preview-sec',
        city: secCity,
        country,
        name: secName.trim(),
        zoneType: secZone,
        centerLat: secLat,
        centerLng: secLng,
        radiusKm: secRadius,
        color: secZone === 'same' ? '#10B981' : secZone === 'far' ? '#F59E0B' : '#3B82F6',
      });
    }
    return base;
  }, [visibleSectors, secName, secCity, country, secZone, secLat, secLng, secRadius]);

  const mapCenter = useMemo(() => {
    if (visibleSectors.length > 0) {
      return { lat: visibleSectors[0].centerLat, lng: visibleSectors[0].centerLng, label: secCity };
    }
    return { lat: secLat, lng: secLng, label: secCity };
  }, [visibleSectors, secCity, secLat, secLng]);

  const runSafe = async (fn: () => Promise<void>) => {
    setActionError(null);
    setPwdSavedMsg(null);
    try {
      await fn();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'No se pudo completar la acción.');
    }
  };

  const exportCompaniesCsv = () => {
    const header = ['Empresa', 'Slug', 'Ciudad', 'Estado', 'Gerente', 'Correo gerente', 'Plan', 'Dias restantes', 'Pedidos', 'Ventas COP'];
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const rows = companies.map((c) => {
      const compOrders = orders.filter((o) => o.companyId === c.id);
      const sales = compOrders.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.totalAmount, 0);
      const daysLeft = getDaysRemaining(c.membership?.expiresAt);
      return [
        c.name,
        c.slug,
        c.city,
        c.status,
        c.managerName,
        c.managerEmail,
        c.membership?.planName || 'Sin plan',
        c.membership?.active ? daysLeft : 0,
        compOrders.length,
        sales,
      ]
        .map(esc)
        .join(',');
    });
    const csv = '\uFEFF' + [header.map(esc).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `empresas-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 pb-20">
      {/* Compact KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="text-[11px] text-slate-500">Empresas</div>
          <div className="mt-0.5 font-mono-num text-xl font-extrabold">{companies.length}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="text-[11px] text-slate-500">Pedidos</div>
          <div className="mt-0.5 font-mono-num text-xl font-extrabold">{orders.length}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="text-[11px] text-slate-500">Ventas totales</div>
          <div className="mt-0.5 font-mono-num text-xl font-extrabold text-[#FF4D2D]">
            {formatCOPShort(totalSales)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Globe className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            <input
              value={editCountry}
              onChange={(e) => setEditCountry(e.target.value)}
              className="w-20 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1 text-xs"
            />
            <input
              value={editCurrency}
              onChange={(e) => setEditCurrency(e.target.value.toUpperCase())}
              className="w-12 font-mono-num rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-1.5 py-1 text-xs"
            />
          </div>
          <button
            onClick={() => runSafe(() => onUpdatePlatform({ country: editCountry, currency: editCurrency }))}
            className="rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-2.5 py-1 text-[11px] font-bold"
          >
            OK
          </button>
        </div>
      </div>

      {/* Compact Platform Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex rounded-xl bg-slate-200/70 dark:bg-slate-800 p-0.5 text-xs overflow-x-auto no-scrollbar">
          {(
            [
              ['empresas', `Empresas (${companies.length})`],
              ['sectores', `Sectores y mapa (${sectors.length})`],
              ['membresias', `Membresías (${membershipPlans.length})`],
              ['registro', 'Nueva empresa'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`px-3.5 py-1.5 rounded-lg font-semibold transition whitespace-nowrap ${
                tab === id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              runSafe(async () => {
                await onUpdatePlatform({ aiMenuEnabled: !aiMenuEnabled });
                setPwdSavedMsg(
                  !aiMenuEnabled
                    ? 'IA Menú (3 fotos + audio) activada para todos los restaurantes.'
                    : 'IA Menú desactivada para los restaurantes.'
                );
              })
            }
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
              aiMenuEnabled
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>IA Menú: {aiMenuEnabled ? 'Activa' : 'Apagada'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMyNewPwd('');
              setMyPwdOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold hover:border-[#FF4D2D]"
          >
            <KeyRound className="h-3.5 w-3.5 text-[#FF4D2D]" />
            <span>Mi clave</span>
          </button>
        </div>
      </div>

      {actionError && (
        <div className="rounded-xl bg-red-50 dark:bg-red-950/40 px-3.5 py-2 text-xs font-semibold text-red-700 dark:text-red-300">
          {actionError}
        </div>
      )}
      {pwdSavedMsg && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          {pwdSavedMsg}
        </div>
      )}

      {/* EMPRESAS */}
      {tab === 'empresas' && (
        <div className="space-y-3">
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={exportCompaniesCsv}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
            >
              <Download className="h-3.5 w-3.5 text-[#FF4D2D]" />
              <span>Exportar CSV</span>
            </button>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="text-[11px] text-slate-500 border-b border-slate-100 dark:border-slate-800">
              <tr>
                <th className="p-3.5">Empresa</th>
                <th className="p-3.5">Membresía</th>
                <th className="p-3.5">Estado</th>
                <th className="p-3.5">Renovar semana</th>
                <th className="p-3.5 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {companies.map((c) => {
                const compOrders = orders.filter((o) => o.companyId === c.id);
                const daysLeft = getDaysRemaining(c.membership?.expiresAt);
                const isExpired = !c.membership?.active || daysLeft <= 0;
                const chosenPlan = selectedPlanByComp[c.id] || c.membership?.planId || membershipPlans[0]?.id || '';
                return (
                  <tr key={c.id}>
                    <td className="p-3.5">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-extrabold text-white"
                          style={{ backgroundColor: c.primaryColor }}
                        >
                          {c.logoText}
                        </span>
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white">{c.name}</div>
                          <div className="text-[11px] text-slate-500">
                            /{c.slug} · {c.city} · {compOrders.length} ped.
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="p-3.5 text-xs">
                      <div className="font-semibold">{c.membership?.planName || 'Sin plan'}</div>
                      <div
                        className={`font-mono-num text-[11px] ${
                          isExpired
                            ? 'text-red-600 dark:text-red-400 font-bold'
                            : daysLeft <= 2
                            ? 'text-amber-600 dark:text-amber-400 font-bold'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {isExpired ? 'Vencida' : `${daysLeft}d`}
                      </div>
                    </td>
                    <td className="p-3.5">
                      <select
                        value={c.status}
                        onChange={(e) =>
                          runSafe(() => onUpdateCompany(c.id, { status: e.target.value as CompanyStatus }))
                        }
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1 text-[11px] font-semibold"
                      >
                        <option value="active">Activa</option>
                        <option value="paused">Pausada</option>
                        <option value="blocked">Bloqueada</option>
                      </select>
                    </td>
                    <td className="p-3.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          value={chosenPlan}
                          onChange={(e) => setSelectedPlanByComp((prev) => ({ ...prev, [c.id]: e.target.value }))}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1 text-[11px]"
                        >
                          {membershipPlans.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                        <button
                          onClick={() => runSafe(() => onAssignMembership(c.id, chosenPlan))}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 text-white px-2 py-1 text-[11px] font-bold hover:bg-emerald-700"
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>+7d</span>
                        </button>
                        {!isExpired && (
                          <button
                            onClick={() => runSafe(() => onExpireMembership(c.id))}
                            className="rounded-lg border border-amber-300 dark:border-amber-800 px-2 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300"
                          >
                            Vencer
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="p-3.5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setPwdTarget(c);
                            setPwdEmail(c.managerEmail || '');
                            setPwdValue('');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-semibold hover:border-[#FF4D2D]"
                          title="Asignar o cambiar clave del gerente"
                        >
                          <KeyRound className="h-3 w-3 text-[#FF4D2D]" />
                          <span>Clave</span>
                        </button>
                        <button
                          onClick={() => onSelectCompany(c.slug)}
                          className="rounded-lg bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold"
                        >
                          Copiar
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {/* SECTORES Y MAPA INTERACTIVO */}
      {tab === 'sectores' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-7 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="font-bold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-emerald-500" />
                <span>Mapa de sectores · {secCity} ({visibleSectors.length})</span>
              </div>
              <span className="text-[11px] text-slate-500">Toca el mapa para fijar coordenadas</span>
            </div>
            <LiveMap
              center={mapCenter}
              zoom={12.5}
              city={secCity}
              darkMode={darkMode}
              sectors={previewSectors}
              pickMode="sector"
              onMapPick={(pt) => {
                setSecLat(pt.lat);
                setSecLng(pt.lng);
              }}
              onSectorClick={(s) => {
                setSecCity(s.city);
                setSecName(s.name);
                setSecZone(s.zoneType);
                setSecLat(s.centerLat);
                setSecLng(s.centerLng);
                setSecRadius(s.radiusKm);
              }}
              className="h-[380px] w-full"
            />
          </div>

          <div className="lg:col-span-5 space-y-3">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="text-xs font-bold text-slate-900 dark:text-white">Nuevo sector por ciudad</div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <input
                  value={secCity}
                  onChange={(e) => setSecCity(e.target.value)}
                  placeholder="Ciudad"
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5"
                />
                <input
                  value={secName}
                  onChange={(e) => setSecName(e.target.value)}
                  placeholder="Nombre (ej. Barzal)"
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5"
                />
                <select
                  value={secZone}
                  onChange={(e) => setSecZone(e.target.value as 'same' | 'near' | 'far')}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5"
                >
                  <option value="same">Mismo sector</option>
                  <option value="near">Cercano</option>
                  <option value="far">Lejano</option>
                </select>
                <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5">
                  <span className="text-[10px] text-slate-500">km</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0.3"
                    max="15"
                    value={secRadius}
                    onChange={(e) => setSecRadius(Number(e.target.value) || 1)}
                    className="w-full font-mono-num bg-transparent outline-none"
                  />
                </div>
                <input
                  type="number"
                  step="0.0001"
                  value={secLat}
                  onChange={(e) => setSecLat(Number(e.target.value))}
                  className="font-mono-num rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5"
                />
                <input
                  type="number"
                  step="0.0001"
                  value={secLng}
                  onChange={(e) => setSecLng(Number(e.target.value))}
                  className="font-mono-num rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5"
                />
              </div>
              <button
                onClick={() =>
                  runSafe(async () => {
                    if (!secName.trim()) return;
                    await onCreateSector({
                      city: secCity,
                      name: secName,
                      zoneType: secZone,
                      centerLat: secLat,
                      centerLng: secLng,
                      radiusKm: secRadius,
                    });
                    setSecName('');
                  })
                }
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 py-2 text-xs font-bold"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Guardar sector</span>
              </button>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                Sectores creados ({sectors.length})
              </div>
              <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {sectors.map((s) => (
                  <div key={s.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                        <span className="truncate">{s.name}</span>
                      </div>
                      <div className="text-[10px] text-slate-500 font-mono-num">
                        {s.city} · {s.zoneType === 'same' ? 'Mismo' : s.zoneType === 'near' ? 'Cercano' : 'Lejano'} · {s.radiusKm} km
                      </div>
                    </div>
                    <button
                      onClick={() => runSafe(() => onDeleteSector(s.id))}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                      title="Eliminar sector"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MEMBRESÍAS */}
      {tab === 'membresias' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex items-center gap-2 font-bold text-sm">
              <CalendarClock className="h-4 w-4 text-[#FF4D2D]" />
              <span>Planes semanales (7 días)</span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <input
                value={mpName}
                onChange={(e) => setMpName(e.target.value)}
                placeholder="Nombre del plan"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5"
              />
              <input
                type="number"
                value={mpPrice}
                onChange={(e) => setMpPrice(e.target.value)}
                placeholder="Precio COP"
                className="font-mono-num rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5"
              />
              <textarea
                rows={2}
                value={mpIncludes}
                onChange={(e) => setMpIncludes(e.target.value)}
                placeholder="Incluye (una línea por ítem)"
                className="col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5"
              />
            </div>
            <button
              onClick={() =>
                runSafe(async () => {
                  if (!mpName.trim()) return;
                  await onCreateMembershipPlan({
                    name: mpName,
                    price: Number(mpPrice),
                    durationDays: 7,
                    includes: mpIncludes.split('\n').map((x) => x.trim()).filter(Boolean),
                  });
                  setMpName('');
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-3.5 py-2 text-xs font-bold"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Crear plan</span>
            </button>

            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              {membershipPlans.map((p) => (
                <div key={p.id} className="rounded-xl bg-slate-50 dark:bg-slate-950/60 p-3 text-xs">
                  <div className="flex items-center justify-between font-bold">
                    <span>{p.name} ({p.durationDays}d)</span>
                    <span className="font-mono-num text-[#FF4D2D]">{formatCOPShort(p.price)}</span>
                  </div>
                  <ul className="mt-1 space-y-0.5 text-slate-500">
                    {p.includes.map((inc, idx) => (
                      <li key={idx} className="flex items-start gap-1">
                        <CheckCircle2 className="mt-0.5 h-3 w-3 text-emerald-500 shrink-0" />
                        <span>{inc}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
            <div className="font-bold text-sm">Historial de membresías ({membershipLogs.length})</div>
            <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {membershipLogs.map((ml) => (
                <div key={ml.id} className="py-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2 font-bold">
                    <span>{ml.companyName} · {ml.planName}</span>
                    <span className="font-mono-num text-[#FF4D2D]">{formatCOPShort(ml.price)}</span>
                  </div>
                  <div className="mt-0.5 text-slate-500">
                    {ml.action} · {ml.managerName} · {ml.assignedBy}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400 font-mono-num">
                    {new Date(ml.startedAt).toLocaleDateString('es-CO')} → {new Date(ml.expiresAt).toLocaleDateString('es-CO')}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* NUEVA EMPRESA */}
      {tab === 'registro' && (
        <div className="max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Building2 className="h-4 w-4 text-[#FF4D2D]" />
            <span>Registrar nueva empresa independiente</span>
          </div>
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nombre (ej. Rápidos Meta)"
              className="col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            />
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Ciudad"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            />
            <input
              value={managerName}
              onChange={(e) => setManagerName(e.target.value)}
              placeholder="Nombre gerente"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            />
            <input
              type="email"
              value={managerEmail}
              onChange={(e) => setManagerEmail(e.target.value)}
              placeholder="Correo login gerente"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            />
            <input
              type="password"
              value={managerPassword}
              onChange={(e) => setManagerPassword(e.target.value)}
              placeholder="Clave login (mín 6)"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            />
            <select
              value={initialMemPlanId}
              onChange={(e) => setInitialMemPlanId(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            >
              {membershipPlans.map((p) => (
                <option key={p.id} value={p.id}>
                  Plan: {p.name}
                </option>
              ))}
            </select>
            <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5">
              <span className="text-slate-500">Color</span>
              <input
                type="color"
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
                className="h-6 w-10 cursor-pointer rounded border-0 bg-transparent"
              />
            </div>
          </div>
          <button
            onClick={() =>
              runSafe(async () => {
                if (!name.trim()) return;
                await onCreateCompany({
                  name,
                  city,
                  managerName,
                  managerEmail,
                  managerPassword,
                  plan,
                  primaryColor,
                  country,
                  currency,
                  membershipPlanId: initialMemPlanId,
                });
                setName('');
                setManagerName('');
                setManagerEmail('');
                setManagerPassword('');
                setTab('empresas');
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF4D2D] px-4 py-2 text-xs font-bold text-white hover:bg-[#e54022]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Crear empresa + 7 días</span>
          </button>
        </div>
      )}

      {pwdTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <KeyRound className="h-4 w-4 text-[#FF4D2D]" />
                <span>Clave gerente · {pwdTarget.name}</span>
              </div>
              <button
                type="button"
                onClick={() => setPwdTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <input
                type="email"
                value={pwdEmail}
                onChange={(e) => setPwdEmail(e.target.value)}
                placeholder="Correo del gerente"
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
                onClick={() => setPwdTarget(null)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() =>
                  runSafe(async () => {
                    if (!pwdEmail.includes('@') || pwdValue.length < 6) {
                      throw new Error('Ingresa un correo válido y una clave de mínimo 6 caracteres.');
                    }
                    await onSetStaffPassword({
                      email: pwdEmail.trim().toLowerCase(),
                      password: pwdValue,
                      name: pwdTarget.managerName || 'Gerente',
                      role: 'gerente',
                      companyId: pwdTarget.id,
                    });
                    setPwdSavedMsg(`Clave actualizada para ${pwdEmail.trim().toLowerCase()} (${pwdTarget.name}).`);
                    setPwdTarget(null);
                    setPwdValue('');
                  })
                }
                className="rounded-xl bg-[#FF4D2D] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#e54022]"
              >
                Guardar clave
              </button>
            </div>
          </div>
        </div>
      )}

      {myPwdOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <KeyRound className="h-4 w-4 text-[#FF4D2D]" />
                <span>Cambiar mi clave de Admin</span>
              </div>
              <button
                type="button"
                onClick={() => setMyPwdOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              type="password"
              value={myNewPwd}
              onChange={(e) => setMyNewPwd(e.target.value)}
              placeholder="Nueva clave (mín. 6 caracteres)"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMyPwdOpen(false)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() =>
                  runSafe(async () => {
                    if (myNewPwd.length < 6) {
                      throw new Error('La nueva clave debe tener mínimo 6 caracteres.');
                    }
                    await onChangeMyPassword(myNewPwd);
                    setPwdSavedMsg('Tu clave de Admin fue actualizada correctamente.');
                    setMyPwdOpen(false);
                    setMyNewPwd('');
                  })
                }
                className="rounded-xl bg-[#FF4D2D] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#e54022]"
              >
                Guardar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
