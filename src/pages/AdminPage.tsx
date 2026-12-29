import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Bell,
  Boxes,
  ChevronRight,
  ClipboardList,
  Eye,
  EyeOff,
  FolderKanban,
  Loader2,
  LogOut,
  MoreHorizontal,
  Package,
  Pencil,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  Star,
  Tag,
  Ticket,
  Trash2,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { BottomSheet } from '../components/BottomSheet';
import { CategoriesTab } from '../components/admin/CategoriesTab';
import { CouponsTab } from '../components/admin/CouponsTab';
import { CustomersTab } from '../components/admin/CustomersTab';
import { InventoryTab } from '../components/admin/InventoryTab';
import { OrdersTab } from '../components/admin/OrdersTab';
import { ProductFormModal } from '../components/admin/ProductFormModal';
import { PromosTab } from '../components/admin/PromosTab';
import { SettingsTab } from '../components/admin/SettingsTab';
import { ShippingTab } from '../components/admin/ShippingTab';
import { ImageWithFallback } from '../components/ImageWithFallback';
import { useAuth } from '../context/AuthContext';
import {
  formatARS,
  getEffectiveDiscountDetails,
  getFinalPrice,
  getTotalStock,
} from '../lib/format';
import { getCategoryDisplayInfo } from '../lib/categories';
import { getPendingOrdersCount } from '../lib/orders';
import { SOLE_ADMIN_EMAIL } from '../lib/rbac';
import {
  deleteProductAdmin,
  getAllCategoriesAdmin,
  getAllCouponsAdmin,
  getAllInventoryAdmin,
  getAllOrdersAdmin,
  getAllProductsAdmin,
  getAllPromosAdmin,
  getAllUsersAdmin,
  getPublicSettings,
  subscribeInventoryAdmin,
  subscribeOrdersAdmin,
  subscribePublicSettings,
  subscribeUsersAdmin,
  toggleProductFlagAdmin,
} from '../services/storeService';
import {
  DEFAULT_STORE_SETTINGS,
  type Category,
  type Coupon,
  type InventoryItem,
  type Order,
  type Product,
  type Promo,
  type StoreSettings,
  type UserProfile,
} from '../types/store';

type AdminTab =
  | 'orders'
  | 'products'
  | 'inventory'
  | 'categories'
  | 'customers'
  | 'promos'
  | 'coupons'
  | 'shipping'
  | 'settings';

const MORE_TABS: readonly AdminTab[] = [
  'categories',
  'customers',
  'promos',
  'coupons',
  'shipping',
  'settings',
];

const CLIENTS_LAST_SEEN_STORAGE_KEY = 'julu_admin_clients_last_seen_v1';

function readClientsLastSeenMs(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(CLIENTS_LAST_SEEN_STORAGE_KEY);
    if (!raw) return 0;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeClientsLastSeenMs(ms: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CLIENTS_LAST_SEEN_STORAGE_KEY, String(Math.max(0, Math.round(ms))));
  } catch {
    // Ignore storage quota errors
  }
}

export function AdminPage() {
  const {
    user,
    authReady,
    isAdmin,
    accessDenied,
    authBusy,
    authError,
    signInWithGoogle,
    signOutUser,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<AdminTab>('orders');
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [promos, setPromos] = useState<Promo[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);
  const [loadingData, setLoadingData] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyProductId, setBusyProductId] = useState<string | null>(null);

  const [notice, setNotice] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const [newOrderToast, setNewOrderToast] = useState<{
    orderId: string;
    customerName: string;
    total: number;
  } | null>(null);
  const [clientsLastSeenMs, setClientsLastSeenMs] = useState<number>(() =>
    readClientsLastSeenMs()
  );

  const ordersInitializedRef = useRef(false);
  const knownOrderIdsRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((text: string, tone: 'ok' | 'error' = 'ok') => {
    setNotice({ text, tone });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  }, []);

  const showNewOrderToast = useCallback((order: Order) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setNewOrderToast({
      orderId: order.id,
      customerName: order.customerName || 'Cliente',
      total: order.total,
    });
    toastTimerRef.current = window.setTimeout(() => {
      setNewOrderToast(null);
      toastTimerRef.current = null;
    }, 6500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingData(true);
    try {
      const [
        loadedProducts,
        loadedCategories,
        loadedInventory,
        loadedOrders,
        loadedUsers,
        loadedPromos,
        loadedCoupons,
        loadedSettings,
      ] = await Promise.all([
        getAllProductsAdmin(),
        getAllCategoriesAdmin(),
        getAllInventoryAdmin(),
        getAllOrdersAdmin(),
        getAllUsersAdmin(),
        getAllPromosAdmin(),
        getAllCouponsAdmin(),
        getPublicSettings(),
      ]);
      setProducts(loadedProducts);
      setCategories(loadedCategories);
      setInventory(loadedInventory);
      if (!ordersInitializedRef.current) {
        setOrders(loadedOrders);
        for (const o of loadedOrders) {
          knownOrderIdsRef.current.add(o.id);
        }
      }
      setUsers(loadedUsers);
      setPromos(loadedPromos);
      setCoupons(loadedCoupons);
      setSettings(loadedSettings);
    } catch {
      notify('No se pudieron cargar los datos.', 'error');
    } finally {
      setLoadingData(false);
    }
  }, [isAdmin, notify]);

  useEffect(() => {
    if (authReady && isAdmin) {
      void loadAdminData();
    }
  }, [authReady, isAdmin, loadAdminData]);

  // Real-time Firestore listeners (orders, inventory, customers, settings)
  useEffect(() => {
    if (!authReady || !isAdmin) {
      ordersInitializedRef.current = false;
      knownOrderIdsRef.current.clear();
      return;
    }

    const unsubOrders = subscribeOrdersAdmin(
      (nextOrders, meta) => {
        setOrders(nextOrders);
        if (!ordersInitializedRef.current) {
          for (const o of nextOrders) {
            knownOrderIdsRef.current.add(o.id);
          }
          ordersInitializedRef.current = true;
          return;
        }

        const newlyAdded = meta.docChanges.filter(
          (change) =>
            change.type === 'added' && !knownOrderIdsRef.current.has(change.order.id)
        );
        for (const o of nextOrders) {
          knownOrderIdsRef.current.add(o.id);
        }
        if (newlyAdded.length > 0) {
          showNewOrderToast(newlyAdded[0].order);
        }
      },
      () => {
        void getAllOrdersAdmin()
          .then((fallbackOrders) => {
            setOrders(fallbackOrders);
          })
          .catch(() => {});
      }
    );

    const unsubInventory = subscribeInventoryAdmin((nextInventory) => {
      setInventory(nextInventory);
    });

    const unsubUsers = subscribeUsersAdmin((nextUsers) => {
      setUsers(nextUsers);
    });

    const unsubSettings = subscribePublicSettings((nextSettings) => {
      setSettings(nextSettings);
    });

    return () => {
      unsubOrders();
      unsubInventory();
      unsubUsers();
      unsubSettings();
    };
  }, [authReady, isAdmin, showNewOrderToast]);

  // Mark Clientes as seen whenever the admin opens or stays on Clientes tab
  useEffect(() => {
    if (!isAdmin || activeTab !== 'customers') return;
    let latestCustomerMs = 0;
    for (const u of users) {
      if (u.email.trim().toLowerCase() === SOLE_ADMIN_EMAIL) continue;
      const ms = u.createdAt?.toMillis?.() ?? 0;
      if (ms > latestCustomerMs) latestCustomerMs = ms;
    }
    const nextSeen = Math.max(Date.now(), latestCustomerMs);
    setClientsLastSeenMs(nextSeen);
    writeClientsLastSeenMs(nextSeen);
  }, [activeTab, isAdmin, users]);

  const pendingOrdersCount = useMemo(
    () => getPendingOrdersCount(orders),
    [orders]
  );

  const hasLowStock = useMemo(() => {
    const productIds = new Set(products.map((p) => p.id));
    return inventory.some((item) => {
      if (productIds.size > 0 && !productIds.has(item.productId)) return false;
      const available = Math.max(0, item.stock - item.reserved);
      return available <= item.lowStockThreshold;
    });
  }, [inventory, products]);

  const hasNewCustomers = useMemo(() => {
    if (activeTab === 'customers') return false;
    return users.some((u) => {
      if (u.email.trim().toLowerCase() === SOLE_ADMIN_EMAIL) return false;
      const createdMs = u.createdAt?.toMillis?.() ?? 0;
      return createdMs > clientsLastSeenMs;
    });
  }, [activeTab, clientsLastSeenMs, users]);

  const categoryMap = useMemo(() => {
    const map = new Map<string, Category>();
    for (const c of categories) {
      map.set(c.id, c);
    }
    return map;
  }, [categories]);

  const inventoryMap = useMemo(() => {
    const map = new Map<string, InventoryItem>();
    for (const item of inventory) {
      map.set(item.productId, item);
    }
    return map;
  }, [inventory]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) => {
      const catName = categoryMap.get(p.categoryId)?.name.toLowerCase() ?? '';
      return (
        p.name.toLowerCase().includes(q) ||
        (p.brand?.toLowerCase().includes(q) ?? false) ||
        (p.model?.toLowerCase().includes(q) ?? false) ||
        catName.includes(q)
      );
    });
  }, [categoryMap, products, searchQuery]);

  const handleToggleFlag = async (product: Product, field: 'active' | 'featured') => {
    setBusyProductId(product.id);
    try {
      await toggleProductFlagAdmin(product.id, field, !product[field]);
      setProducts((prev) =>
        prev.map((item) =>
          item.id === product.id ? { ...item, [field]: !product[field] } : item
        )
      );
      notify('Cambios aplicados');
    } catch {
      notify('No se pudo actualizar el producto.', 'error');
    } finally {
      setBusyProductId(null);
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    setBusyProductId(productId);
    try {
      await deleteProductAdmin(productId);
      setProducts((prev) => prev.filter((item) => item.id !== productId));
      setConfirmDeleteId(null);
      notify('Producto eliminado.');
    } catch {
      notify('No se pudo eliminar el producto.', 'error');
    } finally {
      setBusyProductId(null);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0B0D0C] text-[#F3F4F1] flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-[#A1A8A3]" />
      </div>
    );
  }

  /* ==================== ROUTE GUARD: LOGIN / ACCESS DENIED ==================== */
  if (!isAdmin) {
    return (
      <div className="min-h-screen bg-[#0B0D0C] text-[#F3F4F1] flex flex-col items-center justify-center px-4">
        <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-[#131614] p-7 text-center space-y-6">
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold tracking-tight">
              JU LU HOGAR
            </h1>
            <p className="text-sm text-[#A1A8A3]">Panel de administración</p>
          </div>

          {(accessDenied || user) && (
            <div className="rounded-2xl border border-red-400/30 bg-red-500/10 p-4 text-center space-y-2">
              <ShieldAlert className="w-5 h-5 mx-auto text-red-300" />
              <p className="text-sm font-semibold text-red-200">Acceso denegado</p>
              <p className="text-xs text-red-200/80">
                {user
                  ? `La cuenta ${user.email} tiene rol de cliente y no puede acceder al panel administrativo.`
                  : 'Esta cuenta no tiene permiso de administrador.'}
              </p>
              {user && (
                <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
                  <Link
                    to="/mis-pedidos"
                    className="inline-flex h-8 px-3 items-center rounded-full border border-white/15 bg-white/8 text-[11px] font-semibold text-[#F3F4F1] hover:bg-white/15"
                  >
                    Mis pedidos
                  </Link>
                  <button
                    type="button"
                    onClick={() => void signOutUser()}
                    className="inline-flex h-8 px-3 items-center rounded-full border border-red-400/35 bg-red-500/15 text-[11px] font-semibold text-red-100 hover:bg-red-500/25"
                  >
                    Cambiar cuenta
                  </button>
                </div>
              )}
            </div>
          )}

          {authError && <p className="text-xs text-red-300">{authError}</p>}

          <button
            type="button"
            disabled={authBusy}
            onClick={() => void signInWithGoogle()}
            className="w-full h-12 rounded-full bg-[#F3F4F1] text-[#0B0D0C] text-sm font-semibold hover:opacity-90 disabled:opacity-60 transition-opacity inline-flex items-center justify-center gap-2.5"
          >
            {authBusy && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{user ? 'Ingresar con otra cuenta' : 'Continuar con Google'}</span>
          </button>

          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A1A8A3] hover:text-[#F3F4F1] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Volver a la tienda</span>
          </Link>
        </div>
      </div>
    );
  }

  const desktopTabs: { id: AdminTab; label: string; icon: typeof Package }[] = [
    { id: 'orders', label: 'Pedidos', icon: ClipboardList },
    { id: 'products', label: 'Productos', icon: Package },
    { id: 'inventory', label: 'Stock', icon: Boxes },
    { id: 'categories', label: 'Categorías', icon: FolderKanban },
    { id: 'customers', label: 'Clientes', icon: Users },
    { id: 'promos', label: 'Promos', icon: Tag },
    { id: 'coupons', label: 'Cupones', icon: Ticket },
    { id: 'shipping', label: 'Envíos', icon: Truck },
    { id: 'settings', label: 'Ajustes', icon: Settings },
  ];

  const moreSections: {
    id: AdminTab;
    label: string;
    description: string;
    icon: typeof Package;
    hasDot?: boolean;
  }[] = [
    {
      id: 'categories',
      label: 'Categorías',
      description: 'Organizá las colecciones del catálogo',
      icon: FolderKanban,
    },
    {
      id: 'customers',
      label: 'Clientes',
      description: 'Usuarios registrados y acceso a la tienda',
      icon: Users,
      hasDot: hasNewCustomers,
    },
    {
      id: 'promos',
      label: 'Promos',
      description: 'Descuentos por campaña y vigencia',
      icon: Tag,
    },
    {
      id: 'coupons',
      label: 'Cupones',
      description: 'Códigos promocionales para el carrito',
      icon: Ticket,
    },
    {
      id: 'shipping',
      label: 'Envíos',
      description: 'Zonas de Misiones y punto de retiro',
      icon: Truck,
    },
    {
      id: 'settings',
      label: 'Ajustes',
      description: 'WhatsApp, colores, correos y tarifas',
      icon: Settings,
    },
  ];

  const isMoreTabActive = moreSheetOpen || MORE_TABS.includes(activeTab);

  /* ==================== ADMIN WORKSPACE (MOBILE-FIRST) ==================== */
  return (
    <div className="min-h-screen bg-[#0B0D0C] text-[#F3F4F1] flex flex-col">
      <header className="sticky top-0 z-30 border-b border-white/8 bg-[#0B0D0C]/92 backdrop-blur-md">
        <div className="max-w-6xl mx-auto h-15 px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/"
              className="font-display text-base sm:text-lg font-bold tracking-tight text-[#F3F4F1] whitespace-nowrap shrink-0"
            >
              JU LU HOGAR
            </Link>
            <span className="text-xs text-[#A1A8A3] hidden md:inline truncate">
              {user?.email}
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <Link
              to="/"
              className="text-xs font-medium text-[#C3CBC5] hover:text-[#F3F4F1] whitespace-nowrap px-2 py-2"
            >
              Ver tienda
            </Link>
            <button
              type="button"
              onClick={() => void signOutUser()}
              aria-label="Cerrar sesión"
              className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-full border border-white/12 bg-white/5 text-xs font-semibold text-[#F3F4F1] hover:bg-white/10 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-5 sm:pt-8 pb-28 md:pb-12 space-y-5">
        {/* Desktop tabs + primary action */}
        <div className="flex items-center justify-between gap-4 md:border-b md:border-white/8 md:pb-4">
          <div
            className="hidden md:flex items-center gap-1 p-1 rounded-full bg-[#131614] border border-white/10 overflow-x-auto max-w-full"
            role="tablist"
            aria-label="Secciones de administración"
          >
            {desktopTabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative px-3.5 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center gap-1.5 ${
                    active
                      ? 'bg-[#F3F4F1] text-[#0B0D0C]'
                      : 'text-[#A1A8A3] hover:text-[#F3F4F1]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.id === 'orders' && pendingOrdersCount > 0 && (
                    <span
                      className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold tabular-nums ${
                        active
                          ? 'bg-[#0B0D0C] text-[#F3F4F1]'
                          : 'bg-emerald-500 text-[#0B0D0C]'
                      }`}
                    >
                      {pendingOrdersCount > 99 ? '99+' : pendingOrdersCount}
                    </span>
                  )}
                  {tab.id === 'inventory' && hasLowStock && (
                    <span
                      aria-label="Hay productos con stock bajo"
                      className="w-2 h-2 rounded-full bg-amber-400 shrink-0"
                    />
                  )}
                  {tab.id === 'customers' && hasNewCustomers && (
                    <span
                      aria-label="Hay clientes nuevos"
                      className="w-2 h-2 rounded-full bg-emerald-400 shrink-0"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <h1 className="md:hidden font-display text-2xl font-bold tracking-tight text-[#F3F4F1]">
            {desktopTabs.find((t) => t.id === activeTab)?.label}
          </h1>

          {activeTab === 'products' && (
            <button
              type="button"
              onClick={() => {
                setEditingProduct(null);
                setModalOpen(true);
              }}
              className="px-4 sm:px-5 h-11 rounded-full bg-[#F3F4F1] text-[#0B0D0C] text-xs font-semibold hover:opacity-90 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Nuevo producto</span>
            </button>
          )}
        </div>

        {notice && (
          <div
            role="status"
            aria-live="polite"
            className={`sticky top-[4.25rem] z-20 rounded-xl px-4 py-3 text-xs font-medium border shadow-lg ${
              notice.tone === 'error'
                ? 'border-red-400/30 bg-[#231414]/95 text-red-200'
                : 'border-white/15 bg-[#191D1A]/95 text-[#F3F4F1]'
            }`}
          >
            {notice.text}
          </div>
        )}

        {loadingData ? (
          <div className="py-20 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-[#A1A8A3]" />
          </div>
        ) : activeTab === 'products' ? (
          <div className="space-y-4">
            {products.length > 0 && (
              <div className="relative w-full sm:max-w-sm">
                <Search className="w-4 h-4 text-[#A1A8A3] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar producto..."
                  className="w-full h-11 pl-10 pr-4 rounded-full bg-[#131614] border border-white/10 text-sm text-[#F3F4F1] placeholder:text-[#A1A8A3]/70"
                />
              </div>
            )}

            {products.length === 0 ? (
              <div className="rounded-2xl border border-white/8 bg-[#131614] py-20 px-6 text-center space-y-4">
                <p className="font-display text-lg font-semibold text-[#F3F4F1]">
                  No hay productos cargados
                </p>
                <p className="text-sm text-[#A1A8A3]">
                  Creá una categoría y sumá tu primer producto.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setEditingProduct(null);
                    setModalOpen(true);
                  }}
                  className="px-5 h-11 rounded-full bg-[#F3F4F1] text-[#0B0D0C] text-xs font-semibold hover:opacity-90 inline-flex items-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  <span>Agregar producto</span>
                </button>
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="rounded-2xl border border-white/8 bg-[#131614] py-16 px-6 text-center">
                <p className="text-sm text-[#A1A8A3]">Sin resultados para tu búsqueda.</p>
              </div>
            ) : (
              <div className="rounded-2xl border border-white/10 bg-[#131614] overflow-hidden divide-y divide-white/8">
                {filteredProducts.map((product) => {
                  const catName =
                    getCategoryDisplayInfo(product.categoryId, categoryMap).fullLabel ||
                    'Sin categoría';
                  const invItem = inventoryMap.get(product.id);
                  const totalStock = invItem
                    ? invItem.stock
                    : typeof product.availableStock === 'number'
                      ? product.availableStock
                      : getTotalStock(product.sizes);
                  const isBusy = busyProductId === product.id;
                  const isConfirming = confirmDeleteId === product.id;
                  const discountInfo = getEffectiveDiscountDetails(product, promos);
                  const hasDiscount = discountInfo.percent > 0 && discountInfo.source !== null;
                  const effectivePrice = hasDiscount
                    ? getFinalPrice({
                        price: product.price,
                        discountEnabled: true,
                        discountPercent: discountInfo.percent,
                      })
                    : product.price;

                  return (
                    <div
                      key={product.id}
                      className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-16 h-13 rounded-xl overflow-hidden border border-white/8 shrink-0">
                          <ImageWithFallback
                            src={product.images[0]?.secureUrl}
                            alt={product.name}
                            themeColor={product.themeColor}
                            variant="dark"
                            defaultWidth={240}
                            className="w-full h-full flex items-center justify-center p-1"
                            imgClassName="w-full h-full object-contain"
                          />
                        </div>

                        <div className="min-w-0 space-y-0.5 flex-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/25"
                              style={{ backgroundColor: product.themeColor }}
                              title={`Color ${product.themeColor}`}
                            />
                            <p className="font-display text-sm sm:text-base font-semibold text-[#F3F4F1] truncate">
                              {product.name}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#A1A8A3] tabular-nums">
                            <span className="truncate">
                              {catName} ·{' '}
                              {hasDiscount ? (
                                <>
                                  <span className="text-[#F3F4F1] font-semibold">
                                    {formatARS(effectivePrice)}
                                  </span>{' '}
                                  <span className="line-through opacity-65">
                                    {formatARS(product.price)}
                                  </span>
                                </>
                              ) : (
                                formatARS(product.price)
                              )}{' '}
                              · Stock {totalStock} · {product.active ? 'Visible' : 'Oculto'}
                            </span>
                            {hasDiscount && (
                              <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold border border-white/15 bg-white/8 text-[#F3F4F1]">
                                <span>-{discountInfo.percent}%</span>
                                <span className="opacity-70">·</span>
                                <span>
                                  {discountInfo.source === 'promo' ? 'Promo' : 'Propio'}
                                </span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleFlag(product, 'featured')}
                          title={product.featured ? 'Quitar de portada' : 'Destacar en portada'}
                          className={`w-10 h-10 rounded-full border flex items-center justify-center transition-colors disabled:opacity-40 ${
                            product.featured
                              ? 'border-[#D5E0D7]/50 bg-[#D5E0D7]/15 text-[#D5E0D7]'
                              : 'border-white/10 bg-white/4 text-[#A1A8A3] hover:text-[#F3F4F1]'
                          }`}
                        >
                          <Star
                            className={`w-4 h-4 ${product.featured ? 'fill-current' : ''}`}
                          />
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleFlag(product, 'active')}
                          title={product.active ? 'Ocultar' : 'Publicar'}
                          className="w-10 h-10 rounded-full border border-white/10 bg-white/4 flex items-center justify-center text-[#C3CBC5] hover:text-[#F3F4F1] disabled:opacity-40"
                        >
                          {product.active ? (
                            <Eye className="w-4 h-4" />
                          ) : (
                            <EyeOff className="w-4 h-4" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setEditingProduct(product);
                            setModalOpen(true);
                          }}
                          title="Editar"
                          className="w-10 h-10 rounded-full border border-white/10 bg-white/4 flex items-center justify-center text-[#C3CBC5] hover:text-[#F3F4F1]"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>

                        {isConfirming ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDeleteProduct(product.id)}
                              className="px-3 h-10 rounded-full bg-red-500/20 text-red-200 text-xs font-semibold hover:bg-red-500/30"
                            >
                              Confirmar
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 h-10 rounded-full text-xs text-[#A1A8A3] hover:text-[#F3F4F1]"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(product.id)}
                            title="Eliminar"
                            className="w-10 h-10 rounded-full border border-white/10 bg-white/4 flex items-center justify-center text-red-300 hover:bg-red-500/15"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : activeTab === 'categories' ? (
          <CategoriesTab
            categories={categories}
            products={products}
            inventory={inventory}
            promos={promos}
            onRefresh={loadAdminData}
            onNotify={notify}
          />
        ) : activeTab === 'inventory' ? (
          <InventoryTab
            products={products}
            inventory={inventory}
            onRefresh={loadAdminData}
            onNotify={notify}
          />
        ) : activeTab === 'orders' ? (
          <OrdersTab
            orders={orders}
            onRefresh={loadAdminData}
            onNotify={notify}
          />
        ) : activeTab === 'customers' ? (
          <CustomersTab
            users={users}
            onRefresh={loadAdminData}
            onNotify={notify}
          />
        ) : activeTab === 'promos' ? (
          <PromosTab
            promos={promos}
            products={products}
            onRefresh={loadAdminData}
            onNotify={notify}
          />
        ) : activeTab === 'coupons' ? (
          <CouponsTab
            coupons={coupons}
            onRefresh={loadAdminData}
            onNotify={notify}
          />
        ) : activeTab === 'shipping' ? (
          <ShippingTab onNotify={notify} />
        ) : (
          <SettingsTab
            settings={settings}
            onSaved={(next) => setSettings(next)}
            onNotify={notify}
          />
        )}
      </main>

      {/* Real-time "Nuevo pedido" toast */}
      {newOrderToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 right-3 left-3 md:left-auto md:w-96 z-40 rounded-2xl border border-emerald-400/35 bg-[#131915]/96 backdrop-blur-md px-4 py-3 shadow-[0_14px_40px_rgba(0,0,0,0.6)] flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-emerald-300 flex items-center justify-center shrink-0">
              <Bell className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#F3F4F1]">Nuevo pedido</p>
              <p className="text-[11px] text-[#C3CBC5] truncate tabular-nums">
                {newOrderToast.customerName} · {formatARS(newOrderToast.total)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setMoreSheetOpen(false);
                setActiveTab('orders');
                setNewOrderToast(null);
              }}
              className="h-8 px-3 rounded-full bg-emerald-500 text-[#0B0D0C] text-xs font-bold hover:brightness-95 transition-all"
            >
              Ver
            </button>
            <button
              type="button"
              aria-label="Cerrar aviso"
              onClick={() => setNewOrderToast(null)}
              className="w-8 h-8 rounded-full text-[#A1A8A3] hover:text-[#F3F4F1] hover:bg-white/10 inline-flex items-center justify-center"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Mobile bottom tab bar: 4 full-label items, no scroll */}
      <nav
        className="md:hidden fixed bottom-3 left-3 right-3 z-30 h-15 rounded-full border border-white/10 bg-[#131614]/95 backdrop-blur-lg px-1.5 grid grid-cols-4 items-center overflow-hidden shadow-[0_12px_36px_rgba(0,0,0,0.55)]"
        aria-label="Secciones de administración"
      >
        <button
          type="button"
          onClick={() => {
            setMoreSheetOpen(false);
            setActiveTab('orders');
          }}
          aria-current={activeTab === 'orders' ? 'page' : undefined}
          className={`relative min-w-0 h-12 flex flex-col items-center justify-center gap-0.5 px-1 rounded-full text-[11px] leading-none font-medium transition-colors ${
            activeTab === 'orders' && !moreSheetOpen
              ? 'text-[#F3F4F1] bg-white/12'
              : 'text-[#A1A8A3]'
          }`}
        >
          <span className="relative inline-flex">
            <ClipboardList className="w-4 h-4 shrink-0" />
            {pendingOrdersCount > 0 && (
              <span
                aria-label={`${pendingOrdersCount} pedidos pendientes`}
                className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-emerald-500 text-[#0B0D0C] text-[10px] font-bold leading-4 text-center tabular-nums"
              >
                {pendingOrdersCount > 99 ? '99+' : pendingOrdersCount}
              </span>
            )}
          </span>
          <span className="whitespace-nowrap">Pedidos</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setMoreSheetOpen(false);
            setActiveTab('products');
          }}
          aria-current={activeTab === 'products' ? 'page' : undefined}
          className={`relative min-w-0 h-12 flex flex-col items-center justify-center gap-0.5 px-1 rounded-full text-[11px] leading-none font-medium transition-colors ${
            activeTab === 'products' && !moreSheetOpen
              ? 'text-[#F3F4F1] bg-white/12'
              : 'text-[#A1A8A3]'
          }`}
        >
          <Package className="w-4 h-4 shrink-0" />
          <span className="whitespace-nowrap">Productos</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setMoreSheetOpen(false);
            setActiveTab('inventory');
          }}
          aria-current={activeTab === 'inventory' ? 'page' : undefined}
          className={`relative min-w-0 h-12 flex flex-col items-center justify-center gap-0.5 px-1 rounded-full text-[11px] leading-none font-medium transition-colors ${
            activeTab === 'inventory' && !moreSheetOpen
              ? 'text-[#F3F4F1] bg-white/12'
              : 'text-[#A1A8A3]'
          }`}
        >
          <span className="relative inline-flex">
            <Boxes className="w-4 h-4 shrink-0" />
            {hasLowStock && (
              <span
                aria-label="Stock bajo"
                className="absolute -top-0.5 -right-1.5 w-2.5 h-2.5 rounded-full bg-amber-400 ring-2 ring-[#131614]"
              />
            )}
          </span>
          <span className="whitespace-nowrap">Stock</span>
        </button>

        <button
          type="button"
          onClick={() => setMoreSheetOpen(true)}
          aria-expanded={moreSheetOpen}
          aria-haspopup="dialog"
          className={`relative min-w-0 h-12 flex flex-col items-center justify-center gap-0.5 px-1 rounded-full text-[11px] leading-none font-medium transition-colors ${
            isMoreTabActive ? 'text-[#F3F4F1] bg-white/12' : 'text-[#A1A8A3]'
          }`}
        >
          <span className="relative inline-flex">
            <MoreHorizontal className="w-4 h-4 shrink-0" />
            {hasNewCustomers && (
              <span
                aria-label="Clientes nuevos"
                className="absolute -top-0.5 -right-1.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#131614]"
              />
            )}
          </span>
          <span className="whitespace-nowrap">Más</span>
        </button>
      </nav>

      {/* "Más" BottomSheet */}
      <BottomSheet
        open={moreSheetOpen}
        onClose={() => setMoreSheetOpen(false)}
        title="Más secciones"
        variant="dark"
        zIndexClass="z-50"
        bodyClassName="px-4 py-4 space-y-2 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
      >
        {moreSections.map((section) => {
          const Icon = section.icon;
          const active = activeTab === section.id;
          return (
            <button
              key={section.id}
              type="button"
              onClick={() => {
                setActiveTab(section.id);
                setMoreSheetOpen(false);
              }}
              className={`w-full min-h-[56px] px-4 py-3 rounded-2xl border flex items-center justify-between gap-3 text-left transition-colors ${
                active
                  ? 'bg-[#F3F4F1] text-[#0B0D0C] border-[#F3F4F1]'
                  : 'bg-[#0B0D0C] text-[#F3F4F1] border-white/10 hover:border-white/25'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <span
                  className={`relative w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    active ? 'bg-[#0B0D0C]/10 text-[#0B0D0C]' : 'bg-white/6 text-[#D5E0D7]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  {section.hasDot && (
                    <span
                      aria-label="Clientes nuevos"
                      className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0B0D0C]"
                    />
                  )}
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="text-sm font-semibold">{section.label}</span>
                    {section.hasDot && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                        Nuevo
                      </span>
                    )}
                  </span>
                  <span
                    className={`block text-xs truncate ${
                      active ? 'text-[#0B0D0C]/75' : 'text-[#A1A8A3]'
                    }`}
                  >
                    {section.description}
                  </span>
                </span>
              </span>
              <ChevronRight
                className={`w-4 h-4 shrink-0 ${
                  active ? 'text-[#0B0D0C]/70' : 'text-[#A1A8A3]'
                }`}
              />
            </button>
          );
        })}
      </BottomSheet>

      <ProductFormModal
        open={modalOpen}
        editingProduct={editingProduct}
        categories={categories}
        products={products}
        inventory={inventory}
        promos={promos}
        defaultThemeColor={settings.defaultThemeColor}
        onClose={() => setModalOpen(false)}
        onSaved={(message) => {
          notify(message);
          void loadAdminData();
        }}
        onCategoryCreated={(cat) => {
          setCategories((prev) => [...prev, cat]);
          notify('Cambios aplicados');
        }}
        onPromoUpdated={(promoId, nextProductIds) => {
          setPromos((prev) =>
            prev.map((p) => (p.id === promoId ? { ...p, productIds: nextProductIds } : p))
          );
          notify('Producto quitado de la promo');
        }}
      />
    </div>
  );
}
