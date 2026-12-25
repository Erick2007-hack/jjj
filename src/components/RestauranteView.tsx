import React, { useMemo, useState } from 'react';
import { Bell, CheckCircle2, ChefHat, Clock, MessageCircle, Volume2, VolumeX } from 'lucide-react';
import type { Company, DeliveryOrder, Restaurant } from '../lib/types';
import { formatCOPShort } from '../lib/pricing';
import { stopOrderAlarm, triggerOrderAlarm } from '../lib/alerts';
import { InAppComms } from './InAppComms';

interface RestauranteViewProps {
  company: Company;
  restaurants: Restaurant[];
  orders: DeliveryOrder[];
  lockedEntityId?: string;
  onOrderAction: (orderId: string, body: Record<string, unknown>) => Promise<void>;
  onSendMessage: (orderId: string, text: string) => Promise<void>;
}

export const RestauranteView: React.FC<RestauranteViewProps> = ({
  company,
  restaurants,
  orders,
  lockedEntityId,
  onOrderAction,
  onSendMessage,
}) => {
  const [selectedRestId, setSelectedRestId] = useState<string>(lockedEntityId || restaurants[0]?.id || '');
  const [prepChoice, setPrepChoice] = useState<Record<string, number>>({});
  const [chatOrder, setChatOrder] = useState<DeliveryOrder | null>(null);
  const [alarmMuted, setAlarmMuted] = useState(false);

  const effectiveRestId = lockedEntityId || selectedRestId;
  const restaurant = restaurants.find((r) => r.id === effectiveRestId) || restaurants[0];

  const myOrders = useMemo(
    () => orders.filter((o) => o.companyId === company.id && (!restaurant || o.restaurantId === restaurant.id)),
    [orders, company.id, restaurant]
  );

  const pendingOrders = myOrders.filter((o) => o.status === 'pending_restaurant');
  const activeOrders = myOrders.filter((o) =>
    ['preparing', 'ready', 'assigned', 'picked_up', 'stranded', 'handoff_pending'].includes(o.status)
  );
  const deliveredOrders = myOrders.filter((o) => o.status === 'delivered');

  const dailyCut = useMemo(() => {
    const sales = deliveredOrders.reduce((s, o) => s + o.subtotal, 0);
    const commission = deliveredOrders.reduce((s, o) => s + o.breakdown.restaurantCommission, 0);
    const efectivo = deliveredOrders
      .filter((o) => o.paymentMethod === 'efectivo' || o.paymentMethod === 'contraentrega')
      .reduce((s, o) => s + o.subtotal, 0);
    const nequi = deliveredOrders.filter((o) => o.paymentMethod === 'nequi').reduce((s, o) => s + o.subtotal, 0);
    const transfer = deliveredOrders
      .filter((o) => o.paymentMethod === 'transferencia')
      .reduce((s, o) => s + o.subtotal, 0);
    return { count: deliveredOrders.length, sales, commission, net: sales - commission, efectivo, nequi, transfer };
  }, [deliveredOrders]);

  if (!restaurant) {
    return (
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
        No hay restaurantes registrados en {company.name}.
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-24">
      {/* Header Control Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FF4D2D]/10 text-[#FF4D2D]">
            <ChefHat className="h-6 w-6" />
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Panel de restaurante · {company.name}</div>
            {lockedEntityId ? (
              <div className="mt-0.5 text-lg font-extrabold text-slate-900 dark:text-white">{restaurant.name}</div>
            ) : (
              <select
                value={restaurant.id}
                onChange={(e) => setSelectedRestId(e.target.value)}
                className="mt-0.5 bg-transparent text-lg font-extrabold text-slate-900 dark:text-white outline-none"
              >
                {restaurants.map((r) => (
                  <option key={r.id} value={r.id} className="text-slate-900">
                    {r.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => triggerOrderAlarm({ urgent: false })}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100"
          >
            <Bell className="h-3.5 w-3.5 text-[#FF4D2D]" />
            <span>Probar alarma</span>
          </button>
          <button
            onClick={() => {
              if (!alarmMuted) stopOrderAlarm();
              setAlarmMuted((m) => !m);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold"
          >
            {alarmMuted ? <VolumeX className="h-4 w-4 text-red-500" /> : <Volume2 className="h-4 w-4 text-emerald-500" />}
            <span>{alarmMuted ? 'Silencio' : 'Alarma activa'}</span>
          </button>
        </div>
      </div>

      {/* Daily Cut KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500">Pedidos entregados hoy</div>
          <div className="mt-1 font-mono-num text-2xl font-extrabold">{dailyCut.count}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500">Ventas brutas</div>
          <div className="mt-1 font-mono-num text-2xl font-extrabold">{formatCOPShort(dailyCut.sales)}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500">Comisión ({company.pricing.restaurantCommissionPercent}%)</div>
          <div className="mt-1 font-mono-num text-2xl font-extrabold text-amber-600 dark:text-amber-400">
            {formatCOPShort(dailyCut.commission)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs text-slate-500">Neto restaurante</div>
          <div className="mt-1 font-mono-num text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
            {formatCOPShort(dailyCut.net)}
          </div>
        </div>
      </div>

      {/* Pending New Orders */}
      {pendingOrders.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-base font-extrabold text-red-600 dark:text-red-400 flex items-center gap-2">
            <Bell className="h-4 w-4 animate-bounce" />
            <span>Pedidos nuevos por aceptar ({pendingOrders.length})</span>
          </h2>
          {pendingOrders.map((ord) => {
            const prep = prepChoice[ord.id] || restaurant.avgPrepMinutes;
            return (
              <div
                key={ord.id}
                className="rounded-3xl border-2 border-[#FF4D2D] bg-[#FF4D2D]/5 dark:bg-[#FF4D2D]/10 p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-mono-num text-base font-extrabold text-slate-900 dark:text-white">
                      {ord.orderCode} · {ord.customerName}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      Pago: {ord.paymentMethod}
                      {ord.paymentDetails?.transferBank ? ` (${ord.paymentDetails.transferBank})` : ''}
                      {ord.paymentDetails?.transferRef ? ` · Ref ${ord.paymentDetails.transferRef}` : ''}
                      {ord.paymentDetails?.cashChangeNeeded
                        ? ` · Billete ${formatCOPShort(ord.paymentDetails.cashBillAmount || 0)} (vueltas ${formatCOPShort(ord.paymentDetails.cashChangeNeeded)})`
                        : ''}
                      {' '}· {ord.customerAddress}
                    </div>
                  </div>
                  <div className="font-mono-num text-lg font-extrabold text-[#FF4D2D]">
                    {formatCOPShort(ord.subtotal)}
                  </div>
                </div>
                <ul className="space-y-1 text-sm text-slate-800 dark:text-slate-200">
                  {ord.items.map((it) => (
                    <li key={it.menuItemId}>
                      {it.quantity}× {it.name}
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2 text-xs">
                    <Clock className="h-4 w-4 text-slate-500" />
                    <select
                      value={prep}
                      onChange={(e) => setPrepChoice((p) => ({ ...p, [ord.id]: Number(e.target.value) }))}
                      className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-semibold"
                    >
                      <option value={10}>10 min</option>
                      <option value={15}>15 min</option>
                      <option value={20}>20 min</option>
                      <option value={30}>30 min</option>
                    </select>
                  </div>
                  <button
                    onClick={async () => {
                      stopOrderAlarm();
                      await onOrderAction(ord.id, { action: 'restaurant_accept', prepMinutes: prep });
                    }}
                    className="flex-1 sm:flex-none rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 transition"
                  >
                    Aceptar y cocinar
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Active Orders & Pickup Codes */}
      <div className="space-y-3">
        <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
          Pedidos en cocina y despacho ({activeOrders.length})
        </h2>
        {activeOrders.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center text-sm text-slate-500">
            No tienes pedidos en curso en este momento.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {activeOrders.map((ord) => (
              <div
                key={ord.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-mono-num font-extrabold text-slate-900 dark:text-white">{ord.orderCode}</div>
                    <div className="text-xs text-slate-500">
                      {ord.status} · Domi: {ord.assignedCourierName || 'Buscando más cercano'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-3 py-1.5 text-center">
                    <div className="text-[10px] opacity-75">Cód. recogida</div>
                    <div className="font-mono-num text-base font-extrabold tracking-widest">{ord.pickupCode}</div>
                  </div>
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  {ord.items.map((it) => `${it.quantity}× ${it.name}`).join(', ')}
                </div>
                <div className="flex flex-wrap gap-2">
                  {ord.status === 'preparing' && (
                    <button
                      onClick={() => onOrderAction(ord.id, { action: 'restaurant_ready' })}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF4D2D] px-4 py-2 text-xs font-bold text-white"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Marcar listo</span>
                    </button>
                  )}
                  <button
                    onClick={() => setChatOrder(ord)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 px-4 py-2 text-xs font-semibold"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>Minichat y llamada</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Corte Diario Breakdown */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">Resumen corte diario por método de pago</h3>
        <div className="grid grid-cols-3 gap-4 text-sm">
          <div>
            <div className="text-xs text-slate-500">Efectivo / Contraentrega</div>
            <div className="font-mono-num font-bold mt-0.5">{formatCOPShort(dailyCut.efectivo)}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Nequi</div>
            <div className="font-mono-num font-bold mt-0.5">{formatCOPShort(dailyCut.nequi)}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Transferencia</div>
            <div className="font-mono-num font-bold mt-0.5">{formatCOPShort(dailyCut.transfer)}</div>
          </div>
        </div>
      </div>

      {chatOrder && (
        <InAppComms
          orderId={chatOrder.id}
          orderCode={chatOrder.orderCode}
          currentRole="restaurante"
          currentName={restaurant.name}
          counterpartyLabel={chatOrder.assignedCourierName || chatOrder.customerName}
          messages={chatOrder.messages}
          onSendMessage={onSendMessage}
          onClose={() => setChatOrder(null)}
        />
      )}
    </div>
  );
};
