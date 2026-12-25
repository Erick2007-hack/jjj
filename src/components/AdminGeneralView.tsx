import React, { useState } from 'react';
import {
  Building2,
  CalendarClock,
  CheckCircle2,
  Globe,
  MapPin,
  Plus,
  RefreshCw,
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

interface AdminGeneralViewProps {
  country: string;
  currency: string;
  companies: Company[];
  sectors: CitySector[];
  orders: DeliveryOrder[];
  membershipPlans: MembershipPlan[];
  membershipLogs: MembershipLog[];
  onCreateCompany: (body: Record<string, unknown>) => Promise<void>;
  onUpdateCompany: (companyId: string, body: Record<string, unknown>) => Promise<void>;
  onCreateSector: (body: Record<string, unknown>) => Promise<void>;
  onUpdatePlatform: (body: Record<string, unknown>) => Promise<void>;
  onCreateMembershipPlan: (body: Record<string, unknown>) => Promise<void>;
  onAssignMembership: (companyId: string, planId: string) => Promise<void>;
  onExpireMembership: (companyId: string) => Promise<void>;
  onSelectCompany: (slug: string) => void;
}

function getDaysRemaining(expiresAt?: string): number {
  if (!expiresAt) return 0;
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86400000));
}

export const AdminGeneralView: React.FC<AdminGeneralViewProps> = ({
  country,
  currency,
  companies,
  sectors,
  orders,
  membershipPlans,
  membershipLogs,
  onCreateCompany,
  onUpdateCompany,
  onCreateSector,
  onUpdatePlatform,
  onCreateMembershipPlan,
  onAssignMembership,
  onExpireMembership,
  onSelectCompany,
}) => {
  const [name, setName] = useState('');
  const [city, setCity] = useState('Villavicencio');
  const [managerName, setManagerName] = useState('');
  const [managerEmail, setManagerEmail] = useState('');
  const [managerPassword, setManagerPassword] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#7C3AED');
  const [plan, setPlan] = useState<CompanyPlan>('pro');
  const [initialMemPlanId, setInitialMemPlanId] = useState(membershipPlans[0]?.id || '');

  const [secCity, setSecCity] = useState('Villavicencio');
  const [secName, setSecName] = useState('');
  const [secZone, setSecZone] = useState<'same' | 'near' | 'far'>('near');
  const [secLat, setSecLat] = useState('4.145');
  const [secLng, setSecLng] = useState('-73.628');
  const [secRadius, setSecRadius] = useState('1.2');

  const [editCountry, setEditCountry] = useState(country);
  const [editCurrency, setEditCurrency] = useState(currency);

  // Weekly Membership Plan creator
  const [mpName, setMpName] = useState('');
  const [mpPrice, setMpPrice] = useState('65000');
  const [mpIncludes, setMpIncludes] = useState('Empresa completa (domis y restaurantes ilimitados)\nQR único y tarifas reales');
  const [selectedPlanByComp, setSelectedPlanByComp] = useState<Record<string, string>>({});

  const totalSales = orders.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.totalAmount, 0);

  return (
    <div className="space-y-6 pb-24">
      {/* Platform KPIs & Country/Currency */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500">Empresas registradas</div>
          <div className="mt-1 font-mono-num text-2xl font-extrabold">{companies.length}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500">Pedidos globales</div>
          <div className="mt-1 font-mono-num text-2xl font-extrabold">{orders.length}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500">Ventas totales</div>
          <div className="mt-1 font-mono-num text-2xl font-extrabold text-[#FF4D2D]">
            {formatCOPShort(totalSales)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
            <Globe className="h-3.5 w-3.5" />
            <span>País y moneda</span>
          </div>
          <div className="flex gap-1.5">
            <input
              value={editCountry}
              onChange={(e) => setEditCountry(e.target.value)}
              className="w-24 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1 text-xs"
            />
            <input
              value={editCurrency}
              onChange={(e) => setEditCurrency(e.target.value.toUpperCase())}
              className="w-14 font-mono-num rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1 text-xs"
            />
            <button
              onClick={() => onUpdatePlatform({ country: editCountry, currency: editCurrency })}
              className="rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-2.5 py-1 text-xs font-bold"
            >
              OK
            </button>
          </div>
        </div>
      </div>

      {/* Independent Companies Table with Weekly Membership Control */}
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <div className="p-5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800">
          <div>
            <div className="font-bold text-sm">Empresas y membresías semanales (por empresa completa)</div>
            <div className="text-xs text-slate-500">
              No se cobra por domi ni restaurante. Si vence la semana, toda la empresa se pausa automáticamente.
            </div>
          </div>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800">
            <tr>
              <th className="p-4">Empresa</th>
              <th className="p-4">Membresía semanal</th>
              <th className="p-4">Estado</th>
              <th className="p-4">Asignar / renovar (+7 días)</th>
              <th className="p-4 text-right">Vista</th>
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
                  <td className="p-4">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold text-white"
                        style={{ backgroundColor: c.primaryColor }}
                      >
                        {c.logoText}
                      </span>
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white">{c.name}</div>
                        <div className="text-xs text-slate-500">
                          /{c.slug} · {c.managerName} · {compOrders.length} pedidos
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="p-4 text-xs">
                    <div className={`font-bold ${isExpired ? 'text-red-600' : daysLeft <= 2 ? 'text-amber-600' : 'text-emerald-600'}`}>
                      {isExpired
                        ? 'VENCIDA (pausada)'
                        : `${c.membership?.planName} · ${daysLeft}d restantes`}
                    </div>
                    {c.membership && (
                      <div className="text-[11px] text-slate-500">
                        Vence: {new Date(c.membership.expiresAt).toLocaleDateString('es-CO')}
                      </div>
                    )}
                  </td>
                  <td className="p-4">
                    <select
                      value={c.status}
                      onChange={(e) => onUpdateCompany(c.id, { status: e.target.value as CompanyStatus })}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1 text-xs font-semibold"
                    >
                      <option value="active">Activa</option>
                      <option value="paused">Pausada</option>
                      <option value="blocked">Bloqueada</option>
                    </select>
                  </td>
                  <td className="p-4">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        value={chosenPlan}
                        onChange={(e) => setSelectedPlanByComp((prev) => ({ ...prev, [c.id]: e.target.value }))}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1 text-xs"
                      >
                        {membershipPlans.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({formatCOPShort(p.price)})
                          </option>
                        ))}
                      </select>
                      <button
                        onClick={() => chosenPlan && onAssignMembership(c.id, chosenPlan)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>+7 días</span>
                      </button>
                      {!isExpired && (
                        <button
                          onClick={() => onExpireMembership(c.id)}
                          className="rounded-lg border border-red-200 dark:border-red-900 px-2 py-1.5 text-[11px] font-semibold text-red-600"
                        >
                          Vencer
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="p-4 text-right">
                    <button
                      onClick={() => onSelectCompany(c.slug)}
                      className="rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold"
                    >
                      Ver
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Create Weekly Membership Plans + Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center gap-2 font-bold text-base">
            <CalendarClock className="h-5 w-5 text-[#FF4D2D]" />
            <span>Crear membresía semanal (7 días)</span>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <input
              value={mpName}
              onChange={(e) => setMpName(e.target.value)}
              placeholder="Nombre (ej. Semanal Élite)"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            />
            <input
              type="number"
              value={mpPrice}
              onChange={(e) => setMpPrice(e.target.value)}
              placeholder="Precio semanal (COP)"
              className="font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            />
            <textarea
              value={mpIncludes}
              onChange={(e) => setMpIncludes(e.target.value)}
              rows={3}
              placeholder="Qué incluye (una línea por beneficio)"
              className="col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </div>
          <button
            onClick={async () => {
              if (!mpName.trim()) return;
              await onCreateMembershipPlan({ name: mpName, price: Number(mpPrice), includes: mpIncludes });
              setMpName('');
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-5 py-2.5 text-sm font-bold"
          >
            <Plus className="h-4 w-4" />
            <span>Guardar plan semanal</span>
          </button>

          <div className="pt-2 space-y-2 border-t border-slate-100 dark:border-slate-800">
            {membershipPlans.map((p) => (
              <div key={p.id} className="rounded-xl bg-slate-50 dark:bg-slate-950/60 p-3 text-xs">
                <div className="flex justify-between font-bold text-slate-900 dark:text-white">
                  <span>{p.name} ({p.durationDays} días)</span>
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

        {/* Registro completo de membresías */}
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="font-bold text-base">Registro de membresías asignadas ({membershipLogs.length})</div>
          <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {membershipLogs.map((ml) => (
              <div key={ml.id} className="py-3 text-xs">
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span>{ml.companyName} · {ml.planName}</span>
                  <span className="font-mono-num text-[#FF4D2D]">{formatCOPShort(ml.price)}</span>
                </div>
                <div className="mt-0.5 text-slate-500">
                  Acción: {ml.action} · Gerente: {ml.managerName} · Por: {ml.assignedBy}
                </div>
                <div className="mt-0.5 text-slate-400 font-mono-num">
                  Desde {new Date(ml.startedAt).toLocaleDateString('es-CO')} hasta {new Date(ml.expiresAt).toLocaleDateString('es-CO')}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Create Company + City Sectors */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center gap-2 font-bold text-base">
            <Building2 className="h-5 w-5 text-[#FF4D2D]" />
            <span>Registrar nueva empresa independiente</span>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nombre (ej. Rápidos Meta)"
              className="col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            />
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Ciudad"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            />
            <input
              value={managerName}
              onChange={(e) => setManagerName(e.target.value)}
              placeholder="Nombre gerente"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            />
            <input
              type="email"
              value={managerEmail}
              onChange={(e) => setManagerEmail(e.target.value)}
              placeholder="Correo login gerente"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            />
            <input
              type="password"
              value={managerPassword}
              onChange={(e) => setManagerPassword(e.target.value)}
              placeholder="Clave login (mín 6)"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            />
            <select
              value={initialMemPlanId}
              onChange={(e) => setInitialMemPlanId(e.target.value)}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
            >
              {membershipPlans.map((p) => (
                <option key={p.id} value={p.id}>
                  Membresía: {p.name}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5">
              <span className="text-xs text-slate-500">Color</span>
              <input
                type="color"
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
                className="h-7 w-10 cursor-pointer rounded border-0 bg-transparent"
              />
            </div>
          </div>
          <button
            onClick={async () => {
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
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF4D2D] px-5 py-2.5 text-sm font-bold text-white"
          >
            <Plus className="h-4 w-4" />
            <span>Crear empresa + 7 días</span>
          </button>
        </div>

        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center gap-2 font-bold text-base">
            <MapPin className="h-5 w-5 text-emerald-500" />
            <span>Sectores por ciudad (crear una sola vez)</span>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <input
              value={secCity}
              onChange={(e) => setSecCity(e.target.value)}
              placeholder="Ciudad"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            />
            <input
              value={secName}
              onChange={(e) => setSecName(e.target.value)}
              placeholder="Sector (ej. Barzal)"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            />
            <select
              value={secZone}
              onChange={(e) => setSecZone(e.target.value as 'same' | 'near' | 'far')}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            >
              <option value="same">Mismo sector</option>
              <option value="near">Sector cercano</option>
              <option value="far">Sector lejano</option>
            </select>
            <input
              value={secRadius}
              onChange={(e) => setSecRadius(e.target.value)}
              placeholder="Radio km"
              className="font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            />
            <input
              value={secLat}
              onChange={(e) => setSecLat(e.target.value)}
              placeholder="Latitud"
              className="font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            />
            <input
              value={secLng}
              onChange={(e) => setSecLng(e.target.value)}
              placeholder="Longitud"
              className="font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2"
            />
          </div>
          <button
            onClick={async () => {
              if (!secName.trim()) return;
              await onCreateSector({
                city: secCity,
                name: secName,
                zoneType: secZone,
                centerLat: Number(secLat),
                centerLng: Number(secLng),
                radiusKm: Number(secRadius),
              });
              setSecName('');
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-5 py-2.5 text-sm font-bold"
          >
            <Plus className="h-4 w-4" />
            <span>Guardar sector</span>
          </button>
          <div className="pt-2 text-xs text-slate-500">
            Sectores activos ({sectors.length}): {sectors.map((s) => `${s.name} (${s.city})`).join(' · ')}
          </div>
        </div>
      </div>
    </div>
  );
};
