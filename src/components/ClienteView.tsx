import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  MapPin,
  MessageCircle,
  Package,
  Plus,
  Minus,
  RotateCcw,
  Search,
  ShoppingBag,
  Star,
  Store,
  X,
  CheckCircle2,
  AlertCircle,
  ShoppingBasket,
  Pill,
  FileText,
  Box,
  Sparkles,
  Banknote,
  Building2,
  Tag,
  LocateFixed,
} from 'lucide-react';
import type {
  CitySector,
  Company,
  Courier,
  DeliveryOrder,
  GeoPoint,
  LoyaltyCard,
  MenuItem,
  OrderItem,
  PaymentMethod,
  PriceBreakdown,
  Restaurant,
  SavedAddress,
} from '../lib/types';
import { calculateDeliveryPrice, formatCOPShort, haversineKm } from '../lib/pricing';
import { LiveMap } from './LiveMap';
import { InAppComms } from './InAppComms';
import { LoyaltyStampCard } from './LoyaltyStampCard';

interface ClienteViewProps {
  company: Company;
  sectors: CitySector[];
  restaurants: Restaurant[];
  couriers: Courier[];
  orders: DeliveryOrder[];
  loyaltyCards: LoyaltyCard[];
  darkMode: boolean;
  onCreateOrder: (payload: Record<string, unknown>) => Promise<DeliveryOrder>;
  onOrderAction: (orderId: string, body: Record<string, unknown>) => Promise<void>;
  onSendMessage: (orderId: string, text: string) => Promise<void>;
}

const ORDER_STATUS_LABELS: Record<DeliveryOrder['status'], { label: string }> = {
  pending_restaurant: { label: 'Esperando al restaurante' },
  preparing: { label: 'Preparando tu pedido' },
  ready: { label: 'Listo para recoger' },
  assigned: { label: 'Domiciliario en camino al local' },
  picked_up: { label: 'En camino hacia ti' },
  stranded: { label: 'Reasignando domiciliario por novedad' },
  handoff_pending: { label: 'Nuevo domiciliario recibiendo pedido' },
  delivered: { label: 'Entregado' },
  cancelled: { label: 'Cancelado' },
};

const QUICK_DESTINATIONS: { label: string; address: string; lat: number; lng: number }[] = [
  { label: 'Pasollano (cerca)', address: 'Barrio Pasollano, Villavicencio', lat: 4.1325, lng: -73.6148 },
  { label: 'Centro', address: 'Parque Los Libertadores, Centro', lat: 4.1515, lng: -73.6368 },
  { label: 'La Vanguardia (lejos)', address: 'Sector La Vanguardia, vía Restrepo', lat: 4.1726, lng: -73.6184 },
  { label: 'Ciudad Porfía (sur)', address: 'Ciudad Porfía, Villavicencio', lat: 4.0935, lng: -73.6435 },
  { label: 'Fuera de sector', address: 'Vía Acacías km 6 (fuera de sector)', lat: 4.0812, lng: -73.6712 },
];

const FREQUENT_FAVORS = [
  {
    id: 'mercado',
    label: 'Mercado',
    icon: ShoppingBasket,
    description: 'Comprar mercado básico en supermercado cercano y llevarlo a casa.',
    budget: '50000',
    pickupLabel: 'Supermercado local',
  },
  {
    id: 'farmacia',
    label: 'Farmacia',
    icon: Pill,
    description: 'Comprar medicamentos de venta libre en droguería y entregar en portería.',
    budget: '25000',
    pickupLabel: 'Droguería cercana',
  },
  {
    id: 'documentos',
    label: 'Documentos',
    icon: FileText,
    description: 'Recoger sobre o documentos importantes y entregar personalmente.',
    budget: '0',
    pickupLabel: 'Punto de recogida documentos',
  },
  {
    id: 'paquetes',
    label: 'Paquetes',
    icon: Box,
    description: 'Envío de paquete pequeño o encomienda urbana con código de seguridad.',
    budget: '0',
    pickupLabel: 'Origen del paquete',
  },
];

const COLOMBIAN_BANKS = [
  'Bancolombia',
  'Nequi',
  'Daviplata',
  'Davivienda',
  'Banco de Bogotá',
  'BBVA',
  'PSE / Llave Bre-B',
  'Otro banco',
];

const PLACE_TYPES: Array<'Casa' | 'Apartamento' | 'Oficina' | 'Portería' | 'Local'> = [
  'Casa',
  'Apartamento',
  'Oficina',
  'Portería',
  'Local',
];

export const ClienteView: React.FC<ClienteViewProps> = ({
  company,
  sectors,
  restaurants,
  couriers,
  orders,
  loyaltyCards,
  darkMode,
  onCreateOrder,
  onOrderAction,
  onSendMessage,
}) => {
  const [subTab, setSubTab] = useState<'restaurantes' | 'mapa' | 'mandado' | 'pedidos'>('restaurantes');
  const [category, setCategory] = useState<string>('Todos');
  const [search, setSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [selectedRest, setSelectedRest] = useState<Restaurant | null>(null);
  const [cart, setCart] = useState<OrderItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);

  // Customer info & saved history
  const [customerName, setCustomerName] = useState(() => localStorage.getItem('domiya_customer_name') || '');
  const [customerAddress, setCustomerAddress] = useState('Barrio Pasollano, Villavicencio');
  const [customerNote, setCustomerNote] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('efectivo');

  // Advanced Payment Details
  const [cashExact, setCashExact] = useState(false);
  const [cashBillAmount, setCashBillAmount] = useState<number>(50000);
  const [transferBank, setTransferBank] = useState('Bancolombia');
  const [transferRef, setTransferRef] = useState('');
  const [transferAccountHolder, setTransferAccountHolder] = useState('');

  // Delivery Preferences & Extras
  const [placeType, setPlaceType] = useState<'Casa' | 'Apartamento' | 'Oficina' | 'Portería' | 'Local'>('Casa');
  const [unitDetail, setUnitDetail] = useState('');
  const [dropInstruction, setDropInstruction] = useState('Tocar timbre / avisar al llegar');
  const [recipientName, setRecipientName] = useState('');
  const [needsCutlery, setNeedsCutlery] = useState(true);
  const [couponCode, setCouponCode] = useState('');
  const [useLoyaltyReward, setUseLoyaltyReward] = useState(false);

  const [tipAmount, setTipAmount] = useState(0);
  const [scheduledFor, setScheduledFor] = useState('');
  const [errandDescription, setErrandDescription] = useState('');
  const [errandBudget, setErrandBudget] = useState('20000');

  const [pickupLocation, setPickupLocation] = useState<GeoPoint>(company.baseLocation);
  const [dropoffLocation, setDropoffLocation] = useState<GeoPoint>({
    lat: 4.1325,
    lng: -73.6148,
    label: 'Pasollano',
  });
  const [pickMode, setPickMode] = useState<'pickup' | 'dropoff' | null>('dropoff');

  const [quote, setQuote] = useState<PriceBreakdown | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('domiya_saved_addresses') || '[]');
    } catch {
      return [];
    }
  });

  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [myOrderCodes, setMyOrderCodes] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem('domiya_order_codes') || '{}');
    } catch {
      return {};
    }
  });
  const [chatOrder, setChatOrder] = useState<DeliveryOrder | null>(null);
  const [cancelOrderId, setCancelOrderId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [gpsError, setGpsError] = useState<string | null>(null);

  const handleUseMyGps = () => {
    setGpsError(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('error');
      setGpsError('Tu navegador no permite obtener ubicación GPS.');
      return;
    }
    setGpsStatus('loading');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const pt: GeoPoint = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          label: 'Mi ubicación GPS',
        };
        setDropoffLocation(pt);
        setCustomerAddress(`Mi GPS (${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)})`);
        setPickMode('dropoff');
        setGpsStatus('idle');
      },
      () => {
        setGpsStatus('error');
        setGpsError('No pudimos leer tu GPS. Revisa los permisos de ubicación.');
      },
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 15000 }
    );
  };

  const categories = useMemo(() => ['Todos', ...Array.from(new Set(restaurants.map((r) => r.category)))], [restaurants]);

  // Nearby restaurants sorted dynamically by distance from dropoff pin
  const nearbyRestaurants = useMemo(() => {
    return [...restaurants]
      .map((r) => ({ ...r, distKm: haversineKm(r.location, dropoffLocation) }))
      .sort((a, b) => a.distKm - b.distKm);
  }, [restaurants, dropoffLocation]);

  const filteredRests = useMemo(() => {
    return nearbyRestaurants.filter((r) => {
      const okCat = category === 'Todos' || r.category === category;
      const q = search.trim().toLowerCase();
      const okSearch =
        !q ||
        r.name.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        r.menu.some((m) => m.name.toLowerCase().includes(q));
      return okCat && okSearch;
    });
  }, [nearbyRestaurants, category, search]);

  // Popular items computed from real company orders + top menu highlights
  const popularItems = useMemo(() => {
    const counts = new Map<string, { rest: Restaurant; item: MenuItem; count: number }>();
    orders.forEach((o) => {
      const rest = restaurants.find((r) => r.id === o.restaurantId);
      if (!rest) return;
      o.items.forEach((it) => {
        const menuItem = rest.menu.find((m) => m.id === it.menuItemId);
        if (!menuItem) return;
        const prev = counts.get(menuItem.id);
        counts.set(menuItem.id, { rest, item: menuItem, count: (prev?.count || 0) + it.quantity });
      });
    });
    if (counts.size < 4) {
      restaurants.forEach((r) => {
        if (r.menu[0] && !counts.has(r.menu[0].id)) {
          counts.set(r.menu[0].id, { rest: r, item: r.menu[0], count: 1 });
        }
      });
    }
    return Array.from(counts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 4);
  }, [orders, restaurants]);

  // Live autocomplete suggestions while typing
  const searchSuggestions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    const results: { id: string; label: string; sub: string; action: () => void }[] = [];

    restaurants.forEach((r) => {
      if (r.name.toLowerCase().includes(q) || r.category.toLowerCase().includes(q)) {
        results.push({
          id: `r-${r.id}`,
          label: r.name,
          sub: `Restaurante · ${r.category}`,
          action: () => {
            setSelectedRest(r);
            setSubTab('restaurantes');
            setSearchFocused(false);
          },
        });
      }
      r.menu.forEach((m) => {
        if (m.name.toLowerCase().includes(q)) {
          results.push({
            id: `m-${m.id}`,
            label: m.name,
            sub: `${r.name} · ${formatCOPShort(m.price)}`,
            action: () => {
              addToCart(r, m);
              setSubTab('restaurantes');
              setSearchFocused(false);
              setCartOpen(true);
            },
          });
        }
      });
    });

    FREQUENT_FAVORS.forEach((f) => {
      if (f.label.toLowerCase().includes(q) || f.description.toLowerCase().includes(q)) {
        results.push({
          id: `f-${f.id}`,
          label: `Mandado: ${f.label}`,
          sub: f.description,
          action: () => {
            applyFavorSuggestion(f);
            setSearchFocused(false);
          },
        });
      }
    });

    return results.slice(0, 6);
  }, [search, restaurants]);

  const subtotal = useMemo(() => cart.reduce((sum, it) => sum + it.price * it.quantity, 0), [cart]);

  const effectivePickup = useMemo<GeoPoint>(() => {
    if (subTab === 'mandado') return pickupLocation;
    if (selectedRest) return selectedRest.location;
    if (cart.length > 0) {
      const r = restaurants.find((x) => x.menu.some((m) => m.id === cart[0].menuItemId));
      if (r) return r.location;
    }
    return company.baseLocation;
  }, [subTab, pickupLocation, selectedRest, cart, restaurants, company.baseLocation]);

  useEffect(() => {
    let cancelled = false;
    // 1. Instant 0ms local calculation based on sector minimum + route + empty return
    calculateDeliveryPrice({
      baseLocation: company.baseLocation,
      pickupLocation: effectivePickup,
      dropoffLocation,
      city: company.city,
      sectors,
      pricing: company.pricing,
      orderSubtotal: subTab === 'mandado' ? Number(errandBudget || 0) : subtotal,
      useOsrm: false,
    })
      .then((instant) => {
        if (!cancelled) setQuote(instant);
      })
      .catch(() => {});

    // 2. Refine in background with real OSRM street route from server
    const run = async () => {
      setQuoteLoading(true);
      try {
        const res = await fetch('/api/pricing/quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            companyId: company.id,
            pickupLocation: effectivePickup,
            dropoffLocation,
            orderSubtotal: subTab === 'mandado' ? Number(errandBudget || 0) : subtotal,
          }),
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data?.breakdown) setQuote(data.breakdown);
      } finally {
        if (!cancelled) setQuoteLoading(false);
      }
    };
    const timer = setTimeout(run, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    company.id,
    company.city,
    company.baseLocation.lat,
    company.baseLocation.lng,
    company.pricing,
    sectors,
    effectivePickup.lat,
    effectivePickup.lng,
    dropoffLocation.lat,
    dropoffLocation.lng,
    subtotal,
    subTab,
    errandBudget,
  ]);

  const activeCartRest = useMemo(() => {
    if (selectedRest) return selectedRest;
    if (cart.length > 0) return restaurants.find((r) => r.menu.some((m) => m.id === cart[0].menuItemId)) || null;
    return null;
  }, [selectedRest, cart, restaurants]);

  const activeLoyaltyCard = useMemo(() => {
    if (!activeCartRest) return null;
    const key = customerName.trim().toLowerCase();
    if (!key) return null;
    return (
      loyaltyCards.find(
        (c) => c.companyId === company.id && c.restaurantId === activeCartRest.id && c.customerKey === key
      ) || null
    );
  }, [loyaltyCards, company.id, activeCartRest, customerName]);

  const customerDeliveryCharge = quote
    ? company.pricing.deliveryPayer === 'restaurante'
      ? 0
      : company.pricing.deliveryPayer === 'compartido'
      ? Math.round(quote.finalDeliveryFee / 2)
      : quote.finalDeliveryFee
    : 0;

  const couponDiscount = useMemo(() => {
    const code = couponCode.trim().toUpperCase();
    if (code === 'DOMI10') return Math.min(3000, Math.round(customerDeliveryCharge * 0.1));
    if (code === 'ENVIO2000') return Math.min(customerDeliveryCharge, 2000);
    return 0;
  }, [couponCode, customerDeliveryCharge]);

  const effectiveSubtotal = subTab === 'mandado' ? Math.max(0, Number(errandBudget || 0)) : subtotal;
  const loyaltyDiscount =
    subTab !== 'mandado' && useLoyaltyReward && activeLoyaltyCard?.rewardReady
      ? Math.round(effectiveSubtotal * 0.5)
      : 0;
  const grandTotal = Math.max(0, effectiveSubtotal + customerDeliveryCharge - couponDiscount - loyaltyDiscount + tipAmount);
  const cashChangeNeeded = cashExact ? 0 : Math.max(0, cashBillAmount - grandTotal);

  const addToCart = (rest: Restaurant, item: MenuItem) => {
    if (cart.length > 0 && !rest.menu.some((m) => m.id === cart[0].menuItemId)) {
      setCart([{ menuItemId: item.id, name: item.name, price: item.price, quantity: 1 }]);
    } else {
      setCart((prev) => {
        const existing = prev.find((p) => p.menuItemId === item.id);
        if (existing) return prev.map((p) => (p.menuItemId === item.id ? { ...p, quantity: p.quantity + 1 } : p));
        return [...prev, { menuItemId: item.id, name: item.name, price: item.price, quantity: 1 }];
      });
    }
    setSelectedRest(rest);
  };

  const applyFavorSuggestion = (favor: (typeof FREQUENT_FAVORS)[number]) => {
    setErrandDescription(favor.description);
    setErrandBudget(favor.budget);
    setPickupLocation({
      lat: company.baseLocation.lat + 0.002,
      lng: company.baseLocation.lng - 0.001,
      label: favor.pickupLabel,
    });
    setSubTab('mandado');
    setPickMode('dropoff');
  };

  const updateQty = (menuItemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((p) => (p.menuItemId === menuItemId ? { ...p, quantity: p.quantity + delta } : p))
        .filter((p) => p.quantity > 0)
    );
  };

  const saveAddress = (addr: string, pt: GeoPoint) => {
    const next: SavedAddress[] = [
      { id: `${Date.now()}`, label: pt.label || 'Dirección', address: addr, lat: pt.lat, lng: pt.lng },
      ...savedAddresses.filter((s) => s.address !== addr),
    ].slice(0, 5);
    setSavedAddresses(next);
    localStorage.setItem('domiya_saved_addresses', JSON.stringify(next));
  };

  const handleConfirmOrder = async (type: 'restaurant' | 'errand') => {
    setFormError(null);
    if (!customerName.trim()) {
      setFormError('Escribe tu nombre para confirmar el pedido.');
      return;
    }
    if (!quote) {
      setFormError('Espera un momento mientras calculamos la ruta real.');
      return;
    }
    if (type === 'restaurant' && cart.length === 0) {
      setFormError('Agrega al menos un producto al carrito.');
      return;
    }
    if (type === 'errand' && !errandDescription.trim()) {
      setFormError('Describe qué necesitas en tu mandado.');
      return;
    }
    if ((paymentMethod === 'efectivo' || paymentMethod === 'contraentrega') && !cashExact && cashBillAmount < grandTotal) {
      setFormError(`El billete ($${cashBillAmount.toLocaleString('es-CO')}) debe ser mayor o igual al total (${formatCOPShort(grandTotal)}).`);
      return;
    }
    setSubmitting(true);
    try {
      localStorage.setItem('domiya_customer_name', customerName.trim());
      saveAddress(customerAddress, dropoffLocation);
      const rest =
        type === 'restaurant'
          ? selectedRest || restaurants.find((r) => r.menu.some((m) => m.id === cart[0].menuItemId))
          : undefined;
      const created = await onCreateOrder({
        companyId: company.id,
        companySlug: company.slug,
        orderType: type,
        restaurantId: rest?.id,
        restaurantName: rest?.name,
        errandDescription: type === 'errand' ? errandDescription.trim() : undefined,
        errandBudget: type === 'errand' ? Number(errandBudget || 0) : 0,
        items: type === 'restaurant' ? cart : [],
        tipAmount,
        paymentMethod,
        paymentDetails:
          paymentMethod === 'efectivo' || paymentMethod === 'contraentrega'
            ? { cashExact, cashBillAmount: cashExact ? grandTotal : cashBillAmount, cashChangeNeeded }
            : {
                transferBank: paymentMethod === 'nequi' ? 'Nequi' : transferBank,
                transferRef: transferRef.trim() || undefined,
                transferAccountHolder: transferAccountHolder.trim() || undefined,
              },
        deliveryPreferences: {
          placeType,
          unitDetail: unitDetail.trim() || undefined,
          dropInstruction: dropInstruction.trim() || undefined,
          recipientName: recipientName.trim() || undefined,
          needsCutlery,
          couponCode: couponCode.trim() || undefined,
        },
        customerName: customerName.trim(),
        customerAddress: customerAddress.trim(),
        customerNote: customerNote.trim() || undefined,
        scheduledFor: scheduledFor || undefined,
        useLoyaltyReward: type === 'restaurant' && useLoyaltyReward && Boolean(activeLoyaltyCard?.rewardReady),
        pickupLocation: effectivePickup,
        dropoffLocation,
      });
      if (created.deliveryCode) {
        const nextCodes = { ...myOrderCodes, [created.id]: created.deliveryCode };
        setMyOrderCodes(nextCodes);
        localStorage.setItem('domiya_order_codes', JSON.stringify(nextCodes));
      }
      setCart([]);
      setErrandDescription('');
      setUseLoyaltyReward(false);
      setCartOpen(false);
      setActiveOrderId(created.id);
      setSubTab('pedidos');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo enviar el pedido.');
    } finally {
      setSubmitting(false);
    }
  };

  const myOrders = useMemo(() => orders.filter((o) => o.companyId === company.id), [orders, company.id]);
  const lastCompletedOrder = myOrders.find((o) => o.orderType === 'restaurant' && o.items.length > 0);
  const trackedOrder = myOrders.find((o) => o.id === activeOrderId) || myOrders[0] || null;
  const activeCourier = trackedOrder?.assignedCourierId
    ? couriers.find((c) => c.id === trackedOrder.assignedCourierId)
    : null;

  // Reusable payment details block (cash bill + change OR bank transfer details + coupon)
  const renderPaymentDetailsBox = () => (
    <div className="space-y-3 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-950/50 p-3.5">
      {(paymentMethod === 'efectivo' || paymentMethod === 'contraentrega') ? (
        <div className="space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
            <Banknote className="h-4 w-4 text-emerald-600" />
            <span>¿Con qué billete vas a pagar?</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setCashExact(true)}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition border ${
                cashExact
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
              }`}
            >
              Exacto
            </button>
            {[20000, 50000, 100000].map((bill) => (
              <button
                key={bill}
                type="button"
                onClick={() => {
                  setCashExact(false);
                  setCashBillAmount(bill);
                }}
                className={`font-mono-num rounded-lg px-2.5 py-1.5 text-xs font-semibold transition border ${
                  !cashExact && cashBillAmount === bill
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                }`}
              >
                {formatCOPShort(bill)}
              </button>
            ))}
          </div>
          {!cashExact && (
            <div className="flex items-center justify-between gap-2 text-xs">
              <input
                type="number"
                value={cashBillAmount}
                onChange={(e) => setCashBillAmount(Number(e.target.value))}
                placeholder="Otro billete"
                className="w-36 font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 outline-none"
              />
              <span className="font-mono-num font-bold text-emerald-700 dark:text-emerald-400">
                {cashBillAmount >= grandTotal
                  ? `Vueltas: ${formatCOPShort(cashChangeNeeded)}`
                  : 'Falta dinero'}
              </span>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
            <Building2 className="h-4 w-4 text-[#FF4D2D]" />
            <span>Detalles de {paymentMethod === 'nequi' ? 'Nequi' : 'transferencia'}</span>
          </div>
          {paymentMethod === 'transferencia' && (
            <select
              value={transferBank}
              onChange={(e) => setTransferBank(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold outline-none"
            >
              {COLOMBIAN_BANKS.map((bank) => (
                <option key={bank} value={bank}>{bank}</option>
              ))}
            </select>
          )}
          <div className="grid grid-cols-2 gap-2">
            <input
              value={transferRef}
              onChange={(e) => setTransferRef(e.target.value)}
              placeholder="N° comprobante (opc.)"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs outline-none"
            />
            <input
              value={transferAccountHolder}
              onChange={(e) => setTransferAccountHolder(e.target.value)}
              placeholder="Titular (opc.)"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs outline-none"
            />
          </div>
        </div>
      )}

      {/* Delivery preferences */}
      <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-800 space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <select
            value={placeType}
            onChange={(e) => setPlaceType(e.target.value as typeof placeType)}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium outline-none"
          >
            {PLACE_TYPES.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
          <input
            value={unitDetail}
            onChange={(e) => setUnitDetail(e.target.value)}
            placeholder="Torre / apto / piso"
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs outline-none"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <input
            value={dropInstruction}
            onChange={(e) => setDropInstruction(e.target.value)}
            placeholder="Instrucción entrega"
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs outline-none"
          />
          <input
            value={recipientName}
            onChange={(e) => setRecipientName(e.target.value)}
            placeholder="Recibe (si es otra persona)"
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={needsCutlery}
              onChange={(e) => setNeedsCutlery(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#FF4D2D]"
            />
            <span>Incluir cubiertos / servilletas</span>
          </label>
          <div className="flex items-center gap-1.5">
            <Tag className="h-3.5 w-3.5 text-[#FF4D2D]" />
            <input
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
              placeholder="Cupón (DOMI10)"
              className="w-28 font-mono-num rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] uppercase outline-none"
            />
          </div>
        </div>
      </div>
    </div>
  );

  const citySectors = useMemo(
    () => sectors.filter((s) => s.city.toLowerCase() === company.city.toLowerCase()),
    [sectors, company.city]
  );

  return (
    <div className="space-y-4 pb-24">
      {/* Compact Command Header (no verbose hero) */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          {/* Live Search */}
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar platos, locales o mandados..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-9 pr-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[#FF4D2D]/30"
            />
            {searchFocused && searchSuggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1 z-30 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                {searchSuggestions.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onMouseDown={s.action}
                    className="w-full text-left px-3.5 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                  >
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">{s.label}</div>
                    <div className="text-[11px] text-slate-500 truncate">{s.sub}</div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Live automatic destination + delivery fee readout */}
          <button
            type="button"
            onClick={() => setSubTab('mapa')}
            className="inline-flex items-center justify-between sm:justify-start gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs hover:border-[#FF4D2D] transition shrink-0"
          >
            <MapPin className="h-3.5 w-3.5 text-[#FF4D2D] shrink-0" />
            <span className="font-semibold text-slate-800 dark:text-slate-100 max-w-[140px] truncate">
              {dropoffLocation.label || 'Destino'}
            </span>
            <span className="text-slate-400">·</span>
            <span className="font-mono-num font-bold text-[#FF4D2D]">
              {quoteLoading ? '...' : quote ? formatCOPShort(customerDeliveryCharge) : 'Mapa'}
            </span>
          </button>
        </div>

        {/* Navigation Tabs + Compact Quick Favors */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-0.5 text-xs">
            {(
              [
                ['restaurantes', 'Pedir'],
                ['mapa', `Mapa (${citySectors.length})`],
                ['mandado', 'Mandado'],
                ['pedidos', `Pedidos (${myOrders.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setSubTab(id)}
                className={`px-3 py-1.5 rounded-lg font-semibold transition whitespace-nowrap ${
                  subTab === id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {FREQUENT_FAVORS.map((f) => {
              const Icon = f.icon;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => applyFavorSuggestion(f)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-[#FF4D2D] hover:text-[#FF4D2D] transition whitespace-nowrap shrink-0"
                >
                  <Icon className="h-3 w-3 text-[#FF4D2D]" />
                  <span>{f.label}</span>
                </button>
              );
            })}
            {lastCompletedOrder && (
              <button
                type="button"
                onClick={() => {
                  setCart(lastCompletedOrder.items);
                  const r = restaurants.find((x) => x.id === lastCompletedOrder.restaurantId);
                  if (r) setSelectedRest(r);
                  setCustomerAddress(lastCompletedOrder.customerAddress);
                  setDropoffLocation(lastCompletedOrder.dropoffLocation);
                  setCartOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-2.5 py-1.5 text-[11px] font-semibold hover:opacity-90 transition whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Repetir</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* MAPA Y SECTORES (interactive real map + automatic pricing) */}
      {subTab === 'mapa' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-8 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="font-bold text-slate-800 dark:text-slate-200">
                Mapa en vivo · {company.city}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleUseMyGps}
                  disabled={gpsStatus === 'loading'}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#FF4D2D] transition"
                >
                  <LocateFixed className="h-3.5 w-3.5 text-[#FF4D2D]" />
                  <span>{gpsStatus === 'loading' ? 'Ubicando...' : 'Mi GPS'}</span>
                </button>
                <div className="inline-flex rounded-lg bg-slate-200/70 dark:bg-slate-800 p-0.5">
                  <button
                    type="button"
                    onClick={() => setPickMode('pickup')}
                    className={`px-2.5 py-1 rounded-md font-semibold ${
                      pickMode === 'pickup' ? 'bg-emerald-600 text-white' : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Recogida
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickMode('dropoff')}
                    className={`px-2.5 py-1 rounded-md font-semibold ${
                      pickMode === 'dropoff' ? 'bg-[#FF4D2D] text-white' : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Entrega
                  </button>
                </div>
              </div>
            </div>
            {gpsError && (
              <div className="rounded-lg bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                {gpsError}
              </div>
            )}

            <LiveMap
              center={company.baseLocation}
              zoom={12.8}
              city={company.city}
              darkMode={darkMode}
              primaryColor={company.primaryColor}
              baseLocation={company.baseLocation}
              pickupLocation={effectivePickup}
              dropoffLocation={dropoffLocation}
              routePickupToDrop={quote?.routePickupToDrop}
              routeReturnToBase={quote?.routeReturnToBase}
              sectors={citySectors}
              pickMode={pickMode}
              onMapPick={(pt) => {
                if (pickMode === 'pickup') setPickupLocation(pt);
                else {
                  setDropoffLocation(pt);
                  setCustomerAddress(`Punto en mapa (${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)})`);
                }
              }}
              onSectorClick={(s) => {
                setDropoffLocation({ lat: s.centerLat, lng: s.centerLng, label: s.name });
                setCustomerAddress(`Sector ${s.name}, ${s.city}`);
              }}
              className="h-[380px] w-full"
            />
          </div>

          <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-slate-900 dark:text-white">Tarifa automática</span>
                {quote && (
                  <div className="text-[10px] text-slate-500">
                    {quote.winnerBasis === 'sector_min' ? 'Mínimo del sector' : 'Ruta real + regreso'}
                    {quoteLoading ? ' · afinando...' : quote.usedOsrm ? ' · OSRM' : ''}
                  </div>
                )}
              </div>
              <span className="font-mono-num text-lg font-extrabold text-[#FF4D2D]">
                {quote ? formatCOPShort(customerDeliveryCharge) : '$0'}
              </span>
            </div>
            {quote && (
              <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50 dark:bg-slate-950 rounded-xl p-2.5 border border-slate-100 dark:border-slate-800">
                <div>
                  <div className="text-slate-500">Ida</div>
                  <div className="font-mono-num font-bold">{quote.pickupToDropKm} km</div>
                </div>
                <div>
                  <div className="text-slate-500">Regreso base</div>
                  <div className="font-mono-num font-bold">{quote.returnToBaseKm} km</div>
                </div>
                <div className="col-span-2 pt-1 border-t border-slate-200/60 dark:border-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2">
                  <span>
                    Sector: <strong className="text-slate-900 dark:text-white">{quote.sectorName}</strong>
                  </span>
                  {quote.sectorMinPrice > 0 && (
                    <span className="font-mono-num text-[10px] text-slate-500">
                      Mín. {formatCOPShort(quote.sectorMinPrice)}
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
                Sectores ({citySectors.length})
              </div>
              <div className="max-h-48 overflow-y-auto space-y-1">
                {citySectors.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setDropoffLocation({ lat: s.centerLat, lng: s.centerLng, label: s.name });
                      setCustomerAddress(`Sector ${s.name}, ${s.city}`);
                    }}
                    className={`w-full flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs transition ${
                      dropoffLocation.label === s.name
                        ? 'border-[#FF4D2D] bg-[#FF4D2D]/10 text-[#FF4D2D] font-bold'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
                      {s.name}
                    </span>
                    <span className="text-[10px] text-slate-500">
                      {s.zoneType === 'same' ? 'Mismo' : s.zoneType === 'near' ? 'Cercano' : 'Lejano'}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSubTab('mandado')}
              className="w-full rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 py-2 text-xs font-bold hover:opacity-90 transition"
            >
              Pedir mandado a este punto
            </button>
          </div>
        </div>
      )}

      {/* RESTAURANTES */}
      {subTab === 'restaurantes' && (
        <div className="space-y-6">
          {/* Lo más pedido en esta empresa */}
          {popularItems.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Lo más pedido en {company.name}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {popularItems.map(({ rest, item }) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      addToCart(rest, item);
                      setCartOpen(true);
                    }}
                    className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 text-left hover:border-[#FF4D2D] transition"
                  >
                    <div className="text-[11px] text-slate-500 truncate">{rest.name}</div>
                    <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white truncate">{item.name}</div>
                    <div className="mt-1.5 font-mono-num text-sm font-extrabold text-[#FF4D2D]">
                      {formatCOPShort(item.price)}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Category Filters */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                  category === cat
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredRests.map((rest) => (
              <div
                key={rest.id}
                onClick={() => setSelectedRest(rest)}
                className="group cursor-pointer overflow-hidden rounded-3xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 transition hover:shadow-lg"
              >
                <div className="relative aspect-[4/3] overflow-hidden bg-slate-200 dark:bg-slate-800">
                  <img
                    src={rest.image}
                    alt={rest.name}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                  />
                </div>
                <div className="p-4">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">{rest.name}</h3>
                  <div className="mt-1 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>{rest.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-semibold">
                      <Star className="h-3 w-3 fill-current" />
                      {rest.rating.toFixed(1)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{rest.distKm.toFixed(1)} km</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-0.5">
                      <Clock className="h-3 w-3" />
                      {rest.avgPrepMinutes} min
                    </span>
                  </div>
                  <p className="mt-2 line-clamp-2 text-xs text-slate-600 dark:text-slate-400">
                    {rest.description}
                  </p>
                </div>
              </div>
            ))}
          </div>

          {selectedRest && (
            <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {selectedRest.category} · {selectedRest.address} {!selectedRest.isOpen ? '· CERRADO' : ''}
                  </div>
                  <h2 className="mt-0.5 text-xl font-extrabold text-slate-900 dark:text-white">
                    {selectedRest.name}
                  </h2>
                </div>
                <button
                  onClick={() => setSelectedRest(null)}
                  className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <LoyaltyStampCard
                restaurantName={selectedRest.name}
                card={
                  loyaltyCards.find(
                    (c) =>
                      c.companyId === company.id &&
                      c.restaurantId === selectedRest.id &&
                      c.customerKey === customerName.trim().toLowerCase()
                  ) || null
                }
                primaryColor={company.primaryColor}
              />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {selectedRest.menu.map((item) => {
                  const inCart = cart.find((c) => c.menuItemId === item.id);
                  const disabled = !item.available || !selectedRest.isOpen;
                  return (
                    <div
                      key={item.id}
                      className={`flex items-center justify-between gap-4 rounded-2xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 ${
                        disabled ? 'opacity-60' : ''
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {item.image && (
                          <img src={item.image} alt={item.name} className="h-12 w-12 rounded-xl object-cover shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-slate-900 dark:text-white">{item.name}</div>
                          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                            {item.description}
                          </div>
                          <div className="mt-2 font-mono-num text-sm font-bold text-[#FF4D2D]">
                            {formatCOPShort(item.price)}
                          </div>
                        </div>
                      </div>
                      {disabled ? (
                        <span className="shrink-0 text-[11px] font-bold text-slate-500">
                          {!selectedRest.isOpen ? 'Cerrado' : 'Agotado'}
                        </span>
                      ) : inCart ? (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            onClick={() => updateQty(item.id, -1)}
                            className="h-9 w-9 flex items-center justify-center rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="font-mono-num w-5 text-center text-sm font-bold">{inCart.quantity}</span>
                          <button
                            onClick={() => addToCart(selectedRest, item)}
                            className="h-9 w-9 flex items-center justify-center rounded-xl bg-[#FF4D2D] text-white"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => addToCart(selectedRest, item)}
                          className="shrink-0 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-3.5 py-2 text-xs font-semibold hover:opacity-90 transition"
                        >
                          Agregar
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* MANDADO PERSONALIZADO */}
      {subTab === 'mandado' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                Confirma recogida y entrega en el mapa
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleUseMyGps}
                  disabled={gpsStatus === 'loading'}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#FF4D2D] transition"
                >
                  <LocateFixed className="h-3.5 w-3.5 text-[#FF4D2D]" />
                  <span>{gpsStatus === 'loading' ? 'Ubicando...' : 'Mi GPS'}</span>
                </button>
                <div className="inline-flex rounded-xl bg-slate-200/70 dark:bg-slate-800 p-1 text-xs">
                  <button
                    onClick={() => setPickMode('pickup')}
                    className={`px-3 py-1.5 rounded-lg font-semibold ${
                      pickMode === 'pickup' ? 'bg-emerald-600 text-white' : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Fijar recogida
                  </button>
                  <button
                    onClick={() => setPickMode('dropoff')}
                    className={`px-3 py-1.5 rounded-lg font-semibold ${
                      pickMode === 'dropoff' ? 'bg-[#FF4D2D] text-white' : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Fijar entrega
                  </button>
                </div>
              </div>
            </div>
            {gpsError && (
              <div className="rounded-lg bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                {gpsError}
              </div>
            )}

            <LiveMap
              center={company.baseLocation}
              city={company.city}
              darkMode={darkMode}
              primaryColor={company.primaryColor}
              baseLocation={company.baseLocation}
              pickupLocation={pickupLocation}
              dropoffLocation={dropoffLocation}
              routePickupToDrop={quote?.routePickupToDrop}
              routeReturnToBase={quote?.routeReturnToBase}
              sectors={citySectors}
              pickMode={pickMode}
              onMapPick={(pt) => {
                if (pickMode === 'pickup') setPickupLocation(pt);
                else {
                  setDropoffLocation(pt);
                  setCustomerAddress(`Punto en mapa (${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)})`);
                }
              }}
              onSectorClick={(s) => {
                setDropoffLocation({ lat: s.centerLat, lng: s.centerLng, label: s.name });
                setCustomerAddress(`Sector ${s.name}, ${s.city}`);
              }}
              className="h-80 w-full"
            />

            <div className="flex flex-wrap gap-2">
              {QUICK_DESTINATIONS.map((d) => (
                <button
                  key={d.label}
                  onClick={() => {
                    setDropoffLocation({ lat: d.lat, lng: d.lng, label: d.label });
                    setCustomerAddress(d.address);
                  }}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-[#FF4D2D] transition"
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">Mandado personalizado</h2>

            <textarea
              value={errandDescription}
              onChange={(e) => setErrandDescription(e.target.value)}
              rows={2}
              placeholder="Ej. Comprar acetaminofén en farmacia..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm outline-none"
            />

            <div className="grid grid-cols-2 gap-3">
              <input
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Tu nombre"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm outline-none"
              />
              <input
                type="number"
                value={errandBudget}
                onChange={(e) => setErrandBudget(e.target.value)}
                placeholder="Valor compra"
                className="w-full font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm outline-none"
              />
            </div>

            <input
              value={customerAddress}
              onChange={(e) => setCustomerAddress(e.target.value)}
              placeholder="Dirección exacta de entrega"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm outline-none"
            />

            <div className="grid grid-cols-2 gap-3">
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm outline-none"
              >
                <option value="efectivo">Efectivo</option>
                <option value="contraentrega">Contraentrega</option>
                <option value="transferencia">Transferencia</option>
                <option value="nequi">Nequi</option>
              </select>
              <select
                value={tipAmount}
                onChange={(e) => setTipAmount(Number(e.target.value))}
                className="w-full font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm outline-none"
              >
                <option value={0}>Propina: $0</option>
                <option value={2000}>Propina: $2.000</option>
                <option value={3000}>Propina: $3.000</option>
                <option value={5000}>Propina: $5.000</option>
              </select>
            </div>

            {renderPaymentDetailsBox()}

            <div className="rounded-2xl bg-slate-100 dark:bg-slate-800/70 p-4 flex items-center justify-between">
              <div>
                <div className="text-xs text-slate-500">
                  {quoteLoading
                    ? 'Calculando ruta real...'
                    : quote
                    ? `${quote.pickupToDropKm} km · Regreso ${quote.returnToBaseKm} km`
                    : 'Tarifa real'}
                </div>
                <div className="text-sm font-bold text-slate-900 dark:text-white">Total final</div>
              </div>
              <div className="font-mono-num text-xl font-extrabold text-[#FF4D2D]">
                {formatCOPShort(grandTotal)}
              </div>
            </div>

            {formError && (
              <div className="flex items-center gap-2 text-xs text-red-600 dark:text-red-400">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <button
              onClick={() => handleConfirmOrder('errand')}
              disabled={submitting || quoteLoading || !quote}
              className="w-full rounded-2xl bg-[#FF4D2D] py-3.5 text-sm font-bold text-white shadow-lg shadow-[#FF4D2D]/25 hover:bg-[#e54022] disabled:opacity-50 transition"
            >
              {submitting ? 'Enviando...' : 'Confirmar mandado ahora'}
            </button>
          </div>
        </div>
      )}

      {/* SEGUIMIENTO EN VIVO */}
      {subTab === 'pedidos' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-3">
            {myOrders.length === 0 ? (
              <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
                <Package className="mx-auto h-8 w-8 text-slate-400 mb-2" />
                <div className="font-semibold text-sm">Aún no tienes pedidos</div>
              </div>
            ) : (
              myOrders.map((ord) => {
                const isSelected = trackedOrder?.id === ord.id;
                return (
                  <button
                    key={ord.id}
                    onClick={() => setActiveOrderId(ord.id)}
                    className={`w-full text-left rounded-2xl border p-4 transition ${
                      isSelected
                        ? 'border-[#FF4D2D] bg-[#FF4D2D]/5 dark:bg-[#FF4D2D]/10'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-num text-sm font-bold">{ord.orderCode}</span>
                      <span className="font-mono-num text-sm font-extrabold text-[#FF4D2D]">
                        {formatCOPShort(ord.totalAmount)}
                      </span>
                    </div>
                    <div className="mt-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                      {ord.orderType === 'errand' ? 'Mandado' : ord.restaurantName} · {ORDER_STATUS_LABELS[ord.status].label}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500">
                      {ord.paymentMethod}
                      {ord.paymentDetails?.transferBank ? ` · ${ord.paymentDetails.transferBank}` : ''}
                      {ord.paymentDetails?.cashChangeNeeded
                        ? ` · Vueltas ${formatCOPShort(ord.paymentDetails.cashChangeNeeded)}`
                        : ''}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {trackedOrder && (
            <div className="lg:col-span-7 space-y-4">
              <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs text-slate-500">
                      {trackedOrder.orderCode} · {ORDER_STATUS_LABELS[trackedOrder.status].label}
                    </div>
                    <h3 className="text-lg font-extrabold">
                      {trackedOrder.orderType === 'errand' ? 'Mandado personalizado' : trackedOrder.restaurantName}
                    </h3>
                  </div>

                  <div className="rounded-2xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-4 py-2 text-center">
                    <div className="text-[10px] opacity-75">Código de entrega</div>
                    <div className="font-mono-num text-xl font-extrabold tracking-widest">
                      {myOrderCodes[trackedOrder.id] || trackedOrder.deliveryCode || '••••'}
                    </div>
                  </div>
                </div>

                <LiveMap
                  center={trackedOrder.dropoffLocation}
                  city={company.city}
                  darkMode={darkMode}
                  primaryColor={company.primaryColor}
                  baseLocation={company.baseLocation}
                  pickupLocation={trackedOrder.pickupLocation}
                  dropoffLocation={trackedOrder.dropoffLocation}
                  routePickupToDrop={trackedOrder.breakdown.routePickupToDrop}
                  routeReturnToBase={trackedOrder.breakdown.routeReturnToBase}
                  couriers={activeCourier ? [activeCourier] : []}
                  sectors={citySectors}
                  className="h-64 w-full"
                />

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => setChatOrder(trackedOrder)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-4 py-2.5 text-xs font-semibold"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>Minichat y llamada</span>
                  </button>
                  {trackedOrder.status !== 'delivered' && trackedOrder.status !== 'cancelled' && (
                    <button
                      onClick={() => setCancelOrderId(trackedOrder.id)}
                      className="rounded-xl border border-red-200 dark:border-red-900 px-4 py-2.5 text-xs font-semibold text-red-600 dark:text-red-400"
                    >
                      Cancelar pedido
                    </button>
                  )}
                </div>

                {trackedOrder.status === 'delivered' && (
                  <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 p-4 space-y-2">
                    <div className="flex items-center gap-2 text-sm font-bold text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Califica tu experiencia</span>
                    </div>
                    <div className="flex flex-wrap gap-4 text-xs">
                      <div className="flex items-center gap-1">
                        <span className="mr-1">Domiciliario:</span>
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button
                            key={n}
                            onClick={() => onOrderAction(trackedOrder.id, { action: 'rate', ratingCourier: n })}
                          >
                            <Star
                              className={`h-4 w-4 ${
                                (trackedOrder.ratingCourier || 0) >= n
                                  ? 'fill-amber-400 text-amber-400'
                                  : 'text-slate-300'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                      {trackedOrder.orderType === 'restaurant' && (
                        <div className="flex items-center gap-1">
                          <span className="mr-1">Restaurante:</span>
                          {[1, 2, 3, 4, 5].map((n) => (
                            <button
                              key={n}
                              onClick={() => onOrderAction(trackedOrder.id, { action: 'rate', ratingRestaurant: n })}
                            >
                              <Star
                                className={`h-4 w-4 ${
                                  (trackedOrder.ratingRestaurant || 0) >= n
                                    ? 'fill-amber-400 text-amber-400'
                                    : 'text-slate-300'
                                }`}
                              />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Floating Cart Button */}
      {cart.length > 0 && !cartOpen && (
        <button
          onClick={() => setCartOpen(true)}
          className="fixed bottom-6 right-4 z-40 flex items-center gap-3 rounded-2xl bg-[#FF4D2D] px-5 py-3.5 text-sm font-bold text-white shadow-xl shadow-[#FF4D2D]/30 hover:bg-[#e54022] transition"
        >
          <ShoppingBag className="h-4 w-4" />
          <span>Ver carrito ({cart.reduce((s, i) => s + i.quantity, 0)})</span>
          <span className="font-mono-num">{formatCOPShort(grandTotal)}</span>
        </button>
      )}

      {/* Checkout Drawer */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 p-0 sm:p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Store className="h-4 w-4 text-[#FF4D2D]" />
                <h2 className="text-lg font-extrabold">Confirmar pedido</h2>
              </div>
              <button onClick={() => setCartOpen(false)} className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              {cart.map((it) => (
                <div key={it.menuItemId} className="flex items-center justify-between text-sm">
                  <span>{it.quantity}× {it.name}</span>
                  <span className="font-mono-num font-semibold">{formatCOPShort(it.price * it.quantity)}</span>
                </div>
              ))}
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5 flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-[#FF4D2D]" />
                <span>Destino de entrega</span>
              </div>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {QUICK_DESTINATIONS.map((d) => (
                  <button
                    key={d.label}
                    onClick={() => {
                      setDropoffLocation({ lat: d.lat, lng: d.lng, label: d.label });
                      setCustomerAddress(d.address);
                    }}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition border ${
                      customerAddress === d.address
                        ? 'border-[#FF4D2D] bg-[#FF4D2D]/10 text-[#FF4D2D]'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
              <input
                value={customerAddress}
                onChange={(e) => setCustomerAddress(e.target.value)}
                placeholder="Dirección exacta"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <input
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Tu nombre"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm outline-none"
              />
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm outline-none"
              >
                <option value="efectivo">Efectivo</option>
                <option value="contraentrega">Contraentrega</option>
                <option value="transferencia">Transferencia bancaria</option>
                <option value="nequi">Nequi</option>
              </select>
            </div>

            {renderPaymentDetailsBox()}

            <div className="grid grid-cols-2 gap-3">
              <select
                value={tipAmount}
                onChange={(e) => setTipAmount(Number(e.target.value))}
                className="w-full font-mono-num rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm outline-none"
              >
                <option value={0}>Propina: $0</option>
                <option value={2000}>Propina: $2.000</option>
                <option value={3000}>Propina: $3.000</option>
                <option value={5000}>Propina: $5.000</option>
              </select>
              <input
                type="time"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm outline-none"
                title="Programar pedido"
              />
            </div>

            <input
              value={customerNote}
              onChange={(e) => setCustomerNote(e.target.value)}
              placeholder="Nota adicional para restaurante o domiciliario"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm outline-none"
            />

            {activeLoyaltyCard?.rewardReady && (
              <label className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 p-3 text-xs font-bold text-emerald-800 dark:text-emerald-200 cursor-pointer">
                <span>Usar premio Tarjetero 15/15 (50% dto. en platos)</span>
                <input
                  type="checkbox"
                  checked={useLoyaltyReward}
                  onChange={(e) => setUseLoyaltyReward(e.target.checked)}
                  className="h-4 w-4 accent-emerald-600"
                />
              </label>
            )}

            <div className="rounded-2xl bg-slate-100 dark:bg-slate-800/80 p-4 space-y-1.5 text-sm">
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Subtotal productos</span>
                <span className="font-mono-num">{formatCOPShort(subtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Domicilio ({quote ? `${quote.pickupToDropKm} km` : '...'})</span>
                <span className="font-mono-num">{quote ? formatCOPShort(customerDeliveryCharge) : '...'}</span>
              </div>
              {loyaltyDiscount > 0 && (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-semibold">
                  <span>Premio Tarjetero (50%)</span>
                  <span className="font-mono-num">-{formatCOPShort(loyaltyDiscount)}</span>
                </div>
              )}
              {couponDiscount > 0 && (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-semibold">
                  <span>Descuento cupón ({couponCode})</span>
                  <span className="font-mono-num">-{formatCOPShort(couponDiscount)}</span>
                </div>
              )}
              {tipAmount > 0 && (
                <div className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>Propina domiciliario</span>
                  <span className="font-mono-num">{formatCOPShort(tipAmount)}</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-700 font-extrabold">
                <span>Total final</span>
                <span className="font-mono-num text-lg text-[#FF4D2D]">
                  {formatCOPShort(grandTotal)} {company.currency}
                </span>
              </div>
            </div>

            {formError && <p className="text-xs text-red-600 dark:text-red-400">{formError}</p>}

            <button
              onClick={() => handleConfirmOrder('restaurant')}
              disabled={submitting || quoteLoading || !quote}
              className="w-full rounded-2xl bg-[#FF4D2D] py-3.5 text-sm font-bold text-white shadow-lg shadow-[#FF4D2D]/25 hover:bg-[#e54022] disabled:opacity-50 transition"
            >
              {submitting ? 'Confirmando...' : 'Confirmar pedido ahora'}
            </button>
          </div>
        </div>
      )}

      {/* Cancel modal */}
      {cancelOrderId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h3 className="text-base font-bold">Cancelar pedido</h3>
            <input
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Motivo de cancelación..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm outline-none"
            />
            <div className="flex gap-2">
              <button onClick={() => setCancelOrderId(null)} className="flex-1 rounded-xl bg-slate-100 dark:bg-slate-800 py-2.5 text-xs font-semibold">
                Volver
              </button>
              <button
                onClick={async () => {
                  await onOrderAction(cancelOrderId, { action: 'cancel', reason: cancelReason || 'Cancelado por cliente' });
                  setCancelOrderId(null);
                  setCancelReason('');
                }}
                className="flex-1 rounded-xl bg-red-600 text-white py-2.5 text-xs font-semibold"
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}

      {chatOrder && (
        <InAppComms
          orderId={chatOrder.id}
          orderCode={chatOrder.orderCode}
          currentRole="cliente"
          currentName={customerName || 'Cliente'}
          counterpartyLabel={chatOrder.assignedCourierName || chatOrder.restaurantName || 'Soporte'}
          messages={chatOrder.messages}
          onSendMessage={onSendMessage}
          onClose={() => setChatOrder(null)}
        />
      )}
    </div>
  );
};
