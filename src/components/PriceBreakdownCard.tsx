import React from 'react';
import { AlertTriangle, CheckCircle2, Route } from 'lucide-react';
import type { PriceBreakdown } from '../lib/types';
import { formatCOPShort } from '../lib/pricing';

interface PriceBreakdownCardProps {
  breakdown: PriceBreakdown;
  currency?: string;
  tipAmount?: number;
  compact?: boolean;
}

const SECTOR_LABELS: Record<PriceBreakdown['sectorApplied'], string> = {
  same: 'Mismo sector',
  near: 'Sector cercano',
  far: 'Sector lejano',
  outside: 'Fuera de sector',
};

export const PriceBreakdownCard: React.FC<PriceBreakdownCardProps> = ({
  breakdown,
  currency = 'COP',
  tipAmount = 0,
  compact = false,
}) => {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white/80 p-4 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/80">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
          <Route className="h-4 w-4 text-[#FF4D2D]" />
          <span>Desglose de tarifa real</span>
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {breakdown.usedOsrm ? 'Ruta calles OSRM' : 'Ruta vial estimada'}
        </span>
      </div>

      <div className="mt-3 space-y-2 text-sm">
        <div className="flex items-center justify-between">
          <span className="text-slate-600 dark:text-slate-400">
            Recogida → Entrega ({breakdown.pickupToDropKm} km)
          </span>
          <span className="font-mono-num font-medium text-slate-900 dark:text-slate-100">
            {formatCOPShort(breakdown.baseTripPrice)}
          </span>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-slate-600 dark:text-slate-400">
            Regreso vacío a oficina ({breakdown.returnToBaseKm} km)
          </span>
          <span className="font-mono-num font-medium text-slate-900 dark:text-slate-100">
            {formatCOPShort(breakdown.returnEmptyCost)}
          </span>
        </div>

        <div className="flex items-center justify-between pt-1 border-t border-dashed border-slate-200 dark:border-slate-800">
          <span className="text-slate-600 dark:text-slate-400">Subtotal ruta + regreso</span>
          <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
            {formatCOPShort(breakdown.calculatedRoutePrice)}
          </span>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-slate-600 dark:text-slate-400">
            Mínimo sector · {SECTOR_LABELS[breakdown.sectorApplied]} ({breakdown.sectorName})
          </span>
          <span className="font-mono-num font-medium text-slate-700 dark:text-slate-300">
            {breakdown.sectorMinPrice > 0 ? formatCOPShort(breakdown.sectorMinPrice) : 'N/A'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 pt-1">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>
            Base aplicada (siempre el MAYOR):{' '}
            <strong>
              {breakdown.winnerBasis === 'route_plus_return'
                ? 'Ruta real + regreso'
                : 'Mínimo del sector'}
            </strong>{' '}
            ({formatCOPShort(breakdown.rawBeforeSurcharges)})
          </span>
        </div>

        {breakdown.surcharges.length > 0 && (
          <div className="pt-2 space-y-1.5 border-t border-slate-100 dark:border-slate-800">
            {breakdown.surcharges.map((s) => (
              <div key={s.label} className="flex items-center justify-between text-amber-700 dark:text-amber-400">
                <span>
                  {s.label} (+{s.percent}%)
                </span>
                <span className="font-mono-num font-medium">+{formatCOPShort(s.amount)}</span>
              </div>
            ))}
          </div>
        )}

        {breakdown.antiErrorCorrected && breakdown.antiErrorNote && (
          <div className="flex items-start gap-2 rounded-xl bg-amber-50 p-2.5 text-xs text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{breakdown.antiErrorNote}</span>
          </div>
        )}

        {tipAmount > 0 && (
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
            <span>Propina para el domiciliario</span>
            <span className="font-mono-num font-medium">+{formatCOPShort(tipAmount)}</span>
          </div>
        )}

        <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-700">
          <span className="text-sm font-bold text-slate-900 dark:text-white">
            Total domicilio (redondeado a {breakdown.roundingUnit})
          </span>
          <span className="font-mono-num text-lg font-extrabold text-[#FF4D2D]">
            {formatCOPShort(breakdown.finalDeliveryFee + tipAmount)} {currency}
          </span>
        </div>

        {!compact && (
          <div className="grid grid-cols-3 gap-2 pt-2 text-center text-xs border-t border-slate-100 dark:border-slate-800">
            <div>
              <div className="text-slate-500 dark:text-slate-400">Domi</div>
              <div className="font-mono-num font-semibold text-emerald-600 dark:text-emerald-400">
                {formatCOPShort(breakdown.courierShare + tipAmount)}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Empresa</div>
              <div className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                {formatCOPShort(breakdown.companyShare)}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Com. Rest.</div>
              <div className="font-mono-num font-semibold text-slate-700 dark:text-slate-300">
                {formatCOPShort(breakdown.restaurantCommission)}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
