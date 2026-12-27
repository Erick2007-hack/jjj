import React, { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, Lock, LogIn, Mail, ShieldCheck } from 'lucide-react';
import { signInWithGoogle } from '../lib/firebase';
import type { AuthSessionUser } from '../lib/types';

interface UnifiedLoginViewProps {
  adminClaimed: boolean;
  onAuthenticated: (user: AuthSessionUser, token: string) => void;
  onBackToClient: () => void;
}

export const UnifiedLoginView: React.FC<UnifiedLoginViewProps> = ({
  adminClaimed,
  onAuthenticated,
  onBackToClient,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('Admin General');
  const [mode, setMode] = useState<'login' | 'claim'>(adminClaimed ? 'login' : 'claim');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (adminClaimed && mode === 'claim') {
      setMode('login');
    }
  }, [adminClaimed, mode]);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === 'claim' ? '/api/auth/claim-admin' : '/api/auth/login';
      const payload = mode === 'claim' ? { email, password, name } : { email, password };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Correo o contraseña incorrectos.');
      onAuthenticated(data.user, data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error de autenticación.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      const cred = await signInWithGoogle();
      const idToken = await cred.user.getIdToken();
      const res = await fetch('/api/auth/google-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Cuenta no autorizada.');
      onAuthenticated(data.user, data.token);
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      if (raw.includes('popup-blocked')) {
        setError('El navegador bloqueó la ventana de Google. Usa correo y contraseña aquí abajo.');
      } else if (raw.includes('popup-closed-by-user')) {
        setError('Cerraste la ventana de Google antes de completar el ingreso.');
      } else if (raw.includes('unauthorized-domain')) {
        setError('Este dominio temporal no permite ventana Google. Ingresa con correo y contraseña aquí abajo.');
      } else {
        setError(raw || 'No se pudo ingresar con Google. Usa correo y contraseña.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md py-6 sm:py-12">
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-xl">
        <div className="text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-[#FF4D2D]/10 text-[#FF4D2D]">
            <Lock className="h-5 w-5" />
          </div>
          <h1 className="mt-3 text-xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Acceso único DomiYa
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            El sistema detecta automáticamente tu rol y te lleva a tu panel.
          </p>
        </div>

        {!adminClaimed && (
          <div className="mt-5 grid grid-cols-2 rounded-xl bg-slate-100 dark:bg-slate-800 p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setMode('claim');
                setError(null);
              }}
              className={`rounded-lg py-2 transition ${
                mode === 'claim'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Activar Admin (1ª vez)
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`rounded-lg py-2 transition ${
                mode === 'login'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Ya tengo cuenta
            </button>
          </div>
        )}

        <form onSubmit={handlePasswordSubmit} className="mt-5 space-y-3">
          {mode === 'claim' && (
            <div>
              <div className="mb-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 px-3 py-2 text-[11px] text-emerald-800 dark:text-emerald-300">
                Configura tu correo y una clave inicial de Admin General (mínimo 6 caracteres). Después podrás crear las claves de gerentes, restaurantes y domiciliarios.
              </div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Tu nombre
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#FF4D2D]/30"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Correo electrónico
            </label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="tucorreo@empresa.co"
                autoComplete="email"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-10 pr-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#FF4D2D]/30"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {mode === 'claim' ? 'Crea tu contraseña (mín. 6)' : 'Contraseña'}
            </label>
            <div className="relative">
              <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                placeholder="••••••••"
                autoComplete={mode === 'claim' ? 'new-password' : 'current-password'}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-10 pr-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[#FF4D2D]/30"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-red-50 dark:bg-red-950/40 px-3.5 py-2 text-xs font-medium text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#FF4D2D] py-2.5 text-sm font-bold text-white shadow-md shadow-[#FF4D2D]/20 hover:bg-[#e54022] transition disabled:opacity-50"
          >
            <LogIn className="h-4 w-4" />
            <span>
              {loading
                ? 'Verificando...'
                : mode === 'claim'
                ? 'Crear acceso Admin General'
                : 'Ingresar a mi panel'}
            </span>
          </button>
        </form>

        <div className="my-4 flex items-center gap-3 text-[11px] text-slate-400">
          <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          <span>o con Google</span>
          <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
        </div>

        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={loading}
          className="w-full inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-2.5 text-xs font-semibold text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-700 transition disabled:opacity-50"
        >
          <ShieldCheck className="h-4 w-4 text-[#FF4D2D]" />
          <span>Continuar con Google</span>
        </button>

        <div className="mt-5 pt-3 border-t border-slate-100 dark:border-slate-800 text-center">
          <button
            type="button"
            onClick={onBackToClient}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Volver a la tienda (sin login)</span>
          </button>
        </div>
      </div>
    </div>
  );
};
