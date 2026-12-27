import React, { useMemo, useRef, useState } from 'react';
import {
  Award,
  Bell,
  Camera,
  CheckCircle2,
  ChefHat,
  Clock,
  Download,
  MessageCircle,
  Mic,
  Pencil,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { Company, DeliveryOrder, LoyaltyCard, MenuItem, Restaurant } from '../lib/types';
import { formatCOPShort } from '../lib/pricing';
import { stopOrderAlarm, triggerOrderAlarm } from '../lib/alerts';
import { InAppComms } from './InAppComms';
import { LoyaltyStampCard } from './LoyaltyStampCard';

interface AiDraftItem {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  selected: boolean;
}

interface RestauranteViewProps {
  company: Company;
  restaurants: Restaurant[];
  orders: DeliveryOrder[];
  loyaltyCards: LoyaltyCard[];
  aiMenuEnabled: boolean;
  lockedEntityId?: string;
  onOrderAction: (orderId: string, body: Record<string, unknown>) => Promise<void>;
  onSendMessage: (orderId: string, text: string) => Promise<void>;
  onUpdateRestaurant: (restaurantId: string, body: Record<string, unknown>) => Promise<void>;
  onAddMenuItem: (restaurantId: string, body: Record<string, unknown>) => Promise<void>;
  onUpdateMenuItem: (restaurantId: string, itemId: string, body: Record<string, unknown>) => Promise<void>;
  onDeleteMenuItem: (restaurantId: string, itemId: string) => Promise<void>;
  onGenerateAiMenu: (
    restaurantId: string,
    body: {
      images: { mimeType: string; base64Data: string }[];
      audio?: { mimeType: string; base64Data: string } | null;
      notes?: string;
    }
  ) => Promise<{ items: { name: string; description: string; price: number; category: string }[] }>;
}

async function compressImageToDataUrl(file: File, maxDim = 1024, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Imagen no válida.'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Error procesando imagen.'));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer el audio.'));
    reader.onload = () => {
      const res = String(reader.result || '');
      const comma = res.indexOf(',');
      resolve(comma !== -1 ? res.slice(comma + 1) : res);
    };
    reader.readAsDataURL(blob);
  });
}

export const RestauranteView: React.FC<RestauranteViewProps> = ({
  company,
  restaurants,
  orders,
  loyaltyCards,
  aiMenuEnabled,
  lockedEntityId,
  onOrderAction,
  onSendMessage,
  onUpdateRestaurant,
  onAddMenuItem,
  onUpdateMenuItem,
  onDeleteMenuItem,
  onGenerateAiMenu,
}) => {
  const [tab, setTab] = useState<'pedidos' | 'menu' | 'ia' | 'tarjetero' | 'corte'>('pedidos');
  const [selectedRestId, setSelectedRestId] = useState<string>(lockedEntityId || restaurants[0]?.id || '');
  const [prepChoice, setPrepChoice] = useState<Record<string, number>>({});
  const [chatOrder, setChatOrder] = useState<DeliveryOrder | null>(null);
  const [alarmMuted, setAlarmMuted] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Manual menu editor state
  const [mName, setMName] = useState('');
  const [mDesc, setMDesc] = useState('');
  const [mPrice, setMPrice] = useState('');
  const [mCat, setMCat] = useState('Fuertes');
  const [mImage, setMImage] = useState<string | undefined>(undefined);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);

  // Experimental AI menu state (3 photos + optional audio)
  const [aiPhotos, setAiPhotos] = useState<{ dataUrl: string; mimeType: string }[]>([]);
  const [aiAudio, setAiAudio] = useState<{ mimeType: string; base64Data: string; label: string } | null>(null);
  const [aiNotes, setAiNotes] = useState('');
  const [recording, setRecording] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiDrafts, setAiDrafts] = useState<AiDraftItem[]>([]);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const effectiveRestId = lockedEntityId || selectedRestId;
  const restaurant = restaurants.find((r) => r.id === effectiveRestId) || restaurants[0];

  const notify = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    if (type === 'ok') setTimeout(() => setFeedback(null), 3500);
  };

  const myOrders = useMemo(
    () => orders.filter((o) => o.companyId === company.id && (!restaurant || o.restaurantId === restaurant.id)),
    [orders, company.id, restaurant]
  );

  const myLoyaltyCards = useMemo(
    () =>
      loyaltyCards
        .filter((c) => c.companyId === company.id && restaurant && c.restaurantId === restaurant.id)
        .sort((a, b) => Number(b.rewardReady) - Number(a.rewardReady) || b.completedCount - a.completedCount),
    [loyaltyCards, company.id, restaurant]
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
    const loyaltyDiscounts = deliveredOrders.reduce((s, o) => s + (o.loyaltyDiscountAmount || 0), 0);
    return {
      count: deliveredOrders.length,
      sales,
      commission,
      net: Math.max(0, sales - commission - loyaltyDiscounts),
      efectivo,
      nequi,
      transfer,
      loyaltyDiscounts,
    };
  }, [deliveredOrders]);

  if (!restaurant) {
    return (
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
        No hay restaurantes registrados en {company.name}.
      </div>
    );
  }

  const handleSaveManualItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const numPrice = Number(mPrice);
    if (!mName.trim() || !Number.isFinite(numPrice) || numPrice < 500) {
      notify('err', 'Ingresa nombre y precio mínimo de $500 COP.');
      return;
    }
    try {
      if (editingItem) {
        await onUpdateMenuItem(restaurant.id, editingItem.id, {
          name: mName.trim(),
          description: mDesc.trim(),
          price: numPrice,
          category: mCat.trim() || 'Especiales',
        });
        notify('ok', `Plato "${mName.trim()}" actualizado.`);
      } else {
        await onAddMenuItem(restaurant.id, {
          name: mName.trim(),
          description: mDesc.trim(),
          price: numPrice,
          category: mCat.trim() || 'Especiales',
          image: mImage,
          available: true,
        });
        notify('ok', `Plato "${mName.trim()}" agregado al menú en vivo.`);
      }
      setMName('');
      setMDesc('');
      setMPrice('');
      setMCat('Fuertes');
      setMImage(undefined);
      setEditingItem(null);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'No se pudo guardar el plato.');
    }
  };

  const handlePickAiPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, Math.max(0, 3 - aiPhotos.length));
    if (files.length === 0) return;
    try {
      const processed: { dataUrl: string; mimeType: string }[] = [];
      for (const f of files) {
        const dataUrl = await compressImageToDataUrl(f, 1024, 0.78);
        processed.push({ dataUrl, mimeType: 'image/jpeg' });
      }
      setAiPhotos((prev) => [...prev, ...processed].slice(0, 3));
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Error cargando fotos.');
    }
    e.target.value = '';
  };

  const startRecording = async () => {
    setFeedback(null);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        notify('err', 'Tu navegador no soporta grabación de audio. Puedes subir un archivo de audio.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : 'audio/mp4';
      const mr = new MediaRecorder(stream, { mimeType: preferredMime });
      chunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const cleanMime = preferredMime.split(';')[0];
        const blob = new Blob(chunksRef.current, { type: cleanMime });
        const base64Data = await blobToBase64(blob);
        setAiAudio({
          mimeType: cleanMime,
          base64Data,
          label: `Nota de voz (${Math.max(1, Math.round(blob.size / 1024))} KB)`,
        });
      };
      recorderRef.current = mr;
      mr.start();
      setRecording(true);
    } catch {
      notify('err', 'No pudimos acceder al micrófono. Revisa el permiso o sube un archivo de audio.');
    }
  };

  const stopRecording = () => {
    recorderRef.current?.stop();
    setRecording(false);
  };

  const handleUploadAudioFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) {
      notify('err', 'El audio debe pesar menos de 6 MB.');
      return;
    }
    const base64Data = await blobToBase64(file);
    setAiAudio({
      mimeType: (file.type || 'audio/mpeg').split(';')[0],
      base64Data,
      label: file.name,
    });
    e.target.value = '';
  };

  const handleRunAiMenu = async () => {
    if (aiPhotos.length === 0 && !aiAudio && !aiNotes.trim()) {
      notify('err', 'Sube al menos 1 foto (máx. 3), graba un audio o escribe notas de tus platos.');
      return;
    }
    setAiLoading(true);
    setFeedback(null);
    try {
      const res = await onGenerateAiMenu(restaurant.id, {
        images: aiPhotos.map((p) => ({ mimeType: p.mimeType, base64Data: p.dataUrl.split(',')[1] || p.dataUrl })),
        audio: aiAudio ? { mimeType: aiAudio.mimeType, base64Data: aiAudio.base64Data } : null,
        notes: aiNotes.trim() || undefined,
      });
      setAiDrafts(
        (res.items || []).map((it, idx) => ({
          ...it,
          id: `draft-${Date.now()}-${idx}`,
          selected: true,
        }))
      );
      notify('ok', `La IA creó ${res.items.length} platos. Revisa precios y agrégalos a tu menú.`);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'No se pudo generar el menú con IA.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleCommitAiDrafts = async () => {
    const chosen = aiDrafts.filter((d) => d.selected && d.name.trim());
    if (chosen.length === 0) return;
    try {
      for (const item of chosen) {
        await onAddMenuItem(restaurant.id, {
          name: item.name.trim(),
          description: item.description.trim(),
          price: Math.max(500, Number(item.price) || 15000),
          category: item.category.trim() || 'Especiales',
          available: true,
        });
      }
      setAiDrafts([]);
      setAiPhotos([]);
      setAiAudio(null);
      setAiNotes('');
      setTab('menu');
      notify('ok', `${chosen.length} platos añadidos al menú en vivo.`);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Error guardando platos en el menú.');
    }
  };

  const exportDailyCutCsv = () => {
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const header = ['Codigo', 'Cliente', 'Metodo', 'Subtotal COP', 'Desc. Tarjetero', 'Comision COP', 'Fecha'];
    const rows = deliveredOrders.map((o) =>
      [
        o.orderCode,
        o.customerName,
        o.paymentMethod,
        o.subtotal,
        o.loyaltyDiscountAmount || 0,
        o.breakdown.restaurantCommission,
        new Date(o.updatedAt).toLocaleString('es-CO'),
      ]
        .map(esc)
        .join(',')
    );
    const csv = '\uFEFF' + [header.map(esc).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `corte-${restaurant.name.toLowerCase().replace(/\s+/g, '-')}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5 pb-24">
      {/* Header Control Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FF4D2D]/10 text-[#FF4D2D]">
            <ChefHat className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Restaurante · {company.name}
            </div>
            {lockedEntityId ? (
              <div className="text-lg font-extrabold text-slate-900 dark:text-white truncate">{restaurant.name}</div>
            ) : (
              <select
                value={restaurant.id}
                onChange={(e) => setSelectedRestId(e.target.value)}
                className="bg-transparent text-lg font-extrabold text-slate-900 dark:text-white outline-none"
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

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onUpdateRestaurant(restaurant.id, { isOpen: !restaurant.isOpen })}
            className={`rounded-xl px-3 py-2 text-xs font-bold transition ${
              restaurant.isOpen
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            {restaurant.isOpen ? 'Abierto' : 'Cerrado'}
          </button>
          <select
            value={restaurant.avgPrepMinutes}
            onChange={(e) => onUpdateRestaurant(restaurant.id, { avgPrepMinutes: Number(e.target.value) })}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-2 text-xs font-semibold"
            title="Tiempo promedio de preparación"
          >
            {[10, 15, 20, 25, 30, 40, 45].map((m) => (
              <option key={m} value={m}>{m} min</option>
            ))}
          </select>
          <button
            onClick={() => triggerOrderAlarm({ urgent: false })}
            className="inline-flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-semibold"
          >
            <Bell className="h-3.5 w-3.5 text-[#FF4D2D]" />
            <span>Probar</span>
          </button>
          <button
            onClick={() => {
              if (!alarmMuted) stopOrderAlarm();
              setAlarmMuted((m) => !m);
            }}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-xs font-semibold"
            title={alarmMuted ? 'Activar sonido' : 'Silenciar alarma'}
          >
            {alarmMuted ? <VolumeX className="h-4 w-4 text-red-500" /> : <Volume2 className="h-4 w-4 text-emerald-500" />}
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {(
          [
            ['pedidos', `Pedidos (${pendingOrders.length + activeOrders.length})`],
            ['menu', `Menú manual (${restaurant.menu.length})`],
            ...(aiMenuEnabled ? [['ia', 'Creador IA (Beta)'] as const] : []),
            ['tarjetero', `Tarjetero 15 (${myLoyaltyCards.length})`],
            ['corte', 'Corte diario'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition inline-flex items-center gap-1.5 ${
              tab === id
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800'
            }`}
          >
            {id === 'ia' && <Sparkles className="h-3.5 w-3.5 text-[#FF4D2D]" />}
            {id === 'tarjetero' && <Award className="h-3.5 w-3.5 text-amber-500" />}
            <span>{label}</span>
          </button>
        ))}
      </div>

      {feedback && (
        <div
          className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* PEDIDOS */}
      {tab === 'pedidos' && (
        <div className="space-y-5">
          {pendingOrders.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-sm font-extrabold text-red-600 dark:text-red-400 flex items-center gap-2">
                <Bell className="h-4 w-4 animate-bounce" />
                <span>Nuevos por aceptar ({pendingOrders.length})</span>
              </h2>
              {pendingOrders.map((ord) => {
                const prep = prepChoice[ord.id] || restaurant.avgPrepMinutes;
                return (
                  <div
                    key={ord.id}
                    className="rounded-3xl border-2 border-[#FF4D2D] bg-[#FF4D2D]/5 dark:bg-[#FF4D2D]/10 p-5 space-y-3"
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
                    {ord.customerNote && (
                      <div className="text-xs text-slate-600 dark:text-slate-300 bg-white/60 dark:bg-slate-900/60 rounded-xl px-3 py-1.5">
                        Nota: {ord.customerNote}
                      </div>
                    )}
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

          <div className="space-y-3">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              En cocina y despacho ({activeOrders.length})
            </h2>
            {activeOrders.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center text-xs text-slate-500">
                No tienes pedidos en curso en este momento.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {activeOrders.map((ord) => (
                  <div
                    key={ord.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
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
        </div>
      )}

      {/* MENÚ MANUAL (CRUD completo) */}
      {tab === 'menu' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handleSaveManualItem}
            className="lg:col-span-5 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                {editingItem ? 'Editar plato' : 'Nuevo plato o bebida'}
              </div>
              {editingItem && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingItem(null);
                    setMName('');
                    setMDesc('');
                    setMPrice('');
                  }}
                  className="text-xs text-slate-500 hover:text-slate-900 inline-flex items-center gap-1"
                >
                  <X className="h-3.5 w-3.5" /> Cancelar
                </button>
              )}
            </div>
            <div className="space-y-2.5 text-xs">
              <input
                value={mName}
                onChange={(e) => setMName(e.target.value)}
                required
                placeholder="Nombre del plato (ej. Bandeja Paisa)"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 outline-none"
              />
              <textarea
                rows={2}
                value={mDesc}
                onChange={(e) => setMDesc(e.target.value)}
                placeholder="Ingredientes / descripción corta"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  value={mPrice}
                  onChange={(e) => setMPrice(e.target.value)}
                  required
                  min={500}
                  step={100}
                  placeholder="Precio COP"
                  className="font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 outline-none"
                />
                <input
                  value={mCat}
                  onChange={(e) => setMCat(e.target.value)}
                  placeholder="Categoría"
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 outline-none"
                />
              </div>
              {!editingItem && (
                <label className="flex items-center justify-between gap-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 px-3 py-2 cursor-pointer hover:border-[#FF4D2D]">
                  <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                    <Camera className="h-3.5 w-3.5 text-[#FF4D2D]" />
                    <span>{mImage ? 'Foto cargada' : 'Foto opcional'}</span>
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const dataUrl = await compressImageToDataUrl(f, 800, 0.78);
                      setMImage(dataUrl);
                    }}
                  />
                </label>
              )}
            </div>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#FF4D2D] py-2.5 text-xs font-bold text-white hover:bg-[#e54022] transition"
            >
              <Plus className="h-4 w-4" />
              <span>{editingItem ? 'Guardar cambios' : 'Agregar al menú'}</span>
            </button>
          </form>

          <div className="lg:col-span-7 space-y-2.5">
            {restaurant.menu.map((item) => (
              <div
                key={item.id}
                className={`rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center justify-between gap-3 ${
                  !item.available ? 'opacity-60' : ''
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  {item.image && (
                    <img src={item.image} alt={item.name} className="h-12 w-12 rounded-xl object-cover shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 dark:text-white truncate">{item.name}</span>
                      <span className="text-[10px] text-slate-500">{item.category}</span>
                    </div>
                    <div className="text-xs text-slate-500 line-clamp-1">{item.description}</div>
                    <div className="mt-0.5 font-mono-num text-sm font-extrabold text-[#FF4D2D]">
                      {formatCOPShort(item.price)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onUpdateMenuItem(restaurant.id, item.id, { available: !item.available })}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                      item.available
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {item.available ? 'Activo' : 'Agotado'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingItem(item);
                      setMName(item.name);
                      setMDesc(item.description);
                      setMPrice(String(item.price));
                      setMCat(item.category);
                    }}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                    title="Editar"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteMenuItem(restaurant.id, item.id)}
                    className="rounded-lg p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                    title="Eliminar"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* CREADOR DE MENÚ CON IA (3 fotos + audio, activable/desactivable por Admin) */}
      {tab === 'ia' && aiMenuEnabled && (
        <div className="space-y-4">
          <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 text-sm font-extrabold text-slate-900 dark:text-white">
                  <Sparkles className="h-4 w-4 text-[#FF4D2D]" />
                  <span>Creador de menú con IA (Experimental)</span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Sube hasta 3 fotos de tu carta o platos y graba un audio contando precios o combos. La IA organiza tu menú en segundos.
                </p>
              </div>
            </div>

            {/* 3 Photo Slots */}
            <div className="grid grid-cols-3 gap-3">
              {aiPhotos.map((p, idx) => (
                <div key={idx} className="relative aspect-[4/3] rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700">
                  <img src={p.dataUrl} alt={`Foto ${idx + 1}`} className="h-full w-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setAiPhotos((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute top-1.5 right-1.5 rounded-full bg-slate-900/80 p-1 text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
              {aiPhotos.length < 3 && (
                <label className="aspect-[4/3] rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 flex flex-col items-center justify-center gap-1 text-xs text-slate-500 cursor-pointer hover:border-[#FF4D2D] transition">
                  <Camera className="h-5 w-5 text-[#FF4D2D]" />
                  <span>Foto {aiPhotos.length + 1}/3</span>
                  <input type="file" accept="image/*" multiple className="hidden" onChange={handlePickAiPhotos} />
                </label>
              )}
            </div>

            {/* Audio recorder / uploader */}
            <div className="flex flex-wrap items-center gap-2.5">
              {!recording ? (
                <button
                  type="button"
                  onClick={startRecording}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-3.5 py-2 text-xs font-bold"
                >
                  <Mic className="h-3.5 w-3.5" />
                  <span>Grabar nota de voz</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopRecording}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 text-white px-3.5 py-2 text-xs font-bold animate-pulse"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>Detener grabación</span>
                </button>
              )}

              <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                <span>Subir audio</span>
                <input type="file" accept="audio/*" className="hidden" onChange={handleUploadAudioFile} />
              </label>

              {aiAudio && (
                <div className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  <span>{aiAudio.label}</span>
                  <button type="button" onClick={() => setAiAudio(null)}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

            <textarea
              rows={2}
              value={aiNotes}
              onChange={(e) => setAiNotes(e.target.value)}
              placeholder="Notas opcionales: ej. 'Todos los combos traen gaseosa, la bandeja cuesta 28000'"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs outline-none"
            />

            <button
              type="button"
              onClick={handleRunAiMenu}
              disabled={aiLoading}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-2xl bg-[#FF4D2D] px-6 py-2.5 text-xs font-bold text-white hover:bg-[#e54022] transition disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              <span>{aiLoading ? 'Analizando fotos y audio...' : 'Generar borrador de menú'}</span>
            </button>
          </div>

          {aiDrafts.length > 0 && (
            <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-extrabold">
                  Borrador listo ({aiDrafts.filter((d) => d.selected).length} seleccionados)
                </div>
                <button
                  type="button"
                  onClick={handleCommitAiDrafts}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Agregar seleccionados al menú</span>
                </button>
              </div>
              <div className="space-y-2.5">
                {aiDrafts.map((d) => (
                  <div
                    key={d.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3 flex flex-wrap items-center gap-2.5 text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={d.selected}
                      onChange={(e) =>
                        setAiDrafts((prev) =>
                          prev.map((x) => (x.id === d.id ? { ...x, selected: e.target.checked } : x))
                        )
                      }
                      className="h-4 w-4 accent-[#FF4D2D]"
                    />
                    <input
                      value={d.name}
                      onChange={(e) =>
                        setAiDrafts((prev) => prev.map((x) => (x.id === d.id ? { ...x, name: e.target.value } : x)))
                      }
                      className="flex-1 min-w-[140px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-bold"
                    />
                    <input
                      value={d.category}
                      onChange={(e) =>
                        setAiDrafts((prev) => prev.map((x) => (x.id === d.id ? { ...x, category: e.target.value } : x)))
                      }
                      className="w-28 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
                    />
                    <input
                      type="number"
                      value={d.price}
                      onChange={(e) =>
                        setAiDrafts((prev) =>
                          prev.map((x) => (x.id === d.id ? { ...x, price: Number(e.target.value) } : x))
                        )
                      }
                      className="w-24 font-mono-num rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-right font-bold"
                    />
                    <input
                      value={d.description}
                      onChange={(e) =>
                        setAiDrafts((prev) =>
                          prev.map((x) => (x.id === d.id ? { ...x, description: e.target.value } : x))
                        )
                      }
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-600 dark:text-slate-300"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TARJETERO 15 PEDIDOS */}
      {tab === 'tarjetero' && (
        <div className="space-y-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Cada cliente acumula 1 sello por cada pedido completado en <strong>{restaurant.name}</strong>. Al llegar a 15 pedidos, desbloquea automáticamente un <strong>50% de descuento / saldo acumulado</strong> para su siguiente pedido.
          </div>
          {myLoyaltyCards.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-500">
              Aún no hay sellos registrados para este restaurante.
            </div>
          ) : (
            <div className="space-y-3">
              {myLoyaltyCards.map((card) => (
                <div key={card.id} className="space-y-1.5">
                  <LoyaltyStampCard
                    restaurantName={card.customerName}
                    card={card}
                    primaryColor={company.primaryColor}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* CORTE DIARIO */}
      {tab === 'corte' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={exportDailyCutCsv}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5 text-[#FF4D2D]" />
              <span>Exportar CSV</span>
            </button>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">Entregados</div>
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

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">Por método de pago</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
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
              <div>
                <div className="text-xs text-slate-500">Desc. Tarjetero 50%</div>
                <div className="font-mono-num font-bold mt-0.5 text-[#FF4D2D]">
                  -{formatCOPShort(dailyCut.loyaltyDiscounts)}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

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
