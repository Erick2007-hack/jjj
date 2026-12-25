import React, { useState, useEffect, useRef } from 'react';
import { Phone, PhoneOff, Send, ShieldCheck, X, MessageCircle, Mic, MicOff } from 'lucide-react';
import type { ChatMessage, UserRole } from '../lib/types';

interface InAppCommsProps {
  orderId: string;
  orderCode: string;
  currentRole: UserRole;
  currentName: string;
  counterpartyLabel: string;
  messages: ChatMessage[];
  onSendMessage: (orderId: string, text: string) => Promise<void>;
  releasedPhone?: string | null;
  onClose: () => void;
}

export const InAppComms: React.FC<InAppCommsProps> = ({
  orderId,
  orderCode,
  currentRole,
  counterpartyLabel,
  messages,
  onSendMessage,
  releasedPhone,
  onClose,
}) => {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [inCall, setInCall] = useState(false);
  const [muted, setMuted] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    if (!inCall) {
      setCallSeconds(0);
      return;
    }
    const id = window.setInterval(() => setCallSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [inCall]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean || sending) return;
    setSending(true);
    try {
      await onSendMessage(orderId, clean);
      setText('');
    } finally {
      setSending(false);
    }
  };

  const mins = String(Math.floor(callSeconds / 60)).padStart(2, '0');
  const secs = String(callSeconds % 60).padStart(2, '0');

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4 backdrop-blur-sm">
      <div className="flex w-full max-w-md flex-col h-[78vh] sm:h-[560px] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <MessageCircle className="h-4 w-4 text-[#FF4D2D]" />
              <span className="font-semibold text-sm text-slate-900 dark:text-white">
                {counterpartyLabel}
              </span>
            </div>
            <div className="flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="h-3 w-3" />
              <span>Pedido {orderCode} · Número protegido</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setInCall((v) => !v)}
              className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl transition ${
                inCall
                  ? 'bg-red-500 text-white hover:bg-red-600'
                  : 'bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300'
              }`}
              title="Llamada dentro de la app"
            >
              {inCall ? <PhoneOff className="h-4 w-4" /> : <Phone className="h-4 w-4" />}
            </button>
            <button
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {releasedPhone && releasedPhone !== 'OCULTO' && (
          <div className="bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2 text-xs text-emerald-800 dark:text-emerald-300 border-b border-emerald-200/60 dark:border-emerald-900/60">
            Contacto autorizado por el domiciliario: <strong className="font-mono-num">{releasedPhone}</strong>
          </div>
        )}

        {inCall && (
          <div className="flex items-center justify-between bg-slate-900 text-white px-4 py-3">
            <div>
              <div className="text-xs text-slate-300">Llamada cifrada en la app</div>
              <div className="font-mono-num text-sm font-semibold">{counterpartyLabel} · {mins}:{secs}</div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setMuted((m) => !m)}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20"
              >
                {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
              <button
                onClick={() => setInCall(false)}
                className="px-3 py-1.5 rounded-xl bg-red-500 text-xs font-semibold hover:bg-red-600"
              >
                Colgar
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-slate-50/70 dark:bg-slate-950/40">
          {messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400">
              <MessageCircle className="h-8 w-8 mb-2 opacity-40" />
              <p>Escribe aquí sin compartir tu número celular.</p>
              <p className="mt-1 opacity-75">Los teléfonos se ocultan automáticamente por seguridad.</p>
            </div>
          ) : (
            messages.map((m) => {
              const mine = m.senderRole === currentRole;
              return (
                <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                  <span className="text-[10px] text-slate-500 mb-0.5 px-1">
                    {m.senderName} · {m.senderRole}
                  </span>
                  <div
                    className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-sm leading-snug ${
                      mine
                        ? 'bg-[#FF4D2D] text-white rounded-br-sm'
                        : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700 rounded-bl-sm'
                    }`}
                  >
                    {m.text}
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        <form onSubmit={handleSend} className="flex items-center gap-2 p-3 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900">
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Escribe un mensaje..."
            className="flex-1 rounded-xl bg-slate-100 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#FF4D2D]/40"
          />
          <button
            type="submit"
            disabled={sending || !text.trim()}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#FF4D2D] text-white hover:bg-[#e54022] disabled:opacity-40 transition"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
