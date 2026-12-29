import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bell,
  ExternalLink,
  Loader2,
  LogOut,
  MessageCircle,
  MessageSquareText,
  PackageCheck,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  XCircle,
} from 'lucide-react';
import { BottomSheet } from '../components/BottomSheet';
import { useAuth } from '../context/AuthContext';
import { useOrderNotifications } from '../context/OrderNotificationsContext';
import { formatARS, SHIPPING_METHOD_LABELS } from '../lib/format';
import { isValidGoogleMapsUrl } from '../lib/googleMaps';
import {
  buildHiddenOrderHistoryStorageKey,
  buildSavedOrderWhatsappUrl,
  getOrderWhatsappActionLabel,
  isClearableHistoryOrder,
  parseHiddenOrderIds,
  serializeHiddenOrderIds,
} from '../lib/orders';
import { canTransitionOrderStatus } from '../lib/rbac';
import { getStorefrontCache, setStorefrontCache } from '../lib/storefrontCache';
import { cancelOwnPendingOrder, getPublicSettings } from '../services/storeService';
import {
  ADMIN_PATH,
  DEFAULT_STORE_SETTINGS,
  ORDER_STATUS_LABELS,
  type Order,
  type OrderStatus,
} from '../types/store';

const STATUS_BADGE_CLASSES: Record<OrderStatus, string> = {
  pending: 'bg-amber-500/12 text-amber-800 border-amber-500/30',
  confirmed: 'bg-sky-500/12 text-sky-800 border-sky-500/30',
  preparing: 'bg-indigo-500/12 text-indigo-800 border-indigo-500/30',
  shipped: 'bg-emerald-500/12 text-emerald-800 border-emerald-500/30',
  delivered: 'bg-[#2C3E2E]/12 text-[#161C17] border-[#2C3E2E]/30',
  cancelled: 'bg-red-500/12 text-red-800 border-red-500/30',
};

function formatDate(order: Order): string {
  const ms = order.createdAt?.toMillis?.();
  if (!ms) return 'Reciente';
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

export function OrdersPage() {
  const {
    user,
    authReady,
    isAdmin,
    authBusy,
    authError,
    signInWithGoogle,
    signOutUser,
  } = useAuth();
  const {
    isSignedIn,
    orders,
    ordersLoading: loading,
    unreadCount,
    openNotifications,
  } = useOrderNotifications();
  const [searchParams] = useSearchParams();
  const highlightedOrderId = searchParams.get('order') ?? '';

  const [error, setError] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [whatsappNumber, setWhatsappNumber] = useState<string>(
    () =>
      getStorefrontCache().settings?.whatsappNumber ??
      DEFAULT_STORE_SETTINGS.whatsappNumber
  );
  const [hiddenOrderIds, setHiddenOrderIds] = useState<Set<string>>(() => new Set());
  const [clearHistoryOpen, setClearHistoryOpen] = useState(false);

  useEffect(() => {
    let active = true;
    void getPublicSettings()
      .then((loaded) => {
        if (!active) return;
        setWhatsappNumber(loaded.whatsappNumber);
        setStorefrontCache({ settings: loaded });
      })
      .catch(() => {
        // Keep cached or default whatsappNumber on transient network failure
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isSignedIn || !user?.uid) {
      setHiddenOrderIds(new Set());
      setClearHistoryOpen(false);
      return;
    }
    try {
      setHiddenOrderIds(
        parseHiddenOrderIds(
          window.localStorage.getItem(buildHiddenOrderHistoryStorageKey(user.uid))
        )
      );
    } catch {
      setHiddenOrderIds(new Set());
    }
  }, [isSignedIn, user?.uid]);

  const visibleOrders = useMemo(
    () =>
      orders.filter(
        (order) => !(isClearableHistoryOrder(order) && hiddenOrderIds.has(order.id))
      ),
    [hiddenOrderIds, orders]
  );

  const clearableOrders = useMemo(
    () => visibleOrders.filter(isClearableHistoryOrder),
    [visibleOrders]
  );

  useEffect(() => {
    if (!highlightedOrderId || loading || visibleOrders.length === 0) return;
    const el = document.getElementById(`order-${highlightedOrderId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightedOrderId, loading, visibleOrders.length]);

  const handleCancelOrder = async (order: Order) => {
    if (!canTransitionOrderStatus(order.status, 'cancelled', 'customer')) return;
    setCancellingId(order.id);
    setError(null);
    try {
      await cancelOwnPendingOrder(order.id);
    } catch {
      setError('No se pudo cancelar el pedido. Es posible que ya esté en proceso.');
    } finally {
      setCancellingId(null);
    }
  };

  const handleConfirmClearHistory = () => {
    if (!user?.uid || clearableOrders.length === 0) {
      setClearHistoryOpen(false);
      return;
    }
    setHiddenOrderIds((prev) => {
      const next = new Set(prev);
      for (const order of clearableOrders) {
        next.add(order.id);
      }
      try {
        window.localStorage.setItem(
          buildHiddenOrderHistoryStorageKey(user.uid),
          serializeHiddenOrderIds(next)
        );
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
    setClearHistoryOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#F4F5EC] text-[#161C17]">
      <header className="sticky top-0 z-20 border-b border-[#161C17]/10 bg-[#F4F5EC]/92 backdrop-blur-md">
        <div className="max-w-3xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#161C17] hover:opacity-75 transition-opacity"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Tienda</span>
          </Link>

          <span className="font-display text-sm font-bold tracking-tight">
            JU LU HOGAR
          </span>

          <div className="flex items-center gap-2">
            {isSignedIn && (
              <button
                type="button"
                onClick={openNotifications}
                aria-label={`Notificaciones (${unreadCount} sin leer)`}
                className="relative w-9 h-9 rounded-full flex items-center justify-center text-[#161C17] hover:bg-[#161C17]/8 transition-colors"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#161C17] text-[#FBFBF7] text-[10px] font-bold tabular-nums flex items-center justify-center leading-none">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </button>
            )}
            {isAdmin && (
              <Link
                to={ADMIN_PATH}
                className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-full border border-[#2C3E2E]/25 bg-[#2C3E2E]/8 text-[#161C17] hover:bg-[#2C3E2E]/15"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Admin</span>
              </Link>
            )}
            {user && (
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-full text-[#161C17]/75 hover:text-[#161C17] hover:bg-[#161C17]/8"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Salir</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-8 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
              Mis pedidos
            </h1>
            <p className="text-sm text-[#161C17]/65">
              Consultá únicamente los pedidos asociados a tu cuenta de Google.
            </p>
          </div>

          {isSignedIn && !loading && clearableOrders.length > 0 && (
            <button
              type="button"
              onClick={() => setClearHistoryOpen(true)}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-[#161C17]/15 bg-[#FBFBF7] hover:bg-red-50 hover:border-red-300 text-xs font-semibold text-[#161C17] hover:text-red-700 transition-colors shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Borrar historial</span>
            </button>
          )}
        </div>

        {!authReady ? (
          <div className="py-20 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-[#2C3E2E]" />
          </div>
        ) : !user ? (
          <div className="rounded-3xl border border-[#161C17]/10 bg-[#FBFBF7] p-8 text-center space-y-5">
            <ShoppingBag className="w-8 h-8 mx-auto text-[#2C3E2E]" />
            <div className="space-y-1.5">
              <h2 className="font-display text-lg font-bold">Iniciá sesión para ver tus pedidos</h2>
              <p className="text-sm text-[#161C17]/65 max-w-sm mx-auto">
                Tus compras y datos de envío son privados. Ingresá con Google para consultarlos o gestionar cancelaciones pendientes.
              </p>
            </div>
            {authError && <p className="text-xs text-red-700 font-medium">{authError}</p>}
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void signInWithGoogle()}
              className="h-11 px-6 rounded-full bg-[#2C3E2E] text-[#FBFBF7] text-sm font-semibold hover:opacity-90 disabled:opacity-60 inline-flex items-center justify-center gap-2"
            >
              {authBusy && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Continuar con Google</span>
            </button>
          </div>
        ) : !user.emailVerified ? (
          <div className="rounded-3xl border border-amber-500/30 bg-amber-50 p-6 text-center space-y-2">
            <p className="text-sm font-semibold text-amber-900">
              Necesitás un correo verificado para consultar tus pedidos.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {error && (
              <div className="rounded-2xl border border-red-400/40 bg-red-50 px-4 py-3 text-xs text-red-800">
                {error}
              </div>
            )}

            {loading ? (
              <div className="py-16 flex justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-[#2C3E2E]" />
              </div>
            ) : visibleOrders.length === 0 ? (
              <div className="rounded-3xl border border-[#161C17]/10 bg-[#FBFBF7] p-10 text-center space-y-4">
                <PackageCheck className="w-8 h-8 mx-auto text-[#161C17]/40" />
                <div className="space-y-1">
                  <p className="font-display text-base font-semibold">
                    {orders.length > 0 ? 'Historial limpio' : 'Todavía no tenés pedidos'}
                  </p>
                  <p className="text-sm text-[#161C17]/60">
                    {orders.length > 0
                      ? 'Los nuevos pedidos o pedidos en curso volverán a aparecer acá.'
                      : 'Cuando confirmes un pedido desde el carrito, aparecerá registrado acá.'}
                  </p>
                </div>
                <Link
                  to="/"
                  className="inline-flex h-10 px-5 items-center rounded-full bg-[#2C3E2E] text-[#FBFBF7] text-xs font-semibold"
                >
                  Explorar productos
                </Link>
              </div>
            ) : (
              <div className="space-y-4">
                {visibleOrders.map((order) => {
                  const isHighlighted = highlightedOrderId === order.id;
                  const statusMessage = (order.statusMessage ?? '').trim();
                  const whatsappLabel = getOrderWhatsappActionLabel(order.status);
                  const whatsappUrl = whatsappLabel
                    ? buildSavedOrderWhatsappUrl(order, whatsappNumber)
                    : null;
                  return (
                  <article
                    key={order.id}
                    id={`order-${order.id}`}
                    className={`rounded-3xl border bg-[#FBFBF7] p-5 space-y-4 transition-all ${
                      isHighlighted
                        ? 'border-[#2C3E2E] ring-2 ring-[#2C3E2E]/25 shadow-sm'
                        : 'border-[#161C17]/10'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-xs text-[#161C17]/55 tabular-nums">
                          Pedido #{order.id.slice(0, 8).toUpperCase()} · {formatDate(order)}
                        </p>
                        <p className="font-display text-lg font-bold tabular-nums mt-0.5">
                          {formatARS(order.total)}
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold border ${STATUS_BADGE_CLASSES[order.status]}`}
                      >
                        {ORDER_STATUS_LABELS[order.status]}
                      </span>
                    </div>

                    {statusMessage && (
                      <div className="rounded-2xl bg-[#161C17]/5 px-3.5 py-2.5 text-xs text-[#161C17] flex items-start gap-2">
                        <MessageSquareText className="w-4 h-4 shrink-0 mt-0.5 text-[#2C3E2E]" />
                        <p className="leading-relaxed">{statusMessage}</p>
                      </div>
                    )}

                    <ul className="divide-y divide-[#161C17]/8 border-t border-b border-[#161C17]/8">
                      {order.items.map((item, idx) => (
                        <li
                          key={`${item.productId}-${item.size}-${idx}`}
                          className="py-2.5 flex items-center justify-between gap-3 text-sm"
                        >
                          <div className="min-w-0">
                            <p className="font-medium truncate">
                              {item.name}
                              {item.size && item.size !== 'Único' && (
                                <span className="ml-1.5 text-xs font-normal text-[#161C17]/70">
                                  ({item.size})
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-[#161C17]/60">
                              {item.qty} × {formatARS(item.unitPrice)}
                            </p>
                          </div>
                          <span className="font-semibold tabular-nums shrink-0">
                            {formatARS(item.lineTotal)}
                          </span>
                        </li>
                      ))}
                    </ul>

                    <div className="rounded-2xl bg-[#161C17]/[0.03] border border-[#161C17]/8 px-3.5 py-3 text-xs text-[#161C17]/70 space-y-2">
                      <div className="space-y-1">
                        <div className="flex justify-between gap-2">
                          <span>Subtotal</span>
                          <span className="tabular-nums font-medium text-[#161C17]">
                            {formatARS(order.subtotal)}
                          </span>
                        </div>
                        {order.discountAmount > 0 && (
                          <div className="flex justify-between gap-2 text-emerald-700 font-medium">
                            <span>
                              Descuento{order.couponCode ? ` (${order.couponCode})` : ''}
                            </span>
                            <span className="tabular-nums">-{formatARS(order.discountAmount)}</span>
                          </div>
                        )}
                        <div className="flex justify-between gap-2">
                          <span>Envío ({SHIPPING_METHOD_LABELS[order.shippingMethod]})</span>
                          <span className="tabular-nums font-medium text-[#161C17]">
                            {order.isQuote ? 'A cotizar' : formatARS(order.shippingCost)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2 pt-1 border-t border-[#161C17]/8 font-bold text-[#161C17]">
                          <span>Total</span>
                          <span className="tabular-nums">{formatARS(order.total)}</span>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-[#161C17]/8 space-y-0.5 text-[#39423A]">
                        <p className="font-semibold text-[#161C17]">
                          {order.shippingMethod === 'retiroVendedor'
                            ? 'Retiro en punto del vendedor'
                            : 'Datos de entrega'}
                        </p>
                        {order.shippingMethod === 'retiroVendedor' ? (
                          <>
                            {order.shipping.pickupAddress && (
                              <p>Dirección: {order.shipping.pickupAddress}</p>
                            )}
                          </>
                        ) : order.shippingMethod === 'envioZona' ? (
                          <>
                            <p>
                              {[
                                [order.shipping.street, order.shipping.streetNumber]
                                  .filter(Boolean)
                                  .join(' '),
                                order.shipping.floorApt,
                                order.shipping.neighborhood
                                  ? `Barrio ${order.shipping.neighborhood}`
                                  : '',
                              ]
                                .filter(Boolean)
                                .join(', ') || order.shipping.address}
                            </p>
                            <p>
                              {[
                                order.shipping.shippingZoneName || order.shipping.city,
                                order.shipping.postalCode ? `CP ${order.shipping.postalCode}` : '',
                                order.shipping.province,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                            {order.shipping.references && (
                              <p>Referencias: {order.shipping.references}</p>
                            )}
                          </>
                        ) : (
                          <>
                            {(order.shipping.branch || order.shipping.address) && (
                              <p>
                                {order.shipping.branch
                                  ? `Sucursal: ${order.shipping.branch}`
                                  : order.shipping.address}
                              </p>
                            )}
                            {(order.shipping.city ||
                              order.shipping.postalCode ||
                              order.shipping.province) && (
                              <p>
                                {[
                                  order.shipping.city,
                                  order.shipping.postalCode
                                    ? `CP ${order.shipping.postalCode}`
                                    : '',
                                  order.shipping.province,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            )}
                          </>
                        )}
                        {order.shipping.mapsUrl && isValidGoogleMapsUrl(order.shipping.mapsUrl) && (
                          <a
                            href={order.shipping.mapsUrl.trim()}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 pt-0.5 text-xs font-semibold text-[#161C17] underline underline-offset-2 hover:opacity-75"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Ver en Google Maps</span>
                          </a>
                        )}
                      </div>
                    </div>

                    {(whatsappUrl || order.status === 'pending') && (
                      <div className="space-y-2 pt-1">
                        {whatsappLabel && whatsappUrl && (
                          <a
                            href={whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full h-11 rounded-full bg-[#128C4A] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:brightness-95 transition-all"
                          >
                            <MessageCircle className="w-4 h-4 shrink-0" />
                            <span>{whatsappLabel}</span>
                          </a>
                        )}

                        {order.status === 'pending' && (
                          <button
                            type="button"
                            disabled={cancellingId === order.id}
                            onClick={() => void handleCancelOrder(order)}
                            className="w-full inline-flex items-center justify-center gap-1.5 h-10 px-3.5 rounded-full border border-red-400/40 text-red-700 hover:bg-red-50 text-xs font-semibold disabled:opacity-50"
                          >
                            {cancellingId === order.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5" />
                            )}
                            <span>Cancelar pedido</span>
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      <BottomSheet
        open={clearHistoryOpen}
        onClose={() => setClearHistoryOpen(false)}
        title="Borrar historial"
        variant="light"
        zIndexClass="z-[75]"
        disableBackdropBlur
        maxHeightClass="max-h-[80dvh]"
        bodyClassName="px-5 py-4 space-y-2"
        footer={
          <div className="px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-[#161C17]/10 bg-[#F4F5EC] grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setClearHistoryOpen(false)}
              className="w-full h-12 shrink-0 rounded-full bg-[#161C17]/8 hover:bg-[#161C17]/14 text-sm font-semibold text-[#161C17] transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleConfirmClearHistory}
              className="w-full h-12 shrink-0 rounded-full bg-red-600 hover:bg-red-500 text-sm font-semibold text-white transition-colors"
            >
              Borrar historial
            </button>
          </div>
        }
      >
        <p className="text-sm text-[#161C17] leading-relaxed">
          Se van a quitar de tu vista {clearableOrders.length}{' '}
          {clearableOrders.length === 1
            ? 'pedido entregado o cancelado'
            : 'pedidos entregados o cancelados'}
          .
        </p>
        <p className="text-xs text-[#566057] leading-relaxed">
          Los pedidos en curso (pendientes, confirmados o enviados) se conservan siempre en tu lista.
        </p>
      </BottomSheet>
    </div>
  );
}
