import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Bike,
  Briefcase,
  ChefHat,
  LogIn,
  LogOut,
  Moon,
  PauseCircle,
  Shield,
  Sun,
  X,
} from 'lucide-react';
import type {
  AuthSessionUser,
  Company,
  DeliveryOrder,
  PlatformState,
  UserRole,
} from './lib/types';
import { INITIAL_STATE } from './lib/seedData';
import {
  signOutUser,
  testFirestoreConnection,
} from './lib/firebase';
import {
  playMessageChime,
  showBackgroundOrderNotification,
  stopOrderAlarm,
  triggerOrderAlarm,
  unlockAudioForBackground,
} from './lib/alerts';
import { AlertsControlModal } from './components/AlertsControlModal';
import { ClienteView } from './components/ClienteView';
import { RestauranteView } from './components/RestauranteView';
import { DomiciliarioView } from './components/DomiciliarioView';
import { GerenteView } from './components/GerenteView';
import { AdminGeneralView } from './components/AdminGeneralView';
import { UnifiedLoginView } from './components/UnifiedLoginView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';

interface AlertToast {
  id: string;
  title: string;
  detail: string;
  urgent?: boolean;
}

type StaffRole = Exclude<UserRole, 'cliente'>;

const STAFF_ROUTES: Record<StaffRole, string> = {
  admin: '/admin',
  gerente: '/gerente',
  domiciliario: '/domiciliario',
  restaurante: '/restaurante',
};

const STAFF_LABELS: Record<StaffRole, { label: string; icon: typeof Shield }> = {
  admin: { label: 'Admin General', icon: Shield },
  gerente: { label: 'Gerente', icon: Briefcase },
  domiciliario: { label: 'Domiciliario', icon: Bike },
  restaurante: { label: 'Restaurante', icon: ChefHat },
};

const RESERVED_SEGMENTS = new Set(['ingresar', 'admin', 'gerente', 'domiciliario', 'restaurante']);

function getPathSegment(pathname: string): string {
  return pathname.replace(/^\/+|\/+$/g, '').split('/')[0].toLowerCase();
}

function isCompanyMembershipLive(company: Company | undefined, nowMs: number): boolean {
  if (!company) return false;
  if (company.status !== 'active') return false;
  if (!company.membership || !company.membership.active) return false;
  return new Date(company.membership.expiresAt).getTime() > nowMs;
}

export default function App() {
  const [state, setState] = useState<PlatformState>(INITIAL_STATE);
  const [stateReady, setStateReady] = useState(false);
  // Session token is also backed by an HttpOnly cookie so page refreshes keep the user logged in.
  const [sessionUser, setSessionUser] = useState<AuthSessionUser | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);

  const [currentPath, setCurrentPath] = useState<string>(() => window.location.pathname);
  const [selectedSlug, setSelectedSlug] = useState<string>(() => {
    const seg = getPathSegment(window.location.pathname);
    return seg && !RESERVED_SEGMENTS.has(seg) ? seg : 'villa-express';
  });
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('domiya_theme');
    return saved ? saved === 'dark' : false;
  });
  const [toast, setToast] = useState<AlertToast | null>(null);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const wsRef = useRef<WebSocket | null>(null);
  const authTokenRef = useRef<string | null>(null);
  const sessionUserRef = useRef<AuthSessionUser | null>(null);
  authTokenRef.current = authToken;
  sessionUserRef.current = sessionUser;

  // Listen to Service Worker "Silenciar" notification action button
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'SILENCE_ALARM') {
        stopOrderAlarm();
        setToast(null);
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, []);

  // Sync Tailwind v4 class-based dark mode on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem('domiya_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  // Keep membership expiration checks fresh in the UI
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  // Startup Firestore connectivity check
  useEffect(() => {
    testFirestoreConnection();
  }, []);

  // Sync browser history navigation (popstate)
  useEffect(() => {
    const onPopState = () => {
      const path = window.location.pathname;
      setCurrentPath(path);
      const seg = getPathSegment(path);
      if (seg && !RESERVED_SEGMENTS.has(seg)) {
        setSelectedSlug(seg);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((toPath: string, replace = false) => {
    if (window.location.pathname !== toPath) {
      if (replace) window.history.replaceState({}, '', toPath);
      else window.history.pushState({}, '', toPath);
    }
    setCurrentPath(toPath);
    const seg = getPathSegment(toPath);
    if (seg && !RESERVED_SEGMENTS.has(seg)) {
      setSelectedSlug(seg);
    }
  }, []);

  // Strict route & role isolation guard
  useEffect(() => {
    const seg = getPathSegment(currentPath);

    if (!sessionUser) {
      // Unauthenticated visitors attempting to open any staff panel go to the single login page.
      if (seg === 'admin' || seg === 'gerente' || seg === 'domiciliario' || seg === 'restaurante') {
        navigate('/ingresar', true);
      }
      return;
    }

    // Authenticated staff can strictly view ONLY their own panel route.
    const allowedPath = STAFF_ROUTES[sessionUser.role];
    if (currentPath !== allowedPath) {
      navigate(allowedPath, true);
    }
  }, [sessionUser, currentPath, navigate]);

  // Restore HttpOnly cookie session & load initial authoritative server state + live WebSocket
  useEffect(() => {
    let alive = true;

    const loadInitial = async () => {
      try {
        const meRes = await fetch('/api/auth/me', { credentials: 'include' });
        if (alive && meRes.ok) {
          const meData = await meRes.json().catch(() => null);
          if (meData?.user) {
            setSessionUser(meData.user);
            if (meData.user.companySlug) setSelectedSlug(meData.user.companySlug);
          }
        }
      } catch {
        // Not logged in
      }
      try {
        const stateRes = await fetch('/api/state', { credentials: 'include' });
        if (alive && stateRes.ok) {
          const data = await stateRes.json();
          if (data && Array.isArray(data.companies)) {
            setState(data);
          }
        }
      } catch {
        // Keep fallback
      } finally {
        if (alive) setStateReady(true);
      }
    };

    loadInitial();

    let reconnectTimer: number | null = null;
    const connect = () => {
      if (!alive) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'state:sync' && msg.payload) {
            if (authTokenRef.current || sessionUserRef.current) {
              const headers: Record<string, string> = {};
              if (authTokenRef.current) headers.Authorization = `Bearer ${authTokenRef.current}`;
              fetch('/api/state', { headers, credentials: 'include' })
                .then((r) => (r.ok ? r.json() : null))
                .then((data) => {
                  if (alive && data && Array.isArray(data.companies)) setState(data);
                })
                .catch(() => {});
            } else {
              setState(msg.payload);
            }
          } else if (msg.type === 'alarm:new_order') {
            triggerOrderAlarm({ repeat: true, urgent: false });
            showBackgroundOrderNotification(
              `Nuevo pedido ${msg.payload.orderCode}`,
              `${msg.payload.customerName} acaba de pedir.`,
              { urgent: false, url: window.location.pathname }
            );
            setToast({
              id: `${Date.now()}`,
              title: `Nuevo pedido ${msg.payload.orderCode}`,
              detail: `${msg.payload.customerName} · Alerta instantánea activa`,
            });
          } else if (msg.type === 'alarm:courier_offer') {
            triggerOrderAlarm({ repeat: false, urgent: true });
            showBackgroundOrderNotification(
              `Oferta 30s · ${msg.payload.orderCode}`,
              `Asignado al domi más cercano: ${msg.payload.courierName}`,
              { urgent: true, url: window.location.pathname }
            );
            setToast({
              id: `${Date.now()}`,
              title: `Oferta enviada (30s)`,
              detail: `${msg.payload.orderCode} → ${msg.payload.courierName}`,
              urgent: true,
            });
          } else if (msg.type === 'alarm:emergency') {
            triggerOrderAlarm({ repeat: true, urgent: true });
            showBackgroundOrderNotification(msg.payload.title, msg.payload.detail, {
              urgent: true,
              url: window.location.pathname,
            });
            setToast({
              id: `${Date.now()}`,
              title: msg.payload.title,
              detail: msg.payload.detail,
              urgent: true,
            });
          } else if (msg.type === 'chat:message') {
            playMessageChime();
          }
        } catch {
          // Ignore malformed WS frame
        }
      };

      ws.onclose = () => {
        if (alive) reconnectTimer = window.setTimeout(connect, 2500);
      };
    };

    connect();
    return () => {
      alive = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, []);

  // Scoped company: staff accounts are strictly locked to their own companyId.
  const activeCompany = useMemo(() => {
    if (sessionUser && sessionUser.role !== 'admin' && sessionUser.companyId) {
      return state.companies.find((c) => c.id === sessionUser.companyId) || state.companies[0];
    }
    return state.companies.find((c) => c.slug === selectedSlug) || state.companies[0];
  }, [state.companies, selectedSlug, sessionUser]);

  const companyRestaurants = useMemo(
    () => state.restaurants.filter((r) => r.companyId === activeCompany?.id),
    [state.restaurants, activeCompany?.id]
  );
  const companyCouriers = useMemo(
    () => state.couriers.filter((c) => c.companyId === activeCompany?.id),
    [state.couriers, activeCompany?.id]
  );
  const companyOrders = useMemo(
    () => state.orders.filter((o) => o.companyId === activeCompany?.id),
    [state.orders, activeCompany?.id]
  );
  const companyLogs = useMemo(
    () => state.auditLogs.filter((l) => l.companyId === activeCompany?.id),
    [state.auditLogs, activeCompany?.id]
  );
  const companyBlocked = useMemo(
    () => state.blockedEntities.filter((b) => b.companyId === activeCompany?.id),
    [state.blockedEntities, activeCompany?.id]
  );

  const apiCall = useCallback(
    async (url: string, method: string, body?: Record<string, unknown>) => {
      const headers: Record<string, string> = {};
      if (body) headers['Content-Type'] = 'application/json';
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      const res = await fetch(url, {
        method,
        headers,
        credentials: 'include',
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Error en la operación');
      return data;
    },
    [authToken]
  );

  const handleAuthenticated = useCallback(
    (user: AuthSessionUser, token: string) => {
      setSessionUser(user);
      setAuthToken(token);
      if (user.companySlug) {
        setSelectedSlug(user.companySlug);
      }
      fetch('/api/state', {
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'include',
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data && Array.isArray(data.companies)) setState(data);
        })
        .catch(() => {});
      navigate(STAFF_ROUTES[user.role], true);
      setToast({
        id: `${Date.now()}`,
        title: `Bienvenido, ${user.name}`,
        detail: `Acceso automático a ${STAFF_LABELS[user.role].label}`,
      });
    },
    [navigate]
  );

  const handleSignOut = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } catch {
      // Ignore network error
    }
    try {
      await signOutUser();
    } catch {
      // Ignore Firebase sign-out errors when logged in via password only
    }
    setAuthToken(null);
    setSessionUser(null);
    const targetSlug = activeCompany?.slug || 'villa-express';
    navigate(`/${targetSlug}`, true);
  }, [activeCompany?.slug, navigate]);

  const handleCreateOrder = async (payload: Record<string, unknown>): Promise<DeliveryOrder> => {
    const data = await apiCall('/api/orders', 'POST', payload);
    return data.order as DeliveryOrder;
  };

  const handleOrderAction = async (orderId: string, body: Record<string, unknown>) => {
    await apiCall(`/api/orders/${orderId}/action`, 'POST', body);
  };

  const handleSendMessage = async (orderId: string, text: string) => {
    const role: UserRole = sessionUser ? sessionUser.role : 'cliente';
    const senderName =
      role === 'cliente'
        ? localStorage.getItem('domiya_customer_name') || 'Cliente'
        : sessionUser?.name ||
          (role === 'gerente'
            ? activeCompany?.managerName || 'Gerente'
            : role === 'restaurante'
            ? companyRestaurants[0]?.name || 'Restaurante'
            : companyCouriers[0]?.name || 'Domiciliario');
    await apiCall(`/api/orders/${orderId}/messages`, 'POST', {
      text,
      senderRole: role,
      senderName,
    });
  };

  const handleSelectCompany = (slug: string) => {
    if (sessionUser?.role === 'admin') {
      const shareUrl = `${window.location.origin}/${slug}`;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(shareUrl).catch(() => {});
      }
      setToast({
        id: `${Date.now()}`,
        title: `Enlace de cliente copiado`,
        detail: `/${slug} · Los clientes piden sin login desde este enlace`,
      });
      return;
    }
    setSelectedSlug(slug);
    navigate(`/${slug}`);
  };

  const dismissToast = () => {
    stopOrderAlarm();
    setToast(null);
  };

  if (!activeCompany) return null;

  const isLoginScreen = !sessionUser && getPathSegment(currentPath) === 'ingresar';
  const companyAvailable = isCompanyMembershipLive(activeCompany, nowMs);
  const staffMeta = sessionUser ? STAFF_LABELS[sessionUser.role] : null;
  const StaffIcon = staffMeta?.icon;

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#0F172A] dark:bg-[#0B0E14] dark:text-[#F8FAFC] transition-colors">
      {/* Top Bar Contract: 1-line brand wordmark — concise context — 1 primary action */}
      <header className="sticky top-0 z-30 glass-surface border-b border-slate-200/80 dark:border-slate-800/80">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 h-14">
          <a
            href={sessionUser ? STAFF_ROUTES[sessionUser.role] : `/${activeCompany.slug}`}
            onClick={(e) => {
              e.preventDefault();
              if (sessionUser) {
                navigate(STAFF_ROUTES[sessionUser.role], true);
              } else {
                navigate(`/${activeCompany.slug}`);
              }
            }}
            className="inline-flex items-center gap-2 text-lg font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            {sessionUser?.role === 'admin' ? (
              <>
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900">
                  <Shield className="h-4 w-4" />
                </span>
                <span>Admin Central</span>
              </>
            ) : (
              <>
                {activeCompany.logoUrl ? (
                  <img
                    src={activeCompany.logoUrl}
                    alt={activeCompany.name}
                    className="h-8 w-8 rounded-xl object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                  />
                ) : (
                  <span
                    className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-xs font-extrabold text-white shrink-0 shadow-xs"
                    style={{ backgroundColor: activeCompany.primaryColor }}
                  >
                    {activeCompany.logoText}
                  </span>
                )}
                <span>{activeCompany.name}</span>
              </>
            )}
          </a>

          <div className="hidden md:flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 truncate">
            {sessionUser && staffMeta && StaffIcon ? (
              <>
                <StaffIcon className="h-4 w-4 text-[#FF4D2D] shrink-0" />
                <span>{staffMeta.label}</span>
                <span className="text-slate-400">·</span>
                <span className="truncate">{sessionUser.name}</span>
                {sessionUser.role !== 'admin' && (
                  <>
                    <span className="text-slate-400">·</span>
                    <span className="truncate">{activeCompany.name}</span>
                  </>
                )}
              </>
            ) : (
              <>
                <span>{activeCompany.name}</span>
                <span className="text-slate-400">·</span>
                <span>{activeCompany.city}</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setDarkMode((d) => !d)}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800 transition"
              title={darkMode ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {sessionUser ? (
              <button
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-3.5 py-2 text-xs font-semibold hover:opacity-90 transition whitespace-nowrap shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Salir</span>
              </button>
            ) : (
              <button
                onClick={() => navigate('/ingresar')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-3.5 py-2 text-xs font-semibold hover:opacity-90 transition whitespace-nowrap shrink-0"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Ingresar</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Secondary Workspace Bar (company indicator, push alerts, PWA install) */}
      {!isLoginScreen && (
        <div className="mx-auto max-w-7xl px-4 sm:px-6 pt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400">
            {sessionUser?.role === 'admin' ? (
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                Panel central · {state.companies.length} empresas · {state.currency}
              </span>
            ) : (
              <>
                <span
                  className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[10px] font-extrabold text-white shrink-0"
                  style={{ backgroundColor: activeCompany.primaryColor }}
                >
                  {activeCompany.logoText}
                </span>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {activeCompany.name} · {activeCompany.city}
                </span>
                <span className="hidden sm:inline font-mono-num text-[11px] text-slate-500">
                  /{activeCompany.slug} · {state.currency}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                unlockAudioForBackground();
                setAlertsOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition whitespace-nowrap shrink-0"
            >
              <Bell className="h-3.5 w-3.5 text-[#FF4D2D]" />
              <span>Alertas y tonos</span>
            </button>
            <PWAInstallButton />
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 sm:px-6 pt-5 pb-12">
        {isLoginScreen ? (
          <UnifiedLoginView
            adminClaimed={Boolean(state.adminClaimed)}
            stateReady={stateReady}
            company={getPathSegment(currentPath) === 'ingresar' ? undefined : activeCompany}
            onAuthenticated={handleAuthenticated}
            onBackToClient={() => navigate(`/${activeCompany.slug}`)}
          />
        ) : !sessionUser ? (
          !companyAvailable ? (
            <div className="mx-auto max-w-lg my-10 rounded-3xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-8 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-200/70 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300">
                <PauseCircle className="h-6 w-6" />
              </div>
              <h2 className="mt-4 text-lg font-extrabold text-amber-900 dark:text-amber-200">
                {activeCompany.name} no está disponible en este momento
              </h2>
              <p className="mt-1.5 text-sm text-amber-800 dark:text-amber-300">
                {activeCompany.status === 'blocked'
                  ? 'Esta empresa se encuentra temporalmente bloqueada por el administrador.'
                  : 'La operación semanal de esta empresa está pausada. Intenta nuevamente más tarde.'}
              </p>
            </div>
          ) : (
            <ClienteView
              company={activeCompany}
              sectors={state.sectors}
              restaurants={companyRestaurants}
              couriers={companyCouriers}
              orders={companyOrders}
              loyaltyCards={state.loyaltyCards || []}
              darkMode={darkMode}
              onCreateOrder={handleCreateOrder}
              onOrderAction={handleOrderAction}
              onSendMessage={handleSendMessage}
            />
          )
        ) : sessionUser.role === 'admin' ? (
          <AdminGeneralView
            country={state.country}
            currency={state.currency}
            aiMenuEnabled={state.aiMenuEnabled !== false}
            darkMode={darkMode}
            companies={state.companies}
            sectors={state.sectors}
            orders={state.orders}
            membershipPlans={state.membershipPlans}
            membershipLogs={state.membershipLogs}
            onCreateCompany={async (body) => {
              await apiCall('/api/companies', 'POST', body);
            }}
            onUpdateCompany={async (id, body) => {
              await apiCall(`/api/companies/${id}`, 'PATCH', body);
            }}
            onCreateSector={async (body) => {
              await apiCall('/api/sectors', 'POST', body);
            }}
            onDeleteSector={async (sectorId) => {
              await apiCall(`/api/sectors/${sectorId}`, 'DELETE');
            }}
            onUpdatePlatform={async (body) => {
              await apiCall('/api/platform', 'PATCH', body);
            }}
            onChangeMyPassword={async (newPassword) => {
              await apiCall('/api/auth/change-password', 'POST', { newPassword });
            }}
            onCreateMembershipPlan={async (body) => {
              await apiCall('/api/membership-plans', 'POST', body);
            }}
            onAssignMembership={async (companyId, planId) => {
              await apiCall(`/api/companies/${companyId}/membership`, 'POST', { planId });
            }}
            onExpireMembership={async (companyId) => {
              await apiCall(`/api/companies/${companyId}/membership/expire`, 'POST', {});
            }}
            onSetStaffPassword={async (body) => {
              await apiCall('/api/auth/staff', 'POST', body);
            }}
            onSelectCompany={handleSelectCompany}
          />
        ) : sessionUser.role === 'gerente' ? (
          <GerenteView
            company={activeCompany}
            sectors={state.sectors}
            restaurants={companyRestaurants}
            couriers={companyCouriers}
            orders={companyOrders}
            auditLogs={companyLogs}
            blockedEntities={companyBlocked}
            darkMode={darkMode}
            onUpdateCompany={async (id, body) => {
              await apiCall(`/api/companies/${id}`, 'PATCH', body);
            }}
            onCreateRestaurant={async (body) => {
              await apiCall('/api/restaurants', 'POST', body);
            }}
            onCreateCourier={async (body) => {
              await apiCall('/api/couriers', 'POST', body);
            }}
            onCourierPatch={async (id, body) => {
              await apiCall(`/api/couriers/${id}`, 'PATCH', body);
            }}
            onBlockEntity={async (body) => {
              await apiCall('/api/blocked', 'POST', body);
            }}
            onSetStaffPassword={async (body) => {
              await apiCall('/api/auth/staff', 'POST', body);
            }}
          />
        ) : sessionUser.role === 'restaurante' ? (
          <div className="space-y-4">
            {!companyAvailable && (
              <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-xs font-semibold text-amber-800 dark:text-amber-300">
                La membresía semanal de {activeCompany.name} está vencida o pausada. No entrarán pedidos nuevos hasta su renovación.
              </div>
            )}
            <RestauranteView
              company={activeCompany}
              restaurants={companyRestaurants}
              orders={companyOrders}
              loyaltyCards={state.loyaltyCards || []}
              aiMenuEnabled={state.aiMenuEnabled !== false}
              lockedEntityId={sessionUser.entityId}
              onOrderAction={handleOrderAction}
              onSendMessage={handleSendMessage}
              onUpdateRestaurant={async (restaurantId, body) => {
                await apiCall(`/api/restaurants/${restaurantId}`, 'PATCH', body);
              }}
              onAddMenuItem={async (restaurantId, body) => {
                await apiCall(`/api/restaurants/${restaurantId}/menu`, 'POST', body);
              }}
              onUpdateMenuItem={async (restaurantId, itemId, body) => {
                await apiCall(`/api/restaurants/${restaurantId}/menu/${itemId}`, 'PATCH', body);
              }}
              onDeleteMenuItem={async (restaurantId, itemId) => {
                await apiCall(`/api/restaurants/${restaurantId}/menu/${itemId}`, 'DELETE');
              }}
              onGenerateAiMenu={async (restaurantId, body) => {
                return (await apiCall(`/api/restaurants/${restaurantId}/ai-menu`, 'POST', body)) as {
                  items: { name: string; description: string; price: number; category: string }[];
                };
              }}
            />
          </div>
        ) : (
          <div className="space-y-4">
            {!companyAvailable && (
              <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-xs font-semibold text-amber-800 dark:text-amber-300">
                La membresía semanal de {activeCompany.name} está vencida o pausada. No se asignarán pedidos nuevos hasta su renovación.
              </div>
            )}
            <DomiciliarioView
              company={activeCompany}
              couriers={companyCouriers}
              orders={companyOrders}
              darkMode={darkMode}
              lockedEntityId={sessionUser.entityId}
              onOrderAction={handleOrderAction}
              onCourierPatch={async (courierId, body) => {
                await apiCall(`/api/couriers/${courierId}`, 'PATCH', body);
              }}
              onSendMessage={handleSendMessage}
            />
          </div>
        )}
      </main>

      {/* Live Alarm Toast */}
      {toast && (
        <div className="fixed top-16 right-4 z-50 w-[min(360px,calc(100vw-2rem))] rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-900 text-white p-4 shadow-2xl flex items-start justify-between gap-3">
          <div>
            <div className={`text-sm font-extrabold ${toast.urgent ? 'text-red-400' : 'text-emerald-400'}`}>
              {toast.title}
            </div>
            <div className="mt-0.5 text-xs text-slate-300">{toast.detail}</div>
          </div>
          <button
            onClick={dismissToast}
            className="rounded-lg bg-white/10 p-1.5 hover:bg-white/20"
            title="Detener alarma"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {alertsOpen && <AlertsControlModal onClose={() => setAlertsOpen(false)} />}

      <OfflineIndicator />
    </div>
  );
}
