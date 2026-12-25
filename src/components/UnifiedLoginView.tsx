import React, { useState } from 'react';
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
  const [mode, setMode] = useState<'login' | 'claim'>(adminClaimed ? 'login' : 'login');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      if (!res.ok) throw new Error(data.error || 'No se pudo iniciar sesión.');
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
      const gEmail = cred.user.email;
      const gName = cred.user.displayName || 'Usuario';
      if (!gEmail) throw new Error('Google no compartió tu correo electrónico.');
      const res = await fetch('/api/auth/google-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: gEmail, name: gName }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Cuenta no autorizada.');
      onAuthenticated(data.user, data.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo ingresar con Google.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md py-8 sm:py-14">
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-xl">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FF4D2D]/10 text-[#FF4D2D]">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Acceso único DomiYa
          </h1>
          <p className="mt-1.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Admin, gerente, restaurante y domiciliario ingresan aquí. El sistema identifica tu cuenta y te dirige automáticamente a tu panel.
          </p>
        </div>

        {/* Google Sign-In */}
        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={loading}
          className="mt-6 w-full inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-3 text-sm font-semibold text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-700 transition disabled:opacity-50"
        >
          <ShieldCheck className="h-4 w-4 text-[#FF4D2D]" />
          <span>Continuar con Google</span>
        </button>

        <div className="my-5 flex items-center gap-3 text-[11px] text-slate-400">
          <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          <span>o con correo y contraseña</span>
          <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
        </div>

        <form onSubmit={handlePasswordSubmit} className="space-y-3.5">
          {mode === 'claim' && (
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Tu nombre (Admin General)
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
              Correo registrado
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
              Contraseña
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
            <div className="rounded-xl bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#FF4D2D] py-3 text-sm font-bold text-white shadow-lg shadow-[#FF4D2D]/25 hover:bg-[#e54022] transition disabled:opacity-50"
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

        {!adminClaimed && (
          <div className="mt-4 text-center">
            <button
              type="button"
              onClick={() => setMode((m) => (m === 'claim' ? 'login' : 'claim'))}
              className="text-xs font-semibold text-[#FF4D2D] hover:underline"
            >
              {mode === 'claim'
                ? 'Ya tengo cuenta, volver a iniciar sesión'
                : 'Primera vez: configurar contraseña de Admin General'}
            </button>
          </div>
        )}

        <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 text-center">
          <button
            type="button"
            onClick={onBackToClient}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>¿Solo quieres pedir? Volver a la tienda sin login</span>
          </button>
        </div>
      </div>
    </div>
  );
};
