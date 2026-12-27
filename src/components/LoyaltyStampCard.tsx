import React from 'react';
import { Award, Check, Gift } from 'lucide-react';
import type { LoyaltyCard } from '../lib/types';
import { formatCOPShort } from '../lib/pricing';

interface LoyaltyStampCardProps {
  restaurantName: string;
  card?: LoyaltyCard | null;
  primaryColor?: string;
  compact?: boolean;
}

export const LoyaltyStampCard: React.FC<LoyaltyStampCardProps> = ({
  restaurantName,
  card,
  primaryColor = '#FF4D2D',
  compact = false,
}) => {
  const count = card?.rewardReady ? 15 : card?.completedCount || 0;
  const remaining = Math.max(0, 15 - count);
  const pct = Math.min(100, Math.round((count / 15) * 100));

  return (
    <div
      className={`rounded-2xl border ${
        card?.rewardReady
          ? 'border-emerald-400 bg-emerald-50/80 dark:border-emerald-700 dark:bg-emerald-950/30'
          : 'border-slate-200 dark:border-slate-800 bg-gradient-to-br from-slate-50 to-white dark:from-slate-900 dark:to-slate-950'
      } ${compact ? 'p-3' : 'p-4'} space-y-2.5`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white"
            style={{ backgroundColor: card?.rewardReady ? '#10B981' : primaryColor }}
          >
            {card?.rewardReady ? <Gift className="h-4 w-4" /> : <Award className="h-4 w-4" />}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
              Tarjetero 15 pedidos · {restaurantName}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {card?.rewardReady
                ? `¡Premio listo! 50% de descuento / saldo (${formatCOPShort(card.rewardCredit)})`
                : `Te faltan ${remaining} para desbloquear 50% en tu próximo pedido`}
            </div>
          </div>
        </div>
        <div className="font-mono-num text-sm font-extrabold text-slate-900 dark:text-white shrink-0">
          {count}/15
        </div>
      </div>

      {/* 15 visual stamps grid */}
      <div className="grid grid-cols-5 sm:grid-cols-[repeat(15,minmax(0,1fr))] gap-1.5">
        {Array.from({ length: 15 }).map((_, idx) => {
          const stamped = idx < count;
          const isFinal = idx === 14;
          return (
            <div
              key={idx}
              className={`h-7 rounded-lg flex items-center justify-center text-[10px] font-extrabold transition ${
                stamped
                  ? 'text-white shadow-xs'
                  : isFinal
                  ? 'border border-dashed border-amber-400 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
                  : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-400'
              }`}
              style={stamped ? { backgroundColor: card?.rewardReady || isFinal ? '#10B981' : primaryColor } : undefined}
              title={isFinal ? 'Pedido 15: 50% de descuento' : `Sello ${idx + 1}`}
            >
              {stamped ? <Check className="h-3.5 w-3.5 stroke-[3]" /> : isFinal ? '50%' : idx + 1}
            </div>
          );
        })}
      </div>

      {!compact && (
        <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
          <div className="h-1.5 flex-1 mr-3 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: `${pct}%`, backgroundColor: card?.rewardReady ? '#10B981' : primaryColor }}
            />
          </div>
          <span className="font-mono-num shrink-0">
            {card?.redeemedCount ? `Canjeados: ${card.redeemedCount}` : 'Válido solo en este restaurante'}
          </span>
        </div>
      )}
    </div>
  );
};
