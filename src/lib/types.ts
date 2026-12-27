export type UserRole = 'cliente' | 'restaurante' | 'domiciliario' | 'gerente' | 'admin';

export type CompanyStatus = 'active' | 'paused' | 'blocked';
export type CompanyPlan = 'starter' | 'pro' | 'enterprise';

export type ZoneType = 'same' | 'near' | 'far';
export type SectorApplied = ZoneType | 'outside';

export type CourierStatus =
  | 'LIBRE'
  | 'OCUPADO'
  | 'EN_PROBLEMA'
  | 'VARADO'
  | 'DESCANSO'
  | 'NO_DISPONIBLE';

export type OrderStatus =
  | 'pending_restaurant'
  | 'preparing'
  | 'ready'
  | 'assigned'
  | 'picked_up'
  | 'stranded'
  | 'handoff_pending'
  | 'delivered'
  | 'cancelled';

export type PaymentMethod = 'efectivo' | 'nequi' | 'transferencia' | 'contraentrega';
export type DeliveryPayer = 'cliente' | 'restaurante' | 'compartido';

export interface GeoPoint {
  lat: number;
  lng: number;
  label?: string;
}

export interface CitySector {
  id: string;
  city: string;
  country: string;
  name: string;
  zoneType: ZoneType;
  centerLat: number;
  centerLng: number;
  radiusKm: number;
  color: string;
}

export interface PricingConfig {
  pricePerKm: number;
  sameSectorPrice: number;
  nearSectorPrice: number;
  farSectorPrice: number;
  enableReturnCharge: boolean;
  returnPercentage: number;
  enableFarToFar: boolean;
  farToFarPercent: number;
  farThresholdKm: number;
  enableRainSurcharge: boolean;
  rainPercent: number;
  enableNightSurcharge: boolean;
  nightPercent: number;
  enablePeakSurcharge: boolean;
  peakPercent: number;
  roundingUnit: 100 | 500;
  companyPercent: number;
  courierPercent: number;
  restaurantCommissionPercent: number;
  deliveryPayer: DeliveryPayer;
}

export interface MembershipPlan {
  id: string;
  name: string;
  price: number;
  durationDays: number; // Always 7 days for weekly membership
  includes: string[];
  active: boolean;
  createdAt: string;
}

export interface CompanyMembership {
  planId: string;
  planName: string;
  price: number;
  startedAt: string;
  expiresAt: string;
  assignedBy: string;
  active: boolean;
}

export interface MembershipLog {
  id: string;
  companyId: string;
  companyName: string;
  managerName: string;
  planId: string;
  planName: string;
  price: number;
  startedAt: string;
  expiresAt: string;
  assignedBy: string;
  action: 'asignada' | 'renovada' | 'expirada_manual' | 'vencida';
  createdAt: string;
}

export interface Company {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  city: string;
  country: string;
  currency: string;
  status: CompanyStatus;
  plan: CompanyPlan;
  primaryColor: string;
  secondaryColor: string;
  logoText: string;
  logoUrl?: string;
  managerName: string;
  managerEmail: string;
  managerUid: string;
  baseLocation: GeoPoint;
  baseAddress: string;
  pricing: PricingConfig;
  membership?: CompanyMembership;
  createdAt: string;
}

export interface MenuItem {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image?: string;
  available: boolean;
}

export interface Restaurant {
  id: string;
  companyId: string;
  name: string;
  category: string;
  description: string;
  image: string;
  rating: number;
  avgPrepMinutes: number;
  address: string;
  location: GeoPoint;
  isOpen: boolean;
  phonePrivate: string;
  loginEmail?: string;
  menu: MenuItem[];
}

export interface Courier {
  id: string;
  companyId: string;
  name: string;
  vehicle: 'Moto' | 'Bicicleta' | 'Auto';
  plate: string;
  status: CourierStatus;
  location: GeoPoint;
  rating: number;
  completedToday: number;
  earnedToday: number;
  cashToDeliver: number;
  phonePrivate: string;
  loginEmail?: string;
  phoneAuthorizedByCourier: boolean;
  phoneReleasedByManager: boolean;
  isBlocked: boolean;
  emergencyActive: boolean;
  lastLocationShareAt?: string;
}

export interface PriceBreakdown {
  pickupToDropKm: number;
  returnToBaseKm: number;
  pickupToBaseKm: number;
  usedOsrm: boolean;
  sectorApplied: SectorApplied;
  sectorName: string;
  sectorMinPrice: number;
  baseTripPrice: number;
  returnEmptyCost: number;
  calculatedRoutePrice: number;
  winnerBasis: 'sector_min' | 'route_plus_return';
  rawBeforeSurcharges: number;
  farToFarApplied: boolean;
  farToFarAmount: number;
  surcharges: { label: string; percent: number; amount: number }[];
  antiErrorCorrected: boolean;
  antiErrorNote: string | null;
  unroundedTotal: number;
  finalDeliveryFee: number;
  roundingUnit: 100 | 500;
  companyShare: number;
  courierShare: number;
  restaurantCommission: number;
  routePickupToDrop: [number, number][];
  routeReturnToBase: [number, number][];
  bearingDeg: number;
}

export interface OrderItem {
  menuItemId: string;
  name: string;
  price: number;
  quantity: number;
}

export interface PaymentDetails {
  cashExact?: boolean;
  cashBillAmount?: number;
  cashChangeNeeded?: number;
  transferBank?: string;
  transferRef?: string;
  transferAccountHolder?: string;
}

export interface DeliveryPreferences {
  placeType?: 'Casa' | 'Apartamento' | 'Oficina' | 'Portería' | 'Local';
  unitDetail?: string;
  dropInstruction?: string;
  recipientName?: string;
  needsCutlery?: boolean;
  couponCode?: string;
  discountAmount?: number;
}

export interface ChatMessage {
  id: string;
  orderId: string;
  senderRole: UserRole;
  senderName: string;
  text: string;
  createdAt: string;
}

export interface DeliveryOrder {
  id: string;
  companyId: string;
  companySlug: string;
  orderCode: string;
  orderType: 'restaurant' | 'errand';
  status: OrderStatus;
  restaurantId?: string;
  restaurantName?: string;
  errandDescription?: string;
  items: OrderItem[];
  subtotal: number;
  discountAmount?: number;
  loyaltyDiscountAmount?: number;
  loyaltyRewardUsed?: boolean;
  tipAmount: number;
  deliveryFee: number;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  paymentDetails?: PaymentDetails;
  deliveryPreferences?: DeliveryPreferences;
  customerName: string;
  customerAddress: string;
  customerNote?: string;
  customerPhonePrivate?: string;
  pickupLocation: GeoPoint;
  dropoffLocation: GeoPoint;
  pickupCode: string;
  deliveryCode: string;
  handoffCode?: string;
  prepMinutes: number;
  scheduledFor?: string;
  assignedCourierId?: string;
  assignedCourierName?: string;
  pendingOfferCourierId?: string;
  offerExpiresAt?: string;
  rejectedCourierIds: string[];
  strandedCourierId?: string;
  strandedLocation?: GeoPoint;
  cancelReason?: string;
  ratingCourier?: number;
  ratingRestaurant?: number;
  breakdown: PriceBreakdown;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface AuditLog {
  id: string;
  companyId: string;
  actorRole: string;
  actorName: string;
  action: string;
  detail: string;
  createdAt: string;
}

export interface BlockedEntity {
  id: string;
  companyId: string;
  type: 'cliente' | 'domiciliario';
  name: string;
  reason: string;
  createdAt: string;
}

export interface SavedAddress {
  id: string;
  label: string;
  address: string;
  lat: number;
  lng: number;
}

export interface AuthSessionUser {
  id: string;
  email: string;
  name: string;
  role: Exclude<UserRole, 'cliente'>;
  companyId?: string;
  companySlug?: string;
  entityId?: string; // courierId or restaurantId
}

export interface StaffAccountPublic {
  id: string;
  email: string;
  name: string;
  role: Exclude<UserRole, 'cliente'>;
  companyId?: string;
  entityId?: string;
  active: boolean;
}

export interface LoyaltyCard {
  id: string;
  companyId: string;
  restaurantId: string;
  customerKey: string;
  customerName: string;
  completedCount: number; // 0..15 stamps
  totalSpentInCycle: number;
  rewardReady: boolean;
  rewardCredit: number; // 50% of avg order subtotal unlocked at 15/15
  redeemedCount: number;
  updatedAt: string;
}

export interface PlatformState {
  country: string;
  currency: string;
  aiMenuEnabled?: boolean;
  sectors: CitySector[];
  membershipPlans: MembershipPlan[];
  membershipLogs: MembershipLog[];
  companies: Company[];
  restaurants: Restaurant[];
  couriers: Courier[];
  orders: DeliveryOrder[];
  loyaltyCards?: LoyaltyCard[];
  auditLogs: AuditLog[];
  blockedEntities: BlockedEntity[];
  staffAccounts?: StaffAccountPublic[];
  adminClaimed?: boolean;
}
