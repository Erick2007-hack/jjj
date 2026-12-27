import express, { type Request, type Response, type NextFunction } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { INITIAL_STATE } from './src/lib/seedData.ts';
import { calculateDeliveryPrice, haversineKm } from './src/lib/pricing.ts';
import type {
  AuditLog,
  AuthSessionUser,
  CitySector,
  Company,
  Courier,
  CourierStatus,
  DeliveryOrder,
  MembershipLog,
  MembershipPlan,
  PlatformState,
  Restaurant,
  StaffAccountPublic,
  UserRole,
} from './src/lib/types.ts';

const PORT = Number(process.env.PORT || 3000);
const DATA_FILE = path.resolve(process.cwd(), '.data-store.json');
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const OWNER_ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'ericksantiagoenriquezgamboa9@gmail.com').toLowerCase();
const WEEK_MS = 7 * 86400000;
const FIREBASE_CONFIG_PATH = path.resolve(process.cwd(), 'firebase-applet-config.json');
const FIREBASE_PROJECT_ID = (() => {
  try {
    return JSON.parse(fs.readFileSync(FIREBASE_CONFIG_PATH, 'utf-8')).projectId as string;
  } catch {
    return process.env.FIREBASE_PROJECT_ID || '';
  }
})();

let googleCertCache: { certs: Record<string, string>; expiresAt: number } | null = null;
async function getGooglePublicCerts(): Promise<Record<string, string>> {
  if (googleCertCache && googleCertCache.expiresAt > Date.now()) {
    return googleCertCache.certs;
  }
  const res = await fetch('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
  if (!res.ok) throw new Error('No se pudo verificar con Google.');
  const certs = (await res.json()) as Record<string, string>;
  googleCertCache = { certs, expiresAt: Date.now() + 3600 * 1000 };
  return certs;
}

async function verifyFirebaseIdToken(idToken: string): Promise<{ email: string; name: string } | null> {
  if (!FIREBASE_PROJECT_ID || typeof idToken !== 'string') return null;
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf-8')) as { alg?: string; kid?: string };
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf-8')) as {
      aud?: string;
      iss?: string;
      exp?: number;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;
    const certs = await getGooglePublicCerts();
    const cert = certs[header.kid];
    if (!cert) return null;
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const sigOk = verifier.verify(cert, Buffer.from(parts[2], 'base64url'));
    if (!sigOk) return null;
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (!payload.exp || payload.exp * 1000 <= Date.now()) return null;
    if (!payload.email || payload.email_verified === false) return null;
    return { email: payload.email.toLowerCase(), name: (payload.name || '').slice(0, 80) };
  } catch {
    return null;
  }
}

interface StaffAccountInternal extends StaffAccountPublic {
  passwordHash: string;
}

interface StoredData extends PlatformState {
  staffInternal: StaffAccountInternal[];
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

function signSessionToken(user: AuthSessionUser): string {
  const payload = Buffer.from(
    JSON.stringify({ ...user, exp: Date.now() + 24 * 3600 * 1000 })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): AuthSessionUser | null {
  try {
    const [payload, sig] = token.split('.');
    if (!payload || !sig) return null;
    const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return {
      id: parsed.id,
      email: parsed.email,
      name: parsed.name,
      role: parsed.role,
      companyId: parsed.companyId,
      companySlug: parsed.companySlug,
      entityId: parsed.entityId,
    };
  } catch {
    return null;
  }
}

function loadState(): StoredData {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
      if (parsed && Array.isArray(parsed.companies) && parsed.companies.length > 0) {
        return {
          ...INITIAL_STATE,
          ...parsed,
          membershipPlans: Array.isArray(parsed.membershipPlans)
            ? parsed.membershipPlans
            : INITIAL_STATE.membershipPlans,
          membershipLogs: Array.isArray(parsed.membershipLogs)
            ? parsed.membershipLogs
            : INITIAL_STATE.membershipLogs,
          staffInternal: Array.isArray(parsed.staffInternal) ? parsed.staffInternal : [],
        };
      }
    }
  } catch {
    // Fallback to clean seed
  }
  return {
    ...JSON.parse(JSON.stringify(INITIAL_STATE)),
    staffInternal: [],
  };
}

let state: StoredData = loadState();

function persistState() {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(state), 'utf-8');
  } catch {
    // Non-fatal in read-only runtimes
  }
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function randomCode4(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function addAudit(companyId: string, actorRole: string, actorName: string, action: string, detail: string) {
  const entry: AuditLog = {
    id: uid('log'),
    companyId,
    actorRole,
    actorName,
    action,
    detail: detail.slice(0, 500),
    createdAt: new Date().toISOString(),
  };
  state.auditLogs.unshift(entry);
  if (state.auditLogs.length > 250) state.auditLogs = state.auditLogs.slice(0, 250);
}

function addMembershipLog(entry: Omit<MembershipLog, 'id' | 'createdAt'>) {
  state.membershipLogs.unshift({
    ...entry,
    id: uid('mlog'),
    createdAt: new Date().toISOString(),
  });
  if (state.membershipLogs.length > 250) {
    state.membershipLogs = state.membershipLogs.slice(0, 250);
  }
}

function isCompanyMembershipActive(company: Company): boolean {
  if (!company.membership) return false;
  return company.membership.active && new Date(company.membership.expiresAt).getTime() > Date.now();
}

function enforceExpiredMemberships(): boolean {
  const now = Date.now();
  let changed = false;
  for (const company of state.companies) {
    if (
      company.membership &&
      company.membership.active &&
      new Date(company.membership.expiresAt).getTime() <= now
    ) {
      company.membership.active = false;
      company.status = 'paused';
      addMembershipLog({
        companyId: company.id,
        companyName: company.name,
        managerName: company.managerName,
        planId: company.membership.planId,
        planName: company.membership.planName,
        price: company.membership.price,
        startedAt: company.membership.startedAt,
        expiresAt: company.membership.expiresAt,
        assignedBy: 'Sistema automático',
        action: 'vencida',
      });
      addAudit(
        company.id,
        'sistema',
        'Control de Membresías',
        'Membresía vencida — empresa pausada',
        `La membresía semanal ${company.membership.planName} de ${company.name} venció. Nuevos pedidos pausados hasta renovación.`
      );
      changed = true;
    }
  }
  return changed;
}

function hasClaimedAdmin(): boolean {
  return state.staffInternal.some((s) => s.role === 'admin' && s.active) || Boolean(process.env.ADMIN_PASSCODE);
}

function isValidLatLng(pt: unknown): pt is { lat: number; lng: number } {
  if (!pt || typeof pt !== 'object') return false;
  const { lat, lng } = pt as { lat: unknown; lng: unknown };
  const la = Number(lat);
  const ln = Number(lng);
  return Number.isFinite(la) && Number.isFinite(ln) && la >= -90 && la <= 90 && ln >= -180 && ln <= 180;
}

const rateBuckets = new Map<string, number[]>();
function rateLimit(bucket: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${bucket}:${ip}`;
    const now = Date.now();
    const hits = (rateBuckets.get(key) || []).filter((t) => now - t < windowMs);
    if (hits.length >= maxRequests) {
      return res.status(429).json({ error: 'Demasiadas solicitudes. Espera un momento e intenta de nuevo.' });
    }
    hits.push(now);
    rateBuckets.set(key, hits);
    next();
  };
}

function sanitizeStateForClients(viewer?: AuthSessionUser | null): PlatformState {
  const staffPublic: StaffAccountPublic[] = state.staffInternal.map((s) => ({
    id: s.id,
    email: s.email,
    name: s.name,
    role: s.role,
    companyId: s.companyId,
    entityId: s.entityId,
    active: s.active,
  }));

  const isPrivileged = Boolean(viewer);

  return {
    country: state.country,
    currency: state.currency,
    sectors: state.sectors,
    membershipPlans: state.membershipPlans,
    membershipLogs: state.membershipLogs,
    companies: state.companies,
    restaurants: state.restaurants.map((r) => ({ ...r, phonePrivate: 'OCULTO' })),
    couriers: state.couriers.map((c) => ({
      ...c,
      phonePrivate: c.phoneAuthorizedByCourier && c.phoneReleasedByManager ? c.phonePrivate : 'OCULTO',
    })),
    orders: state.orders.map((o) => {
      const canSeeCodes =
        isPrivileged && (viewer?.role === 'admin' || viewer?.companyId === o.companyId);
      return {
        ...o,
        customerPhonePrivate: undefined,
        pickupCode: canSeeCodes ? o.pickupCode : '••••',
        deliveryCode: canSeeCodes ? o.deliveryCode : '••••',
        handoffCode: canSeeCodes ? o.handoffCode : o.handoffCode ? '••••' : undefined,
      };
    }),
    auditLogs: state.auditLogs,
    blockedEntities: state.blockedEntities,
    staffAccounts: staffPublic,
    adminClaimed: hasClaimedAdmin(),
  };
}

function getSessionUser(req: Request): AuthSessionUser | null {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return verifySessionToken(token);
}

function requireRole(roles: Exclude<UserRole, 'cliente'>[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = getSessionUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Inicia sesión para realizar esta acción.' });
    }
    if (!roles.includes(user.role)) {
      return res.status(403).json({ error: 'No tienes permiso para acceder a este módulo.' });
    }
    (req as Request & { sessionUser?: AuthSessionUser }).sessionUser = user;
    next();
  };
}

function findNearestFreeCourier(companyId: string, pickup: { lat: number; lng: number }, excludeIds: string[]): Courier | null {
  const candidates = state.couriers.filter(
    (c) => c.companyId === companyId && c.status === 'LIBRE' && !c.isBlocked && !excludeIds.includes(c.id)
  );
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => haversineKm(a.location, pickup) - haversineKm(b.location, pickup));
  return candidates[0];
}

function assignNextCourierOffer(order: DeliveryOrder) {
  const next = findNearestFreeCourier(order.companyId, order.pickupLocation, order.rejectedCourierIds);
  if (!next) {
    order.pendingOfferCourierId = undefined;
    order.offerExpiresAt = undefined;
    return null;
  }
  order.pendingOfferCourierId = next.id;
  order.offerExpiresAt = new Date(Date.now() + 30000).toISOString();
  order.updatedAt = new Date().toISOString();
  addAudit(
    order.companyId,
    'sistema',
    'Despacho Automático',
    'Oferta enviada (30s)',
    `Pedido ${order.orderCode} ofrecido al domiciliario más cercano: ${next.name}.`
  );
  broadcast({
    type: 'alarm:courier_offer',
    companyId: order.companyId,
    payload: { orderId: order.id, orderCode: order.orderCode, courierId: next.id, courierName: next.name },
  });
  return next;
}

function resolveUserFromAccount(acc: StaffAccountInternal): AuthSessionUser {
  const company = acc.companyId ? state.companies.find((c) => c.id === acc.companyId) : undefined;
  return {
    id: acc.id,
    email: acc.email,
    name: acc.name,
    role: acc.role,
    companyId: acc.companyId,
    companySlug: company?.slug,
    entityId: acc.entityId,
  };
}

// Express + HTTP + WebSocket Server
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), payment=(), geolocation=(self)');
  next();
});
app.use(express.json({ limit: '512kb' }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });

function broadcast(event: { type: string; payload: unknown; companyId?: string }) {
  const data = JSON.stringify(event);
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(data);
    }
  });
}

// Auto-sweep 30s courier offer expirations & expired weekly memberships
setInterval(() => {
  const now = Date.now();
  let changed = enforceExpiredMemberships();
  for (const order of state.orders) {
    if (
      order.pendingOfferCourierId &&
      order.offerExpiresAt &&
      !order.assignedCourierId &&
      new Date(order.offerExpiresAt).getTime() <= now &&
      ['ready', 'preparing', 'pending_restaurant', 'stranded'].includes(order.status)
    ) {
      const timedOutId = order.pendingOfferCourierId;
      if (!order.rejectedCourierIds.includes(timedOutId)) {
        order.rejectedCourierIds.push(timedOutId);
      }
      const next = assignNextCourierOffer(order);
      if (!next) {
        addAudit(
          order.companyId,
          'sistema',
          'Despacho Automático',
          'Sin domiciliarios libres',
          `Ningún domiciliario aceptó ${order.orderCode} en 30s. Esperando disponibilidad.`
        );
      }
      changed = true;
    }
  }
  if (changed) {
    persistState();
    broadcast({ type: 'state:sync', payload: sanitizeStateForClients() });
  }
}, 2000);

wss.on('connection', (ws) => {
  enforceExpiredMemberships();
  ws.send(JSON.stringify({ type: 'state:sync', payload: sanitizeStateForClients() }));
  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(String(raw));
      if (msg.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
    } catch {
      // Ignore malformed frame
    }
  });
});

// --- PUBLIC STATE (masks verification codes unless authenticated staff) ---
app.get('/api/state', (req, res) => {
  if (enforceExpiredMemberships()) persistState();
  const viewer = getSessionUser(req);
  res.json(sanitizeStateForClients(viewer));
});

// --- UNIFIED SINGLE LOGIN (Admin, Gerente, Domiciliario, Restaurante) ---
app.get('/api/auth/me', (req, res) => {
  const user = getSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Sesión no válida.' });
  res.json({ user });
});

app.post('/api/auth/claim-admin', rateLimit('auth', 15, 5 * 60000), (req, res) => {
  if (hasClaimedAdmin()) {
    return res.status(403).json({ error: 'La cuenta principal de administrador ya fue configurada.' });
  }
  const email = String(req.body?.email || OWNER_ADMIN_EMAIL).trim().toLowerCase();
  const password = String(req.body?.password || '');
  const name = String(req.body?.name || 'Admin General').trim().slice(0, 80);
  if (!email.includes('@') || password.length < 6) {
    return res.status(400).json({ error: 'Ingresa un correo válido y una contraseña mínima de 6 caracteres.' });
  }
  const acc: StaffAccountInternal = {
    id: uid('usr'),
    email,
    name,
    role: 'admin',
    active: true,
    passwordHash: hashPassword(password),
  };
  state.staffInternal.push(acc);
  persistState();
  const user = resolveUserFromAccount(acc);
  const token = signSessionToken(user);
  res.status(201).json({ user, token });
});

app.post('/api/auth/login', rateLimit('auth', 15, 5 * 60000), (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!email || !password) {
    return res.status(400).json({ error: 'Ingresa tu correo y contraseña.' });
  }

  // Optional env ADMIN_PASSCODE override for owner admin
  if (
    process.env.ADMIN_PASSCODE &&
    email === OWNER_ADMIN_EMAIL &&
    password.length === process.env.ADMIN_PASSCODE.length &&
    crypto.timingSafeEqual(Buffer.from(password), Buffer.from(process.env.ADMIN_PASSCODE))
  ) {
    const user: AuthSessionUser = {
      id: 'env-admin',
      email: OWNER_ADMIN_EMAIL,
      name: 'Admin General',
      role: 'admin',
    };
    return res.json({ user, token: signSessionToken(user) });
  }

  const acc = state.staffInternal.find((s) => s.email.toLowerCase() === email && s.active);
  if (!acc) {
    const knownUnconfigured =
      email === OWNER_ADMIN_EMAIL ||
      state.companies.some((c) => c.managerEmail.toLowerCase() === email) ||
      state.restaurants.some((r) => r.loginEmail?.toLowerCase() === email) ||
      state.couriers.some((c) => c.loginEmail?.toLowerCase() === email);
    if (knownUnconfigured) {
      return res.status(401).json({
        error: 'Esta cuenta aún no tiene contraseña asignada. Activa tu clave o pide al Admin/Gerente asignarla.',
      });
    }
    return res.status(401).json({ error: 'Correo o contraseña incorrectos.' });
  }
  if (!verifyPassword(password, acc.passwordHash)) {
    return res.status(401).json({ error: 'Contraseña incorrecta.' });
  }
  const user = resolveUserFromAccount(acc);
  const token = signSessionToken(user);
  res.json({ user, token });
});

// Unified Google Sign-In session mapping (cryptographically verifies Firebase ID token server-side)
app.post('/api/auth/google-session', rateLimit('auth', 15, 5 * 60000), async (req, res) => {
  const idToken = String(req.body?.idToken || '');
  if (!idToken) {
    return res.status(400).json({ error: 'Token de Google requerido.' });
  }
  const verified = await verifyFirebaseIdToken(idToken);
  if (!verified) {
    return res.status(401).json({ error: 'No se pudo validar tu sesión de Google. Intenta con correo y contraseña.' });
  }
  const { email, name } = verified;

  // 1. Platform owner email → automatic Admin General
  if (email === OWNER_ADMIN_EMAIL) {
    const user: AuthSessionUser = {
      id: 'owner-admin',
      email,
      name: name || 'Admin General',
      role: 'admin',
    };
    return res.json({ user, token: signSessionToken(user) });
  }

  // 2. Registered staff account
  const acc = state.staffInternal.find((s) => s.email.toLowerCase() === email && s.active);
  if (acc) {
    const user = resolveUserFromAccount(acc);
    return res.json({ user, token: signSessionToken(user) });
  }

  // 3. Match company manager email
  const mgrCompany = state.companies.find((c) => c.managerEmail.toLowerCase() === email);
  if (mgrCompany) {
    const user: AuthSessionUser = {
      id: `mgr-${mgrCompany.id}`,
      email,
      name: name || mgrCompany.managerName,
      role: 'gerente',
      companyId: mgrCompany.id,
      companySlug: mgrCompany.slug,
    };
    return res.json({ user, token: signSessionToken(user) });
  }

  // 4. Match restaurant login email
  const rest = state.restaurants.find((r) => r.loginEmail?.toLowerCase() === email);
  if (rest) {
    const comp = state.companies.find((c) => c.id === rest.companyId);
    const user: AuthSessionUser = {
      id: `rest-${rest.id}`,
      email,
      name: name || rest.name,
      role: 'restaurante',
      companyId: rest.companyId,
      companySlug: comp?.slug,
      entityId: rest.id,
    };
    return res.json({ user, token: signSessionToken(user) });
  }

  // 5. Match courier login email
  const courier = state.couriers.find((c) => c.loginEmail?.toLowerCase() === email);
  if (courier) {
    const comp = state.companies.find((c) => c.id === courier.companyId);
    const user: AuthSessionUser = {
      id: `domi-${courier.id}`,
      email,
      name: name || courier.name,
      role: 'domiciliario',
      companyId: courier.companyId,
      companySlug: comp?.slug,
      entityId: courier.id,
    };
    return res.json({ user, token: signSessionToken(user) });
  }

  return res.status(403).json({
    error: 'Este correo no está registrado en ningún rol. Pídele a tu administrador o gerente que te dé acceso.',
  });
});

// Register/update unified login credential (Admin or Manager creating staff accounts)
app.post('/api/auth/staff', requireRole(['admin', 'gerente']), (req, res) => {
  const actor = (req as Request & { sessionUser?: AuthSessionUser }).sessionUser!;
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const name = String(req.body?.name || '').trim().slice(0, 80);
  const role = req.body?.role as Exclude<UserRole, 'cliente'>;
  const companyId = actor.role === 'gerente' ? actor.companyId : req.body?.companyId;
  const entityId = req.body?.entityId ? String(req.body.entityId) : undefined;

  if (!email.includes('@') || password.length < 6 || !name) {
    return res.status(400).json({ error: 'Completa nombre, correo válido y contraseña (mín. 6 caracteres).' });
  }
  if (actor.role === 'gerente' && !['domiciliario', 'restaurante'].includes(role)) {
    return res.status(403).json({ error: 'El gerente solo puede crear accesos para domiciliarios y restaurantes.' });
  }

  const existing = state.staffInternal.find((s) => s.email.toLowerCase() === email);
  if (existing) {
    existing.passwordHash = hashPassword(password);
    existing.name = name;
    existing.role = role;
    existing.companyId = companyId;
    existing.entityId = entityId;
    existing.active = true;
  } else {
    state.staffInternal.push({
      id: uid('usr'),
      email,
      name,
      role,
      companyId,
      entityId,
      active: true,
      passwordHash: hashPassword(password),
    });
  }

  if (role === 'domiciliario' && entityId) {
    const c = state.couriers.find((x) => x.id === entityId);
    if (c) c.loginEmail = email;
  }
  if (role === 'restaurante' && entityId) {
    const r = state.restaurants.find((x) => x.id === entityId);
    if (r) r.loginEmail = email;
  }
  if (role === 'gerente' && companyId) {
    const comp = state.companies.find((x) => x.id === companyId);
    if (comp) comp.managerEmail = email;
  }

  persistState();
  broadcast({ type: 'state:sync', payload: sanitizeStateForClients() });
  res.status(201).json({ ok: true });
});

// --- PRICING QUOTE ---
app.post('/api/pricing/quote', rateLimit('quote', 90, 60000), async (req, res) => {
  try {
    const { companyId, pickupLocation, dropoffLocation, orderSubtotal } = req.body || {};
    const company = state.companies.find((c) => c.id === companyId);
    if (!company) return res.status(404).json({ error: 'Empresa no encontrada.' });
    if (!isValidLatLng(pickupLocation) || !isValidLatLng(dropoffLocation)) {
      return res.status(400).json({ error: 'Coordenadas de recogida y entrega no válidas.' });
    }
    const referenceQuotes = state.orders
      .filter((o) => o.companyId === company.id && o.status !== 'cancelled')
      .slice(0, 20)
      .map((o) => ({
        pickupToDropKm: o.breakdown.pickupToDropKm,
        bearingDeg: o.breakdown.bearingDeg,
        finalDeliveryFee: o.breakdown.finalDeliveryFee,
      }));
    const breakdown = await calculateDeliveryPrice({
      baseLocation: company.baseLocation,
      pickupLocation,
      dropoffLocation,
      city: company.city,
      sectors: state.sectors,
      pricing: company.pricing,
      orderSubtotal: Number(orderSubtotal || 0),
      referenceQuotes,
      useOsrm: true,
    });
    res.json({ breakdown });
  } catch {
    res.status(500).json({ error: 'No se pudo calcular la tarifa en este momento.' });
  }
});

// --- ORDERS (Guest customers order with ZERO login, blocked if company membership expired!) ---
app.post('/api/orders', rateLimit('orders', 25, 5 * 60000), async (req, res) => {
  try {
    enforceExpiredMemberships();
    const body = req.body || {};
    const company = state.companies.find((c) => c.id === body.companyId || c.slug === body.companySlug);
    if (!company) return res.status(404).json({ error: 'Empresa no encontrada.' });
    if (company.status !== 'active' || !isCompanyMembershipActive(company)) {
      return res.status(403).json({
        error: 'Esta empresa no está disponible temporalmente (membresía semanal vencida o pausada).',
      });
    }

    const customerName = String(body.customerName || '').trim().slice(0, 120);
    if (!customerName) return res.status(400).json({ error: 'Ingresa tu nombre para confirmar el pedido.' });
    if (
      state.blockedEntities.some(
        (b) => b.companyId === company.id && b.type === 'cliente' && b.name.toLowerCase() === customerName.toLowerCase()
      )
    ) {
      return res.status(403).json({ error: 'Este cliente se encuentra bloqueado en esta empresa.' });
    }

    const orderType = body.orderType === 'errand' ? 'errand' : 'restaurant';
    const items = Array.isArray(body.items) ? body.items : [];
    const subtotal =
      orderType === 'errand'
        ? Math.max(0, Number(body.errandBudget || 0))
        : items.reduce((sum: number, it: { price: number; quantity: number }) => sum + Number(it.price) * Number(it.quantity), 0);
    const tipAmount = Math.max(0, Math.round(Number(body.tipAmount || 0)));

    const referenceQuotes = state.orders
      .filter((o) => o.companyId === company.id && o.status !== 'cancelled')
      .slice(0, 20)
      .map((o) => ({
        pickupToDropKm: o.breakdown.pickupToDropKm,
        bearingDeg: o.breakdown.bearingDeg,
        finalDeliveryFee: o.breakdown.finalDeliveryFee,
      }));

    const breakdown = await calculateDeliveryPrice({
      baseLocation: company.baseLocation,
      pickupLocation: body.pickupLocation,
      dropoffLocation: body.dropoffLocation,
      city: company.city,
      sectors: state.sectors,
      pricing: company.pricing,
      orderSubtotal: subtotal,
      referenceQuotes,
      useOsrm: true,
    });

    const deliveryFeeChargedToCustomer =
      company.pricing.deliveryPayer === 'restaurante'
        ? 0
        : company.pricing.deliveryPayer === 'compartido'
        ? Math.round(breakdown.finalDeliveryFee / 2)
        : breakdown.finalDeliveryFee;

    // Coupon validation (server-authoritative)
    const rawCoupon = String(body.deliveryPreferences?.couponCode || '').trim().toUpperCase();
    let discountAmount = 0;
    if (rawCoupon === 'DOMI10') {
      discountAmount = Math.min(3000, Math.round(deliveryFeeChargedToCustomer * 0.1));
    } else if (rawCoupon === 'ENVIO2000') {
      discountAmount = Math.min(deliveryFeeChargedToCustomer, 2000);
    }

    const totalAmount = Math.max(0, subtotal + deliveryFeeChargedToCustomer - discountAmount + tipAmount);
    const paymentMethod = ['efectivo', 'nequi', 'transferencia', 'contraentrega'].includes(body.paymentMethod)
      ? body.paymentMethod
      : 'efectivo';

    // Authoritative cash bill & bank transfer details
    const rawPay = body.paymentDetails || {};
    const paymentDetails = { ...rawPay };
    if (paymentMethod === 'efectivo' || paymentMethod === 'contraentrega') {
      if (rawPay.cashExact) {
        paymentDetails.cashBillAmount = totalAmount;
        paymentDetails.cashChangeNeeded = 0;
      } else if (typeof rawPay.cashBillAmount === 'number' && rawPay.cashBillAmount > 0) {
        if (rawPay.cashBillAmount < totalAmount) {
          return res.status(400).json({
            error: `El billete ingresado ($${rawPay.cashBillAmount.toLocaleString('es-CO')}) es menor al total del pedido ($${totalAmount.toLocaleString('es-CO')}).`,
          });
        }
        paymentDetails.cashChangeNeeded = rawPay.cashBillAmount - totalAmount;
      }
    }

    const orderCode = `${company.logoText}-${Math.floor(1000 + Math.random() * 9000)}`;
    const now = new Date().toISOString();

    const newOrder: DeliveryOrder = {
      id: uid('ord'),
      companyId: company.id,
      companySlug: company.slug,
      orderCode,
      orderType,
      status: orderType === 'errand' ? 'ready' : 'pending_restaurant',
      restaurantId: body.restaurantId,
      restaurantName: body.restaurantName,
      errandDescription: body.errandDescription ? String(body.errandDescription).slice(0, 400) : undefined,
      items,
      subtotal,
      discountAmount,
      tipAmount,
      deliveryFee: breakdown.finalDeliveryFee,
      totalAmount,
      paymentMethod,
      paymentDetails,
      deliveryPreferences: {
        placeType: body.deliveryPreferences?.placeType,
        unitDetail: body.deliveryPreferences?.unitDetail ? String(body.deliveryPreferences.unitDetail).slice(0, 80) : undefined,
        dropInstruction: body.deliveryPreferences?.dropInstruction ? String(body.deliveryPreferences.dropInstruction).slice(0, 120) : undefined,
        recipientName: body.deliveryPreferences?.recipientName ? String(body.deliveryPreferences.recipientName).slice(0, 80) : undefined,
        needsCutlery: Boolean(body.deliveryPreferences?.needsCutlery),
        couponCode: discountAmount > 0 ? rawCoupon : undefined,
        discountAmount,
      },
      customerName,
      customerAddress: String(body.customerAddress || 'Ubicación fijada en mapa').slice(0, 200),
      customerNote: body.customerNote ? String(body.customerNote).slice(0, 240) : undefined,
      pickupLocation: body.pickupLocation,
      dropoffLocation: body.dropoffLocation,
      pickupCode: randomCode4(),
      deliveryCode: randomCode4(),
      prepMinutes: orderType === 'errand' ? 5 : 15,
      scheduledFor: body.scheduledFor || undefined,
      rejectedCourierIds: [],
      breakdown,
      messages: [],
      createdAt: now,
      updatedAt: now,
    };

    if (breakdown.antiErrorCorrected) {
      addAudit(
        company.id,
        'sistema',
        'Validación Anti-Error',
        'Corrección automática de tarifa',
        `${orderCode}: ${breakdown.antiErrorNote}`
      );
    }

    addAudit(
      company.id,
      'cliente',
      customerName,
      'Nuevo pedido creado',
      `${orderCode} · ${orderType === 'errand' ? 'Mandado' : newOrder.restaurantName} · ${paymentMethod}${
        paymentDetails.transferBank ? ` (${paymentDetails.transferBank})` : ''
      }${paymentDetails.cashChangeNeeded ? ` · Cambio $${paymentDetails.cashChangeNeeded.toLocaleString('es-CO')}` : ''}.`
    );

    if (orderType === 'errand') assignNextCourierOffer(newOrder);

    state.orders.unshift(newOrder);
    persistState();

    broadcast({
      type: 'alarm:new_order',
      companyId: company.id,
      payload: {
        orderId: newOrder.id,
        orderCode: newOrder.orderCode,
        restaurantId: newOrder.restaurantId,
        orderType: newOrder.orderType,
        customerName: newOrder.customerName,
      },
    });
    broadcast({ type: 'state:sync', payload: sanitizeStateForClients() });
    res.status(201).json({ order: newOrder });
  } catch {
    res.status(500).json({ error: 'Error al crear el pedido.' });
  }
});

app.post('/api/orders/:orderId/action', (req, res) => {
  const order = state.orders.find((o) => o.id === req.params.orderId);
  if (!order) return res.status(404).json({ error: 'Pedido no encontrado.' });
  const { action, code, prepMinutes, reason, courierId, ratingCourier, ratingRestaurant, location } = req.body || {};
  const viewer = getSessionUser(req);
  const staffActions = new Set([
    'restaurant_accept',
    'restaurant_ready',
    'courier_accept',
    'courier_reject',
    'confirm_pickup',
    'confirm_handoff',
    'report_stranded',
    'confirm_delivery',
  ]);
  if (staffActions.has(String(action))) {
    if (!viewer) {
      return res.status(401).json({ error: 'Inicia sesión para gestionar este pedido.' });
    }
    if (viewer.role !== 'admin' && viewer.companyId !== order.companyId) {
      return res.status(403).json({ error: 'No tienes acceso a pedidos de otra empresa.' });
    }
  }
  const now = new Date().toISOString();

  switch (action) {
    case 'restaurant_accept': {
      order.status = 'preparing';
      order.prepMinutes = Math.max(5, Math.min(90, Number(prepMinutes || 15)));
      addAudit(order.companyId, 'restaurante', order.restaurantName || 'Restaurante', 'Pedido aceptado', `${order.orderCode} en preparación (${order.prepMinutes} min).`);
      if (!order.assignedCourierId && !order.pendingOfferCourierId) assignNextCourierOffer(order);
      break;
    }
    case 'restaurant_ready': {
      order.status = 'ready';
      addAudit(order.companyId, 'restaurante', order.restaurantName || 'Restaurante', 'Pedido listo', `${order.orderCode} listo para recogida.`);
      if (!order.assignedCourierId && !order.pendingOfferCourierId) assignNextCourierOffer(order);
      break;
    }
    case 'courier_accept': {
      const c = state.couriers.find((x) => x.id === courierId);
      if (!c) return res.status(404).json({ error: 'Domiciliario no encontrado.' });
      order.status = order.status === 'stranded' || order.handoffCode ? 'handoff_pending' : 'assigned';
      order.assignedCourierId = c.id;
      order.assignedCourierName = c.name;
      order.pendingOfferCourierId = undefined;
      order.offerExpiresAt = undefined;
      c.status = 'OCUPADO';
      addAudit(order.companyId, 'domiciliario', c.name, 'Pedido aceptado', `${c.name} aceptó ${order.orderCode}.`);
      break;
    }
    case 'courier_reject': {
      if (courierId && !order.rejectedCourierIds.includes(courierId)) order.rejectedCourierIds.push(courierId);
      assignNextCourierOffer(order);
      addAudit(order.companyId, 'domiciliario', 'Domiciliario', 'Oferta rechazada', `Rechazó ${order.orderCode}; pasando al siguiente.`);
      break;
    }
    case 'confirm_pickup': {
      if (String(code || '').trim() !== order.pickupCode) {
        return res.status(400).json({ error: 'Código de recogida incorrecto (4 dígitos del restaurante).' });
      }
      order.status = 'picked_up';
      addAudit(order.companyId, 'domiciliario', order.assignedCourierName || 'Domi', 'Recogida confirmada', `${order.orderCode} recogido.`);
      break;
    }
    case 'confirm_handoff': {
      if (!order.handoffCode || String(code || '').trim() !== order.handoffCode) {
        return res.status(400).json({ error: 'Código de traspaso de 4 dígitos incorrecto.' });
      }
      order.status = 'picked_up';
      order.handoffCode = undefined;
      order.strandedCourierId = undefined;
      order.strandedLocation = undefined;
      addAudit(order.companyId, 'domiciliario', order.assignedCourierName || 'Domi', 'Traspaso confirmado', `${order.orderCode} retomado.`);
      break;
    }
    case 'report_stranded': {
      const prev = state.couriers.find((x) => x.id === order.assignedCourierId);
      if (prev) {
        prev.status = 'VARADO';
        if (location) prev.location = location;
        if (!order.rejectedCourierIds.includes(prev.id)) order.rejectedCourierIds.push(prev.id);
      }
      if (order.status === 'picked_up') {
        order.strandedCourierId = order.assignedCourierId;
        order.strandedLocation = location || prev?.location || order.pickupLocation;
        order.handoffCode = randomCode4();
        order.status = 'stranded';
        order.assignedCourierId = undefined;
        order.assignedCourierName = undefined;
        assignNextCourierOffer(order);
        addAudit(order.companyId, 'domiciliario', prev?.name || 'Domi', 'Varada post-recogida', `Código de traspaso ${order.handoffCode} generado para ${order.orderCode}.`);
      } else {
        order.assignedCourierId = undefined;
        order.assignedCourierName = undefined;
        order.status = 'ready';
        assignNextCourierOffer(order);
        addAudit(order.companyId, 'domiciliario', prev?.name || 'Domi', 'Varada pre-recogida', `${order.orderCode} reasignado automáticamente.`);
      }
      broadcast({
        type: 'alarm:emergency',
        companyId: order.companyId,
        payload: { title: 'Domiciliario varado', detail: `${prev?.name || 'Domi'} reportó varada en ${order.orderCode}.` },
      });
      break;
    }
    case 'confirm_delivery': {
      if (String(code || '').trim() !== order.deliveryCode) {
        return res.status(400).json({ error: 'Código de entrega incorrecto (4 dígitos del cliente).' });
      }
      order.status = 'delivered';
      const c = state.couriers.find((x) => x.id === order.assignedCourierId);
      if (c) {
        c.status = 'LIBRE';
        c.completedToday += 1;
        c.earnedToday += order.breakdown.courierShare + order.tipAmount;
        if (order.paymentMethod === 'efectivo' || order.paymentMethod === 'contraentrega') {
          c.cashToDeliver += order.totalAmount;
        }
        c.location = { ...order.dropoffLocation, label: c.name };
      }
      addAudit(order.companyId, 'domiciliario', order.assignedCourierName || 'Domi', 'Pedido entregado', `${order.orderCode} finalizado.`);
      break;
    }
    case 'cancel': {
      if (order.status === 'delivered') return res.status(400).json({ error: 'No se puede cancelar un pedido entregado.' });
      order.status = 'cancelled';
      order.cancelReason = String(reason || 'Sin motivo').slice(0, 200);
      const c = state.couriers.find((x) => x.id === order.assignedCourierId);
      if (c) c.status = 'LIBRE';
      order.pendingOfferCourierId = undefined;
      addAudit(order.companyId, 'usuario', 'Cancelación', 'Pedido cancelado', `${order.orderCode}: ${order.cancelReason}`);
      break;
    }
    case 'rate': {
      if (ratingCourier) order.ratingCourier = Math.max(1, Math.min(5, Number(ratingCourier)));
      if (ratingRestaurant) order.ratingRestaurant = Math.max(1, Math.min(5, Number(ratingRestaurant)));
      break;
    }
    default:
      return res.status(400).json({ error: 'Acción no reconocida.' });
  }

  order.updatedAt = now;
  persistState();
  broadcast({ type: 'state:sync', payload: sanitizeStateForClients() });
  res.json({ order });
});

app.post('/api/orders/:orderId/messages', rateLimit('chat', 40, 60000), (req, res) => {
  const order = state.orders.find((o) => o.id === req.params.orderId);
  if (!order) return res.status(404).json({ error: 'Pedido no encontrado.' });
  const text = String(req.body?.text || '').trim().slice(0, 600);
  if (!text) return res.status(400).json({ error: 'Mensaje vacío.' });
  const maskedText = text.replace(/\b\d{7,12}\b/g, '[teléfono protegido]');
  const viewer = getSessionUser(req);
  const senderRole: UserRole = viewer ? viewer.role : 'cliente';
  const senderName = viewer ? viewer.name : String(req.body?.senderName || 'Cliente').slice(0, 60);
  const msg = {
    id: uid('msg'),
    orderId: order.id,
    senderRole,
    senderName,
    text: maskedText,
    createdAt: new Date().toISOString(),
  };
  order.messages.push(msg);
  order.updatedAt = new Date().toISOString();
  persistState();
  broadcast({ type: 'chat:message', companyId: order.companyId, payload: msg });
  broadcast({ type: 'state:sync', payload: sanitizeStateForClients() });
  res.status(201).json({ message: msg });
});

app.patch('/api/couriers/:courierId', requireRole(['admin', 'gerente', 'domiciliario']), (req, res) => {
  const actor = (req as Request & { sessionUser?: AuthSessionUser }).sessionUser!;
  const c = state.couriers.find((x) => x.id === req.params.courierId);
  if (!c) return res.status(404).json({ error: 'Domiciliario no encontrado.' });
  if (actor.role !== 'admin' && actor.companyId !== c.companyId) {
    return res.status(403).json({ error: 'No tienes permiso sobre domiciliarios de otra empresa.' });
  }
  if (actor.role === 'domiciliario' && actor.entityId && actor.entityId !== c.id) {
    return res.status(403).json({ error: 'Solo puedes actualizar tu propio perfil.' });
  }
  const body = req.body || {};
  const allowedStatuses: CourierStatus[] = ['LIBRE', 'OCUPADO', 'EN_PROBLEMA', 'VARADO', 'DESCANSO', 'NO_DISPONIBLE'];
  if (body.status && allowedStatuses.includes(body.status as CourierStatus)) {
    c.status = body.status as CourierStatus;
  }
  if (body.location && isValidLatLng(body.location)) {
    c.location = { lat: Number(body.location.lat), lng: Number(body.location.lng), label: c.name };
    c.lastLocationShareAt = new Date().toISOString();
  }
  if (typeof body.phoneAuthorizedByCourier === 'boolean') {
    c.phoneAuthorizedByCourier = body.phoneAuthorizedByCourier;
    if (!body.phoneAuthorizedByCourier) c.phoneReleasedByManager = false;
  }
  if (typeof body.phoneReleasedByManager === 'boolean') {
    if (actor.role !== 'admin' && actor.role !== 'gerente') {
      return res.status(403).json({ error: 'Solo el gerente puede liberar el número de contacto.' });
    }
    if (body.phoneReleasedByManager && !c.phoneAuthorizedByCourier) {
      return res.status(403).json({ error: 'El domiciliario no ha autorizado liberar su número.' });
    }
    c.phoneReleasedByManager = body.phoneReleasedByManager;
  }
  if (typeof body.emergencyActive === 'boolean') {
    c.emergencyActive = body.emergencyActive;
    if (body.emergencyActive) {
      addAudit(c.companyId, 'domiciliario', c.name, 'EMERGENCIA SOS', `${c.name} activó alerta SOS.`);
      broadcast({
        type: 'alarm:emergency',
        companyId: c.companyId,
        payload: { title: 'Emergencia SOS Domiciliario', detail: `${c.name} activó alerta en vivo.` },
      });
    }
  }
  if (typeof body.isBlocked === 'boolean') {
    if (actor.role !== 'admin' && actor.role !== 'gerente') {
      return res.status(403).json({ error: 'Solo admin o gerente puede bloquear domiciliarios.' });
    }
    c.isBlocked = body.isBlocked;
    if (body.isBlocked) c.status = 'NO_DISPONIBLE';
  }
  persistState();
  broadcast({ type: 'state:sync', payload: sanitizeStateForClients() });
  res.json({ courier: c });
});

// --- MEMBERSHIP PLANS (Admin General only) ---
app.post('/api/membership-plans', requireRole(['admin']), (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim().slice(0, 80);
  const price = Math.max(0, Math.round(Number(b.price || 0)));
  const includes = Array.isArray(b.includes)
    ? b.includes.map((s: unknown) => String(s).trim()).filter(Boolean)
    : String(b.includes || '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
  if (!name || price <= 0) {
    return res.status(400).json({ error: 'Nombre y precio mayor a 0 son obligatorios.' });
  }
  const plan: MembershipPlan = {
    id: uid('mplan'),
    name,
    price,
    durationDays: 7, // Weekly strictly per company
    includes: includes.length > 0 ? includes : ['Acceso completo para toda la empresa por 7 días'],
    active: true,
    createdAt: new Date().toISOString(),
  };
  state.membershipPlans.push(plan);
  persistState();
  broadcast({ type: 'state:sync', payload: sanitizeStateForClients() });
  res.status(201).json({ plan });
});

// Assign / Renew 7-day Weekly Membership to a whole COMPANY (Admin General only)
app.post('/api/companies/:companyId/membership', requireRole(['admin']), (req, res) => {
  const adminUser = (req as Request & { sessionUser?: AuthSessionUser }).sessionUser!;
  const company = state.companies.find((c) => c.id === req.params.companyId);
  if (!company) return res.status(404).json({ error: 'Empresa no encontrada.' });
  const plan = state.membershipPlans.find((p) => p.id === req.body?.planId);
  if (!plan) return res.status(404).json({ error: 'Plan semanal no encontrado.' });

  const now = Date.now();
  const isRenewal = Boolean(company.membership);
  const currentExp = company.membership ? new Date(company.membership.expiresAt).getTime() : 0;
  // If still active, stack +7 days from current expiry; otherwise start right now
  const startMs = currentExp > now ? currentExp : now;
  const expiresMs = startMs + WEEK_MS;
  const startedAt = new Date(currentExp > now ? company.membership!.startedAt : now).toISOString();
  const expiresAt = new Date(expiresMs).toISOString();

  company.membership = {
    planId: plan.id,
    planName: plan.name,
    price: plan.price,
    startedAt,
    expiresAt,
    assignedBy: adminUser.name,
    active: true,
  };
  company.status = 'active'; // Automatically reactivates the whole company!

  addMembershipLog({
    companyId: company.id,
    companyName: company.name,
    managerName: company.managerName,
    planId: plan.id,
    planName: plan.name,
    price: plan.price,
    startedAt: new Date(startMs).toISOString(),
    expiresAt,
    assignedBy: adminUser.name,
    action: isRenewal ? 'renovada' : 'asignada',
  });
  addAudit(
    company.id,
    'admin',
    adminUser.name,
    isRenewal ? 'Membresía renovada (+7 días)' : 'Membresía asignada (7 días)',
    `${plan.name} por $${plan.price.toLocaleString('es-CO')} COP. Activa hasta ${new Date(expiresAt).toLocaleDateString('es-CO')}.`
  );

  persistState();
  broadcast({ type: 'state:sync', payload: sanitizeStateForClients() });
  res.json({ company });
});

// Expire membership now (Admin testing / manual enforcement)
app.post('/api/companies/:companyId/membership/expire', requireRole(['admin']), (req, res) => {
  const adminUser = (req as Request & { sessionUser?: AuthSessionUser }).sessionUser!;
  const company = state.companies.find((c) => c.id === req.params.companyId);
  if (!company) return res.status(404).json({ error: 'Empresa no encontrada.' });
  const nowIso = new Date(Date.now() - 1000).toISOString();
  if (company.membership) {
    company.membership.expiresAt = nowIso;
    company.membership.active = false;
    addMembershipLog({
      companyId: company.id,
      companyName: company.name,
      managerName: company.managerName,
      planId: company.membership.planId,
      planName: company.membership.planName,
      price: company.membership.price,
      startedAt: company.membership.startedAt,
      expiresAt: nowIso,
      assignedBy: adminUser.name,
      action: 'expirada_manual',
    });
  }
  company.status = 'paused';
  addAudit(company.id, 'admin', adminUser.name, 'Membresía expirada manualmente', `${company.name} quedó pausada hasta nueva activación semanal.`);
  persistState();
  broadcast({ type: 'state:sync', payload: sanitizeStateForClients() });
  res.json({ company });
});

// --- COMPANY, SECTORS, STAFF CREATION ---
app.patch('/api/companies/:companyId', requireRole(['admin', 'gerente']), (req, res) => {
  const actor = (req as Request & { sessionUser?: AuthSessionUser }).sessionUser!;
  const company = state.companies.find((c) => c.id === req.params.companyId);
  if (!company) return res.status(404).json({ error: 'Empresa no encontrada.' });
  if (actor.role === 'gerente' && actor.companyId !== company.id) {
    return res.status(403).json({ error: 'Solo puedes modificar tu propia empresa.' });
  }
  const body = req.body || {};
  if (body.pricing) company.pricing = { ...company.pricing, ...body.pricing };
  if (body.baseLocation) company.baseLocation = body.baseLocation;
  if (body.baseAddress) company.baseAddress = String(body.baseAddress).slice(0, 200);
  if (body.primaryColor) company.primaryColor = String(body.primaryColor).slice(0, 20);
  if (actor.role === 'admin' && body.status && ['active', 'paused', 'blocked'].includes(body.status)) {
    company.status = body.status;
  }
  addAudit(company.id, actor.role, actor.name, 'Configuración actualizada', `Ajustes de ${company.name} guardados.`);
  persistState();
  broadcast({ type: 'state:sync', payload: sanitizeStateForClients() });
  res.json({ company });
});

app.post('/api/companies', requireRole(['admin']), (req, res) => {
  const actor = (req as Request & { sessionUser?: AuthSessionUser }).sessionUser!;
  const b = req.body || {};
  const name = String(b.name || '').trim();
  const city = String(b.city || 'Villavicencio').trim();
  if (!name) return res.status(400).json({ error: 'Nombre obligatorio.' });
  const baseSlug =
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'empresa';
  let slug = baseSlug;
  let counter = 2;
  while (state.companies.some((c) => c.slug === slug)) slug = `${baseSlug}-${counter++}`;

  const citySector = state.sectors.find((s) => s.city.toLowerCase() === city.toLowerCase());
  const defaultLoc = citySector
    ? { lat: citySector.centerLat, lng: citySector.centerLng, label: `Oficina ${name}` }
    : { lat: 4.1398, lng: -73.6215, label: `Oficina ${name}` };

  const selectedPlan = state.membershipPlans.find((p) => p.id === b.membershipPlanId) || state.membershipPlans[0];
  const nowIso = new Date().toISOString();
  const expiresIso = new Date(Date.now() + WEEK_MS).toISOString();
  const managerEmail = String(b.managerEmail || `gerencia@${slug}.co`).trim().toLowerCase();

  const newCompany: Company = {
    id: uid('comp'),
    slug,
    name,
    tagline: b.tagline || `Domicilios confiables en ${city}`,
    city,
    country: b.country || state.country,
    currency: b.currency || state.currency,
    status: 'active',
    plan: b.plan || 'pro',
    primaryColor: b.primaryColor || '#FF4D2D',
    secondaryColor: b.secondaryColor || '#10B981',
    logoText: name.split(' ').map((w: string) => w[0]).join('').slice(0, 2).toUpperCase(),
    managerName: b.managerName || 'Gerente General',
    managerEmail,
    managerUid: uid('mgr'),
    baseLocation: defaultLoc,
    baseAddress: b.baseAddress || `Oficina Principal, ${city}`,
    pricing: {
      pricePerKm: 1800,
      sameSectorPrice: 4000,
      nearSectorPrice: 5500,
      farSectorPrice: 8000,
      enableReturnCharge: true,
      returnPercentage: 55,
      enableFarToFar: true,
      farToFarPercent: 30,
      farThresholdKm: 2.5,
      enableRainSurcharge: false,
      rainPercent: 25,
      enableNightSurcharge: false,
      nightPercent: 20,
      enablePeakSurcharge: false,
      peakPercent: 15,
      roundingUnit: 500,
      companyPercent: 20,
      courierPercent: 80,
      restaurantCommissionPercent: 12,
      deliveryPayer: 'cliente',
    },
    membership: selectedPlan
      ? {
          planId: selectedPlan.id,
          planName: selectedPlan.name,
          price: selectedPlan.price,
          startedAt: nowIso,
          expiresAt: expiresIso,
          assignedBy: actor.name,
          active: true,
        }
      : undefined,
    createdAt: nowIso,
  };

  state.companies.push(newCompany);
  if (b.managerPassword && String(b.managerPassword).length >= 6) {
    state.staffInternal.push({
      id: uid('usr'),
      email: managerEmail,
      name: newCompany.managerName,
      role: 'gerente',
      companyId: newCompany.id,
      active: true,
      passwordHash: hashPassword(String(b.managerPassword)),
    });
  }
  if (selectedPlan) {
    addMembershipLog({
      companyId: newCompany.id,
      companyName: newCompany.name,
      managerName: newCompany.managerName,
      planId: selectedPlan.id,
      planName: selectedPlan.name,
      price: selectedPlan.price,
      startedAt: nowIso,
      expiresAt: expiresIso,
      assignedBy: actor.name,
      action: 'asignada',
    });
  }
  addAudit(newCompany.id, 'admin', actor.name, 'Empresa registrada', `Enlace único /${slug} con membresía inicial de 7 días.`);
  persistState();
  broadcast({ type: 'state:sync', payload: sanitizeStateForClients() });
  res.status(201).json({ company: newCompany });
});

app.post('/api/sectors', requireRole(['admin']), (req, res) => {
  const b = req.body || {};
  const city = String(b.city || '').trim().slice(0, 60);
  const name = String(b.name || '').trim().slice(0, 60);
  if (!city || !name) return res.status(400).json({ error: 'Ciudad y nombre del sector obligatorios.' });
  const centerLat = Number(b.centerLat);
  const centerLng = Number(b.centerLng);
  if (!isValidLatLng({ lat: centerLat, lng: centerLng })) {
    return res.status(400).json({ error: 'Coordenadas del sector no válidas.' });
  }
  const exists = state.sectors.find(
    (s) => s.city.toLowerCase() === city.toLowerCase() && s.name.toLowerCase() === name.toLowerCase()
  );
  if (exists) {
    exists.zoneType = ['same', 'near', 'far'].includes(b.zoneType) ? b.zoneType : exists.zoneType;
    exists.centerLat = centerLat;
    exists.centerLng = centerLng;
    exists.radiusKm = Math.max(0.3, Math.min(20, Number(b.radiusKm || exists.radiusKm)));
    exists.color = exists.zoneType === 'same' ? '#10B981' : exists.zoneType === 'far' ? '#F59E0B' : '#3B82F6';
    persistState();
    broadcast({ type: 'state:sync', payload: sanitizeStateForClients() });
    return res.json({ sector: exists });
  }
  const sector: CitySector = {
    id: uid('sec'),
    city,
    country: String(b.country || state.country).trim().slice(0, 60),
    name,
    zoneType: ['same', 'near', 'far'].includes(b.zoneType) ? b.zoneType : 'near',
    centerLat,
    centerLng,
    radiusKm: Math.max(0.3, Math.min(20, Number(b.radiusKm || 1.2))),
    color: b.zoneType === 'same' ? '#10B981' : b.zoneType === 'far' ? '#F59E0B' : '#3B82F6',
  };
  state.sectors.push(sector);
  persistState();
  broadcast({ type: 'state:sync', payload: sanitizeStateForClients() });
  res.status(201).json({ sector });
});

app.delete('/api/sectors/:sectorId', requireRole(['admin']), (req, res) => {
  const idx = state.sectors.findIndex((s) => s.id === req.params.sectorId);
  if (idx === -1) return res.status(404).json({ error: 'Sector no encontrado.' });
  const [removed] = state.sectors.splice(idx, 1);
  persistState();
  broadcast({ type: 'state:sync', payload: sanitizeStateForClients() });
  res.json({ removed });
});

app.post('/api/restaurants', requireRole(['admin', 'gerente']), (req, res) => {
  const actor = (req as Request & { sessionUser?: AuthSessionUser }).sessionUser!;
  const b = req.body || {};
  const companyId = actor.role === 'gerente' ? actor.companyId : b.companyId;
  const company = state.companies.find((c) => c.id === companyId);
  if (!company) return res.status(404).json({ error: 'Empresa no encontrada.' });
  const restId = uid('rest');
  const loginEmail = b.loginEmail ? String(b.loginEmail).trim().toLowerCase() : undefined;
  const rest: Restaurant = {
    id: restId,
    companyId: company.id,
    name: String(b.name || '').trim(),
    category: String(b.category || 'Comida Rápida'),
    description: String(b.description || 'Aliado registrado en la plataforma.'),
    image: b.image || '/src/assets/images/rest_burgers_artisan_1798213318910.jpg',
    rating: 5.0,
    avgPrepMinutes: Number(b.avgPrepMinutes || 18),
    address: String(b.address || company.baseAddress),
    location: b.location || { lat: company.baseLocation.lat + 0.002, lng: company.baseLocation.lng - 0.001, label: String(b.name) },
    isOpen: true,
    phonePrivate: String(b.phone || '3000000000'),
    loginEmail,
    menu: [
      { id: uid('m'), name: 'Combo Especial de la Casa', description: 'Plato principal + acompañante + bebida.', price: 25000, category: 'Especiales', available: true },
    ],
  };
  state.restaurants.push(rest);
  if (loginEmail && b.loginPassword && String(b.loginPassword).length >= 6) {
    state.staffInternal.push({
      id: uid('usr'),
      email: loginEmail,
      name: rest.name,
      role: 'restaurante',
      companyId: company.id,
      entityId: restId,
      active: true,
      passwordHash: hashPassword(String(b.loginPassword)),
    });
  }
  addAudit(company.id, actor.role, actor.name, 'Restaurante registrado', `${rest.name} añadido como aliado.`);
  persistState();
  broadcast({ type: 'state:sync', payload: sanitizeStateForClients() });
  res.status(201).json({ restaurant: { ...rest, phonePrivate: 'OCULTO' } });
});

app.post('/api/couriers', requireRole(['admin', 'gerente']), (req, res) => {
  const actor = (req as Request & { sessionUser?: AuthSessionUser }).sessionUser!;
  const b = req.body || {};
  const companyId = actor.role === 'gerente' ? actor.companyId : b.companyId;
  const company = state.companies.find((c) => c.id === companyId);
  if (!company) return res.status(404).json({ error: 'Empresa no encontrada.' });
  const courierId = uid('domi');
  const loginEmail = b.loginEmail ? String(b.loginEmail).trim().toLowerCase() : undefined;
  const courier: Courier = {
    id: courierId,
    companyId: company.id,
    name: String(b.name || '').trim(),
    vehicle: ['Moto', 'Bicicleta', 'Auto'].includes(b.vehicle) ? b.vehicle : 'Moto',
    plate: String(b.plate || 'SIN-PLACA').toUpperCase(),
    status: 'LIBRE',
    location: { lat: company.baseLocation.lat + 0.001, lng: company.baseLocation.lng + 0.001, label: String(b.name) },
    rating: 5.0,
    completedToday: 0,
    earnedToday: 0,
    cashToDeliver: 0,
    phonePrivate: String(b.phone || '3000000000'),
    loginEmail,
    phoneAuthorizedByCourier: false,
    phoneReleasedByManager: false,
    isBlocked: false,
    emergencyActive: false,
  };
  state.couriers.push(courier);
  if (loginEmail && b.loginPassword && String(b.loginPassword).length >= 6) {
    state.staffInternal.push({
      id: uid('usr'),
      email: loginEmail,
      name: courier.name,
      role: 'domiciliario',
      companyId: company.id,
      entityId: courierId,
      active: true,
      passwordHash: hashPassword(String(b.loginPassword)),
    });
  }
  addAudit(company.id, actor.role, actor.name, 'Domiciliario registrado', `${courier.name} (${courier.vehicle} · ${courier.plate}).`);
  persistState();
  broadcast({ type: 'state:sync', payload: sanitizeStateForClients() });
  res.status(201).json({ courier: { ...courier, phonePrivate: 'OCULTO' } });
});

app.post('/api/blocked', requireRole(['admin', 'gerente']), (req, res) => {
  const actor = (req as Request & { sessionUser?: AuthSessionUser }).sessionUser!;
  const b = req.body || {};
  const companyId = actor.role === 'gerente' ? actor.companyId : b.companyId;
  if (!companyId || !b.name) return res.status(400).json({ error: 'Datos incompletos.' });
  const entity = {
    id: uid('blk'),
    companyId: String(companyId),
    type: b.type === 'domiciliario' ? ('domiciliario' as const) : ('cliente' as const),
    name: String(b.name).trim(),
    reason: String(b.reason || 'Incumplimiento').slice(0, 200),
    createdAt: new Date().toISOString(),
  };
  state.blockedEntities.unshift(entity);
  addAudit(entity.companyId, actor.role, actor.name, 'Usuario bloqueado', `${entity.type}: ${entity.name} — ${entity.reason}`);
  persistState();
  broadcast({ type: 'state:sync', payload: sanitizeStateForClients() });
  res.status(201).json({ blocked: entity });
});

app.patch('/api/platform', requireRole(['admin']), (req, res) => {
  const { country, currency } = req.body || {};
  if (country) state.country = String(country).slice(0, 60);
  if (currency) state.currency = String(currency).slice(0, 10).toUpperCase();
  persistState();
  broadcast({ type: 'state:sync', payload: sanitizeStateForClients() });
  res.json({ country: state.country, currency: state.currency });
});

async function start() {
  if (process.env.NODE_ENV !== 'production') {
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheets = new Map();
export function updateStyle(id, content) {
  let style = sheets.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    sheets.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = sheets.get(id);
  if (style) {
    document.head.removeChild(style);
    sheets.delete(id);
  }
}
export function injectQuery(url) { return url; }
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {}
`);
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, ws: false, hmr: false, watch: null },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`DomiYa server listening on http://localhost:${PORT}`);
  });
}

start();
