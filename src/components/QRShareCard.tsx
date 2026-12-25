import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, Share2 } from 'lucide-react';
import type { Company } from '../lib/types';

interface QRShareCardProps {
  company: Company;
}

export const QRShareCard: React.FC<QRShareCardProps> = ({ company }) => {
  const [qrUrl, setQrUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://domiya.vercel.app';
  const shareLink = `${origin}/${company.slug}`;

  useEffect(() => {
    QRCode.toDataURL(shareLink, {
      width: 320,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then(setQrUrl)
      .catch(() => {});
  }, [shareLink]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored
    }
  };

  const handleDownload = () => {
    if (!qrUrl) return;
    const a = document.createElement('a');
    a.href = qrUrl;
    a.download = `QR-${company.slug}.png`;
    a.click();
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: company.name,
          text: `Pide tus domicilios en ${company.name} sin instalar nada:`,
          url: shareLink,
        });
        return;
      } catch {
        // User cancelled
      }
    }
    handleCopy();
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col sm:flex-row items-center gap-5">
      <div className="shrink-0 rounded-2xl bg-white p-2.5 border border-slate-200 shadow-sm">
        {qrUrl ? (
          <img src={qrUrl} alt={`Código QR de ${company.name}`} className="h-32 w-32 rounded-lg object-contain" />
        ) : (
          <div className="h-32 w-32 rounded-lg bg-slate-100 animate-pulse" />
        )}
      </div>

      <div className="flex-1 min-w-0 text-center sm:text-left">
        <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Enlace único listo para Vercel</div>
        <div className="mt-1 text-base font-bold text-slate-900 dark:text-white truncate">{company.name}</div>
        <div className="mt-1 font-mono-num text-xs text-[#FF4D2D] break-all">{shareLink}</div>
        <div className="mt-4 flex flex-wrap justify-center sm:justify-start gap-2">
          <button
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700 transition"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copiado' : 'Copiar enlace'}</span>
          </button>
          <button
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white px-3.5 py-2 text-xs font-semibold text-white dark:text-slate-900 hover:opacity-90 transition"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Descargar QR</span>
          </button>
          <button
            onClick={handleShare}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
          >
            <Share2 className="h-3.5 w-3.5" />
            <span>Compartir</span>
          </button>
        </div>
      </div>
    </div>
  );
};
