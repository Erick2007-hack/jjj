import React, { useEffect, useState } from 'react';
import { Bell, BellRing, CheckCircle2, Smartphone, Volume2, VolumeX, X } from 'lucide-react';
import {
  disableBackgroundGuard,
  enableBackgroundGuard,
  loadAlertSettings,
  saveAlertSettings,
  showBackgroundOrderNotification,
  stopOrderAlarm,
  triggerOrderAlarm,
  unlockAudioForBackground,
  type AlertSettings,
  type RingtoneId,
} from '../lib/alerts';
import { requestPushPermission } from '../lib/firebase';

interface AlertsControlModalProps {
  onClose: () => void;
}

const TONE_OPTIONS: { id: RingtoneId; label: string; desc: string }[] = [
  { id: 'siren', label: 'Sirena fuerte', desc: 'Alternada tipo Rappi / DiDi' },
  { id: 'bell', label: 'Campana cocina', desc: 'Aguda repetida para locales' },
  { id: 'long', label: 'Alerta larga', desc: 'Tono continuo de 5 segundos' },
];

export const AlertsControlModal: React.FC<AlertsControlModalProps> = ({ onClose }) => {
  const [settings, setSettings] = useState<AlertSettings>(() => loadAlertSettings());
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  const [countdown, setCountdown] = useState<number | null>(null);

  useEffect(() => {
    saveAlertSettings(settings);
    if (settings.backgroundGuard) enableBackgroundGuard();
    else disableBackgroundGuard();
  }, [settings]);

  const handleEnable = async () => {
    unlockAudioForBackground();
    const res = await requestPushPermission();
    setPermission(res);
    if (settings.backgroundGuard) await enableBackgroundGuard();
    if (res === 'granted') {
      showBackgroundOrderNotification(
        'DomiYa — Alertas activas',
        'Recibirás notificaciones con tono largo y vibración incluso en segundo plano.',
        { urgent: false }
      );
    }
  };

  const handleDelayedTest = () => {
    unlockAudioForBackground();
    setCountdown(3);
    const interval = window.setInterval(() => {
      setCountdown((prev) => {
        if (prev === null || prev <= 1) {
          window.clearInterval(interval);
          triggerOrderAlarm({ repeat: true, urgent: true });
          showBackgroundOrderNotification(
            'PRUEBA 2° PLANO · Nuevo Pedido #TEST',
            'Tono largo y vibración funcionando. Pulsa Silenciar para detener.',
            { urgent: true, tag: 'domiya-test-alert' }
          );
          return null;
        }
        return prev - 1;
      });
    }, 1000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 p-0 sm:p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BellRing className="h-5 w-5 text-[#FF4D2D]" />
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              Alertas, tonos largos y vibración
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Permission Status */}
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 text-xs">
          <div className="flex items-center gap-2">
            <CheckCircle2
              className={`h-4 w-4 ${permission === 'granted' ? 'text-emerald-500' : 'text-amber-500'}`}
            />
            <div>
              <div className="font-bold text-slate-900 dark:text-white">
                {permission === 'granted'
                  ? 'Notificaciones 2° plano activas'
                  : permission === 'denied'
                  ? 'Bloqueadas en el navegador'
                  : 'Pendiente activar permiso'}
              </div>
              <div className="text-[11px] text-slate-500">Funciona al minimizar la app</div>
            </div>
          </div>
          {permission !== 'granted' && permission !== 'unsupported' && (
            <button
              onClick={handleEnable}
              className="rounded-lg bg-[#FF4D2D] text-white px-3 py-1.5 font-bold hover:bg-[#e54022]"
            >
              Activar
            </button>
          )}
        </div>

        {/* Ringtone Selector */}
        <div className="space-y-1.5">
          <div className="text-xs font-bold text-slate-700 dark:text-slate-300">Tono de alarma</div>
          <div className="grid grid-cols-3 gap-2">
            {TONE_OPTIONS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSettings((prev) => ({ ...prev, tone: t.id }));
                  triggerOrderAlarm({ repeat: false, urgent: true, tone: t.id });
                }}
                className={`rounded-xl border p-2.5 text-left transition ${
                  settings.tone === t.id
                    ? 'border-[#FF4D2D] bg-[#FF4D2D]/10'
                    : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                }`}
              >
                <div className="text-xs font-bold text-slate-900 dark:text-white">{t.label}</div>
                <div className="text-[10px] text-slate-500 mt-0.5 leading-tight">{t.desc}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Volume & Repeat Duration */}
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="space-y-1">
            <label className="font-semibold text-slate-600 dark:text-slate-400 flex items-center justify-between">
              <span>Volumen</span>
              <span className="font-mono-num">{Math.round(settings.volume * 100)}%</span>
            </label>
            <input
              type="range"
              min="0.2"
              max="1"
              step="0.05"
              value={settings.volume}
              onChange={(e) => setSettings((prev) => ({ ...prev, volume: Number(e.target.value) }))}
              className="w-full accent-[#FF4D2D]"
            />
          </div>
          <div className="space-y-1">
            <label className="font-semibold text-slate-600 dark:text-slate-400">Duración del tono</label>
            <select
              value={settings.durationSeconds}
              onChange={(e) =>
                setSettings((prev) => ({ ...prev, durationSeconds: Number(e.target.value) as 10 | 30 | 0 }))
              }
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 font-semibold"
            >
              <option value={10}>10 segundos</option>
              <option value={30}>30 segundos</option>
              <option value={0}>Hasta silenciar</option>
            </select>
          </div>
        </div>

        {/* Toggles */}
        <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <label className="flex items-center justify-between cursor-pointer">
            <span className="flex items-center gap-2 font-medium">
              <Smartphone className="h-4 w-4 text-emerald-500" />
              Vibración fuerte repetida
            </span>
            <input
              type="checkbox"
              checked={settings.vibration}
              onChange={(e) => setSettings((prev) => ({ ...prev, vibration: e.target.checked }))}
              className="h-4 w-4 accent-[#FF4D2D]"
            />
          </label>
          <label className="flex items-center justify-between cursor-pointer">
            <span className="flex items-center gap-2 font-medium">
              <Bell className="h-4 w-4 text-[#FF4D2D]" />
              Mantener activo en 2° plano (Wake Lock)
            </span>
            <input
              type="checkbox"
              checked={settings.backgroundGuard}
              onChange={(e) => setSettings((prev) => ({ ...prev, backgroundGuard: e.target.checked }))}
              className="h-4 w-4 accent-[#FF4D2D]"
            />
          </label>
        </div>

        {/* Actions */}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={handleDelayedTest}
            disabled={countdown !== null}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 py-2.5 text-xs font-bold hover:opacity-90 disabled:opacity-60"
          >
            <Volume2 className="h-4 w-4" />
            <span>{countdown !== null ? `Sonando en ${countdown}s...` : 'Probar (3s)'}</span>
          </button>
          <button
            type="button"
            onClick={stopOrderAlarm}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <VolumeX className="h-4 w-4" />
            <span>Silenciar</span>
          </button>
        </div>
      </div>
    </div>
  );
};
