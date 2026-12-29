import type { Timestamp } from 'firebase/firestore/lite';
import {
  cloneDefaultShippingRates,
  type ShippingRates,
} from '../lib/shippingRates';

export type ColorMode = 'auto' | 'manual';

export interface ProductSize {
  label: string;
  stock: number;
}

export interface ColorVariant {
  color: string;
  hex?: string;
  stock: number;
  images: ProductImage[];
}

export interface ProductImage {
  secureUrl: string;
  publicId: string;
}

export interface ProductSpec {
  label: string;
  value: string;
}

export const PRODUCT_SPEC_SUGGESTIONS = [
  'Peso',
  'Color',
  'Material',
  'Suela',
  'Género',
  'Origen',
] as const;

export const PRODUCT_COLOR_OPTIONS = [
  'Negro',
  'Blanco',
  'Gris',
  'Azul',
  'Rojo',
  'Rosa',
  'Verde',
  'Marrón',
  'Beige',
  'Amarillo',
  'Naranja',
  'Celeste',
  'Azul marino',
  'Turquesa',
  'Verde claro',
  'Verde oliva',
  'Violeta',
  'Lila',
  'Fucsia',
  'Bordó',
  'Coral',
  'Crema',
  'Gris oscuro',
  'Dorado',
  'Plateado',
  'Cobre',
  'Transparente',
] as const;

export type ProductColorName = (typeof PRODUCT_COLOR_OPTIONS)[number];

export const PRODUCT_COLOR_HEX: Record<ProductColorName, string> = {
  Negro: '#161816',
  Blanco: '#FFFFFF',
  Gris: '#8A8F8C',
  Azul: '#2563EB',
  Rojo: '#DC2626',
  Rosa: '#EC4899',
  Verde: '#16A34A',
  Marrón: '#7C4A2D',
  Beige: '#D6C3A5',
  Amarillo: '#FACC15',
  Naranja: '#F97316',
  Celeste: '#38BDF8',
  'Azul marino': '#1E3A8A',
  Turquesa: '#14B8A6',
  'Verde claro': '#86EFAC',
  'Verde oliva': '#6B7A3A',
  Violeta: '#7C3AED',
  Lila: '#C084FC',
  Fucsia: '#D946EF',
  Bordó: '#7F1D1D',
  Coral: '#FB7185',
  Crema: '#F5EBD6',
  'Gris oscuro': '#4B5563',
  Dorado: '#D4AF37',
  Plateado: '#CBD5E1',
  Cobre: '#B87333',
  Transparente: '#E5E7EB',
};

export interface Product {
  id: string;
  name: string;
  slug: string;
  brand?: string;
  model?: string;
  description: string;
  price: number;
  discountEnabled: boolean;
  discountPercent: number;
  currency: 'ARS';
  categoryId: string;
  sizes: ProductSize[];
  colors: string[];
  colorVariants?: ColorVariant[];
  specs?: ProductSpec[];
  images: ProductImage[];
  themeColor: string;
  colorMode: ColorMode;
  badge: string;
  featured: boolean;
  active: boolean;
  unavailable?: boolean;
  availableStock?: number;
  createdAt: Timestamp | null;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  order: number;
  active: boolean;
  parentId?: string;
}

export interface Promo {
  id: string;
  name: string;
  description: string;
  productIds: string[];
  discountPercent: number;
  startsAt: Timestamp | null;
  endsAt: Timestamp | null;
  active: boolean;
}

export type CouponType = 'percent' | 'fixed';

export interface Coupon {
  code: string;
  title: string;
  type: CouponType;
  value: number;
  minSubtotal: number;
  maxDiscount: number; // 0 = sin tope
  startsAt: Timestamp | null;
  endsAt: Timestamp | null;
  active: boolean;
  visible: boolean;
  excludeDiscounted: boolean;
}

export type ShippingMethodKey =
  | 'correoDomicilio'
  | 'correoSucursal'
  | 'andreaniDomicilio'
  | 'andreaniSucursal'
  | 'envioZona'
  | 'retiroVendedor'
  // Solo lectura de pedidos históricos; rechazado al crear pedidos nuevos.
  | 'coordinar';

export interface ShippingZone {
  id: string;
  name: string;
  cost: number;
  active: boolean;
}

export interface SellerPickup {
  enabled: boolean;
  address: string;
  mapsUrl: string;
}

export interface ShippingDetails {
  postalCodeRaw: string;
  postalCode: string;
  method: ShippingMethodKey | null;
  cost: number;
  isQuote?: boolean;
  fullName: string;
  dni: string;
  phone: string;
  province: string;
  city: string;
  address: string;
  branch: string;
  firstName?: string;
  lastName?: string;
  street?: string;
  streetNumber?: string;
  floorApt?: string;
  neighborhood?: string;
  references?: string;
  shippingZoneId?: string;
  shippingZoneName?: string;
  mapsUrl?: string;
  pickupAddress?: string;
  accepted: boolean;
  acceptedPairCount?: number;
}

export interface StoreSettings {
  whatsappNumber: string;
  defaultThemeColor: string;
  priceColor?: string;
  offerPriceColor?: string;
  heroPriceColor?: string;
  heroAccentColor?: string;
  introImageUrl?: string;
  introSpinFrames?: ProductImage[];
  instagramUrl?: string;
  facebookUrl?: string;
  tiktokUrl?: string;
  termsText?: string;
  correoEnabled?: boolean;
  andreaniEnabled?: boolean;
  shippingRates?: ShippingRates;
  sellerPickup?: SellerPickup;
}

export type UserRole = 'admin' | 'customer';

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'preparing'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export type OrderInventoryState = 'none' | 'reserved' | 'delivered' | 'released';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  phone?: string;
  role: UserRole;
  active: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface OrderItem {
  productId: string;
  slug: string;
  name: string;
  size: string;
  qty: number;
  unitPrice: number;
  discountPercent: number;
  lineTotal: number;
  imageUrl: string;
}

export interface OrderShippingSummary {
  postalCode?: string;
  fullName?: string;
  dni?: string;
  phone?: string;
  province?: string;
  city?: string;
  address?: string;
  branch?: string;
  firstName?: string;
  lastName?: string;
  street?: string;
  streetNumber?: string;
  floorApt?: string;
  neighborhood?: string;
  references?: string;
  shippingZoneId?: string;
  shippingZoneName?: string;
  mapsUrl?: string;
  pickupAddress?: string;
}

export interface Order {
  id: string;
  userId: string;
  customerEmail: string;
  customerName: string;
  customerPhone: string;
  status: OrderStatus;
  inventoryState?: OrderInventoryState;
  items: OrderItem[];
  subtotal: number;
  discountAmount: number;
  couponCode: string;
  shippingMethod: ShippingMethodKey;
  shippingCost: number;
  isQuote: boolean;
  shipping: OrderShippingSummary;
  total: number;
  currency: 'ARS';
  customerNotes: string;
  adminNotes: string;
  statusMessage?: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface InventoryColorVariant {
  color: string;
  stock: number;
  reserved: number;
}

export interface InventoryItem {
  productId: string;
  productName: string;
  sku: string;
  stock: number;
  reserved: number;
  lowStockThreshold: number;
  notes: string;
  colorVariants?: InventoryColorVariant[];
  updatedAt: Timestamp | null;
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Pendiente',
  confirmed: 'Confirmado',
  preparing: 'En preparación',
  shipped: 'Enviado',
  delivered: 'Entregado',
  cancelled: 'Cancelado',
};

export const DEFAULT_TERMS_TEXT = `TÉRMINOS Y CONDICIONES

1. Quiénes somos. JU LU HOGAR ofrece productos de electrónica, accesorios y artículos para el hogar seleccionados para nuestros clientes.

2. Pedidos y precios. El pedido se registra en tu cuenta y se coordina por WhatsApp según disponibilidad de stock. Los precios están expresados en pesos argentinos (ARS).

3. Envíos. Los plazos son estimados y pueden variar por demoras del proveedor o del transporte. Ante un extravío o daño en el envío, gestionaremos el reclamo y ofreceremos reposición o reintegro.

4. Datos del cliente. No respondemos por demoras o pérdidas causadas por datos de entrega erróneos o incompletos aportados por el cliente.

5. Arrepentimiento. Podés revocar la compra dentro de los 10 días corridos desde la entrega o la contratación, sin costo, devolviendo el producto.

6. Garantía. Los productos nuevos cuentan con la garantía legal de 6 meses por defectos. No cubre desgaste normal ni mal uso.

7. Marcas. Las marcas pertenecen a sus respectivos titulares.

8. Normativa. Estos términos se rigen por las leyes argentinas y no limitan los derechos de la Ley 24.240 de Defensa del Consumidor.`;

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  whatsappNumber: '',
  defaultThemeColor: '#253528',
  priceColor: '#161C17',
  offerPriceColor: '#C81E1E',
  heroPriceColor: '#FBFBF7',
  heroAccentColor: '#FBFBF7',
  introImageUrl: '',
  introSpinFrames: [],
  instagramUrl: '',
  facebookUrl: '',
  tiktokUrl: '',
  termsText: DEFAULT_TERMS_TEXT,
  correoEnabled: true,
  andreaniEnabled: true,
  shippingRates: cloneDefaultShippingRates(),
  sellerPickup: {
    enabled: false,
    address: '',
    mapsUrl: '',
  },
};

export const ADMIN_EMAIL = 'lisandrogabrielklu2@gmail.com';
export const ADMIN_PATH = '/admin-julu';
