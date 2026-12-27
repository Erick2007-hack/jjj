import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bike,
  CheckCircle2,
  LocateFixed,
  MessageCircle,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import type { Company, Courier, CourierStatus, DeliveryOrder } from '../lib/types';
import { formatCOPShort } from '../lib/pricing';
import { stopOrderAlarm, triggerOrderAlarm } from '../lib/alerts';
import { LiveMap } from './LiveMap';
import { PriceBreakdownCard } from './PriceBreakdownCard';
import { InAppComms } from './InAppComms';

interface DomiciliarioViewProps {
  company: Company;
  couriers: Courier[];
  orders: DeliveryOrder[];
  darkMode: boolean;
  lockedEntityId?: string;
  onOrderAction: (orderId: string, body: Record<string, unknown>) => Promise<void>;
  onCourierPatch: (courierId: string, body: Record<string, unknown>) => Promise<void>;
  onSendMessage: (orderId: string, text: string) => Promise<void>;
}

const STATUS_OPTIONS: CourierStatus[] = [
  'LIBRE',
  'OCUPADO',
  'EN_PROBLEMA',
  'VARADO',
  'DESCANSO',
  'NO_DISPONIBLE',
];

const STATUS_LABELS: Record<CourierStatus, string> = {
  LIBRE: 'Libre',
  OCUPADO: 'Ocupado',
  EN_PROBLEMA: 'En problema',
  VARADO: 'Varado',
  DESCANSO: 'Descanso',
  NO_DISPONIBLE: 'No disponible',
};

export const DomiciliarioView: React.FC<DomiciliarioViewProps> = ({
  company,
  couriers,
  orders,
  darkMode,
  lockedEntityId,
  onOrderAction,
  onCourierPatch,
  onSendMessage,
}) => {
  const [selectedCourierId, setSelectedCourierId] = useState(lockedEntityId || couriers[0]?.id || '');
  const [codeInput, setCodeInput] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [chatOrder, setChatOrder] = useState<DeliveryOrder | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());

  const effectiveCourierId = lockedEntityId || selectedCourierId;
  const courier = couriers.find((c) => c.id === effectiveCourierId) || couriers[0];

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(t);
  }, []);

  const incomingOffer = useMemo(
    () =>
      orders.find(
        (o) =>
          o.companyId === company.id &&
          courier &&
          o.pendingOfferCourierId === courier.id &&
          !o.assignedCourierId
      ) || null,
    [orders, company.id, courier]
  );

  const activeOrder = useMemo(
    () =>
      orders.find(
        (o) =>
          o.companyId === company.id &&
          courier &&
          o.assignedCourierId === courier.id &&
          ['assigned', 'picked_up', 'handoff_pending'].includes(o.status)
      ) || null,
    [orders, company.id, courier]
  );

  const history = useMemo(
    () =>
      orders.filter(
        (o) => o.companyId === company.id && courier && o.assignedCourierId === courier.id && o.status === 'delivered'
      ),
    [orders, company.id, courier]
  );

  const offerSecondsLeft = incomingOffer?.offerExpiresAt
    ? Math.max(0, Math.ceil((new Date(incomingOffer.offerExpiresAt).getTime() - nowMs) / 1000))
    : 0;

  if (!courier) {
    return (
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
        No hay domiciliarios registrados en {company.name}.
      </div>
    );
  }

  const handleShareLocation = () => {
    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          onCourierPatch(courier.id, {
            location: { lat: pos.coords.latitude, lng: pos.coords.longitude, label: courier.name },
          });
        },
        () => {
          // Slight realistic offset near base if geolocation denied in desktop preview
          onCourierPatch(courier.id, {
            location: {
              lat: courier.location.lat + (Math.random() - 0.5) * 0.004,
              lng: courier.location.lng + (Math.random() - 0.5) * 0.004,
              label: courier.name,
            },
          });
        }
      );
    }
  };

  const submitCodeAction = async (action: 'confirm_pickup' | 'confirm_delivery' | 'confirm_handoff') => {
    if (!activeOrder) return;
    setCodeError(null);
    try {
      await onOrderAction(activeOrder.id, { action, code: codeInput.trim() });
      setCodeInput('');
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : 'Código incorrecto');
    }
  };

  return (
    <div className="space-y-6 pb-24">
      {/* Header & Status Switcher */}
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <Bike className="h-6 w-6" />
            </div>
            <div>
              <div className="text-xs text-slate-500">
                App Domiciliario · {courier.vehicle} · {courier.plate}
              </div>
              {lockedEntityId ? (
                <div className="text-lg font-extrabold text-slate-900 dark:text-white">
                  {courier.name} · {STATUS_LABELS[courier.status]}
                </div>
              ) : (
                <select
                  value={courier.id}
                  onChange={(e) => setSelectedCourierId(e.target.value)}
                  className="bg-transparent text-lg font-extrabold text-slate-900 dark:text-white outline-none"
                >
                  {couriers.map((c) => (
                    <option key={c.id} value={c.id} className="text-slate-900">
                      {c.name} ({c.status})
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleShareLocation}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold"
            >
              <LocateFixed className="h-3.5 w-3.5 text-emerald-600" />
              <span>Compartir ubicación</span>
            </button>
            <button
              onClick={() => {
                triggerOrderAlarm({ repeat: true, urgent: true });
                onCourierPatch(courier.id, { emergencyActive: !courier.emergencyActive });
                if (courier.emergencyActive) stopOrderAlarm();
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                courier.emergencyActive
                  ? 'bg-red-600 text-white'
                  : 'border border-red-300 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50'
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              <span>{courier.emergencyActive ? 'Desactivar SOS' : 'Emergencia SOS'}</span>
            </button>
          </div>
        </div>

        {/* 6 Required Status Buttons */}
        <div className="flex flex-wrap gap-1.5">
          {STATUS_OPTIONS.map((st) => (
            <button
              key={st}
              onClick={() => onCourierPatch(courier.id, { status: st })}
              className={`rounded-xl px-3 py-2 text-xs font-bold transition ${
                courier.status === st
                  ? st === 'LIBRE'
                    ? 'bg-emerald-600 text-white'
                    : st === 'VARADO' || st === 'EN_PROBLEMA'
                    ? 'bg-red-600 text-white'
                    : 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
              }`}
            >
              {STATUS_LABELS[st]}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300 pt-2 border-t border-slate-100 dark:border-slate-800 cursor-pointer">
          <input
            type="checkbox"
            checked={courier.phoneAuthorizedByCourier}
            onChange={(e) => onCourierPatch(courier.id, { phoneAuthorizedByCourier: e.target.checked })}
            className="h-4 w-4 rounded accent-[#FF4D2D]"
          />
          <span>Autorizo al gerente a liberar mi número de contacto solo en caso necesario (los clientes nunca ven mi número).</span>
        </label>
      </div>

      {/* Daily Earnings & Percentage */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500">Tu porcentaje</div>
          <div className="mt-1 font-mono-num text-2xl font-extrabold text-[#FF4D2D]">
            {company.pricing.courierPercent}%
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500">Ganado hoy</div>
          <div className="mt-1 font-mono-num text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
            {formatCOPShort(courier.earnedToday)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500">Entregas hoy</div>
          <div className="mt-1 font-mono-num text-2xl font-extrabold">{courier.completedToday}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500">Efectivo a entregar</div>
          <div className="mt-1 font-mono-num text-2xl font-extrabold text-amber-600 dark:text-amber-400">
            {formatCOPShort(courier.cashToDeliver)}
          </div>
        </div>
      </div>

      {/* 30-Second Auto-Dispatch Offer */}
      {incomingOffer && (
        <div className="rounded-3xl border-2 border-emerald-500 bg-emerald-500/5 dark:bg-emerald-500/10 p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                Oferta automática al domiciliario más cercano
              </div>
              <div className="text-lg font-extrabold text-slate-900 dark:text-white">
                {incomingOffer.orderCode} · {incomingOffer.orderType === 'errand' ? 'Mandado' : incomingOffer.restaurantName}
              </div>
            </div>
            <div className="rounded-2xl bg-red-600 text-white px-4 py-2 text-center">
              <div className="text-[10px] opacity-85">Tiempo</div>
              <div className="font-mono-num text-xl font-extrabold">{offerSecondsLeft}s</div>
            </div>
          </div>

          <PriceBreakdownCard
            breakdown={incomingOffer.breakdown}
            currency={company.currency}
            tipAmount={incomingOffer.tipAmount}
          />

          <div className="flex gap-3">
            <button
              onClick={async () => {
                stopOrderAlarm();
                await onOrderAction(incomingOffer.id, { action: 'courier_reject', courierId: courier.id });
              }}
              className="flex-1 rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 py-3 text-sm font-bold"
            >
              Rechazar (pasar)
            </button>
            <button
              onClick={async () => {
                stopOrderAlarm();
                await onOrderAction(incomingOffer.id, { action: 'courier_accept', courierId: courier.id });
              }}
              className="flex-1 rounded-2xl bg-emerald-600 py-3 text-sm font-bold text-white shadow-lg shadow-emerald-600/25"
            >
              Aceptar pedido
            </button>
          </div>
        </div>
      )}

      {/* Active Delivery Flow */}
      {activeOrder && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs text-slate-500">
                    Pedido activo · {activeOrder.status} · Pago: {activeOrder.paymentMethod}
                    {activeOrder.paymentDetails?.transferBank ? ` (${activeOrder.paymentDetails.transferBank})` : ''}
                    {activeOrder.paymentDetails?.cashChangeNeeded
                      ? ` · Llevar vueltas: ${formatCOPShort(activeOrder.paymentDetails.cashChangeNeeded)}`
                      : ''}
                  </div>
                  <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                    {activeOrder.orderCode} — {activeOrder.customerName}
                  </h3>
                  <div className="text-xs text-slate-600 dark:text-slate-300">
                    {activeOrder.customerAddress}
                    {activeOrder.deliveryPreferences?.placeType ? ` · ${activeOrder.deliveryPreferences.placeType}` : ''}
                    {activeOrder.deliveryPreferences?.unitDetail ? ` (${activeOrder.deliveryPreferences.unitDetail})` : ''}
                    {activeOrder.deliveryPreferences?.dropInstruction ? ` · ${activeOrder.deliveryPreferences.dropInstruction}` : ''}
                  </div>
                </div>
                <button
                  onClick={() => setChatOrder(activeOrder)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-3.5 py-2 text-xs font-semibold"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>Chat / Llamada</span>
                </button>
              </div>

              <LiveMap
                center={activeOrder.dropoffLocation}
                city={company.city}
                darkMode={darkMode}
                primaryColor={company.primaryColor}
                baseLocation={company.baseLocation}
                pickupLocation={activeOrder.strandedLocation || activeOrder.pickupLocation}
                dropoffLocation={activeOrder.dropoffLocation}
                routePickupToDrop={activeOrder.breakdown.routePickupToDrop}
                routeReturnToBase={activeOrder.breakdown.routeReturnToBase}
                couriers={[courier]}
                className="h-64 w-full"
              />

              {/* 4-digit security code gate */}
              <div className="rounded-2xl bg-slate-100 dark:bg-slate-800/70 p-4 space-y-3">
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  {activeOrder.status === 'handoff_pending'
                    ? 'Ingresa código de traspaso (4 dígitos) del domi varado'
                    : activeOrder.status === 'assigned'
                    ? 'Ingresa código de recogida (4 dígitos) del restaurante'
                    : 'Ingresa código de entrega (4 dígitos) del cliente'}
                </div>
                <div className="flex gap-2">
                  <input
                    maxLength={4}
                    inputMode="numeric"
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="0000"
                    className="font-mono-num w-32 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-center text-lg font-bold tracking-widest outline-none"
                  />
                  <button
                    onClick={() =>
                      submitCodeAction(
                        activeOrder.status === 'handoff_pending'
                          ? 'confirm_handoff'
                          : activeOrder.status === 'assigned'
                          ? 'confirm_pickup'
                          : 'confirm_delivery'
                      )
                    }
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      {activeOrder.status === 'handoff_pending'
                        ? 'Confirmar traspaso'
                        : activeOrder.status === 'assigned'
                        ? 'Confirmar recogida'
                        : 'Finalizar entrega'}
                    </span>
                  </button>
                </div>
                {codeError && (
                  <div className="flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>{codeError}</span>
                  </div>
                )}
              </div>

              <button
                onClick={() =>
                  onOrderAction(activeOrder.id, {
                    action: 'report_stranded',
                    location: courier.location,
                  })
                }
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 py-2.5 text-xs font-bold text-amber-800 dark:text-amber-300"
              >
                <Wrench className="h-4 w-4" />
                <span>Reportar varada (reasigna automáticamente o genera código de traspaso)</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-5">
            <PriceBreakdownCard
              breakdown={activeOrder.breakdown}
              currency={company.currency}
              tipAmount={activeOrder.tipAmount}
            />
          </div>
        </div>
      )}

      {/* History */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
          Historial de entregas ({history.length})
        </h3>
        {history.length === 0 ? (
          <p className="text-xs text-slate-500">Las entregas completadas hoy aparecerán aquí con su desglose.</p>
        ) : (
          <div className="space-y-2 text-sm">
            {history.map((o) => (
              <div
                key={o.id}
                className="flex items-center justify-between py-2 border-b last:border-0 border-slate-100 dark:border-slate-800"
              >
                <div>
                  <span className="font-mono-num font-bold">{o.orderCode}</span>
                  <span className="ml-2 text-xs text-slate-500">
                    {o.breakdown.pickupToDropKm} km · Regreso {o.breakdown.returnToBaseKm} km
                  </span>
                </div>
                <span className="font-mono-num font-bold text-emerald-600 dark:text-emerald-400">
                  +{formatCOPShort(o.breakdown.courierShare + o.tipAmount)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {chatOrder && (
        <InAppComms
          orderId={chatOrder.id}
          orderCode={chatOrder.orderCode}
          currentRole="domiciliario"
          currentName={courier.name}
          counterpartyLabel={chatOrder.customerName}
          messages={chatOrder.messages}
          onSendMessage={onSendMessage}
          onClose={() => setChatOrder(null)}
        />
      )}
    </div>
  );
};
