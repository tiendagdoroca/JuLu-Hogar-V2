import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, CheckCheck, ChevronRight, Loader2, X } from 'lucide-react';
import { BottomSheet } from '../components/BottomSheet';
import { useAuth } from './AuthContext';
import {
  buildOrderNotifications,
  buildReadNotificationsStorageKey,
  countUnreadOrderNotifications,
  detectOrderStatusChanges,
  getOrderNotificationKey,
  parseReadNotificationKeys,
  serializeReadNotificationKeys,
  type OrderNotificationItem,
  type OrderStatusToastEvent,
} from '../lib/orderNotifications';
import { subscribeUserOrders } from '../services/storeService';
import { ORDER_STATUS_LABELS, type Order, type OrderStatus } from '../types/store';

interface OrderNotificationsContextValue {
  isSignedIn: boolean;
  orders: Order[];
  ordersLoading: boolean;
  notifications: OrderNotificationItem[];
  unreadCount: number;
  sheetOpen: boolean;
  openNotifications: () => void;
  closeNotifications: () => void;
  markAsRead: (key: string) => void;
  markAllAsRead: () => void;
}

const OrderNotificationsContext = createContext<OrderNotificationsContextValue | null>(null);

const STATUS_BADGE_CLASSES: Record<OrderStatus, string> = {
  pending: 'bg-amber-500/12 text-amber-800 border-amber-500/30',
  confirmed: 'bg-sky-500/12 text-sky-800 border-sky-500/30',
  preparing: 'bg-indigo-500/12 text-indigo-800 border-indigo-500/30',
  shipped: 'bg-emerald-500/12 text-emerald-800 border-emerald-500/30',
  delivered: 'bg-[#2C3E2E]/12 text-[#161C17] border-[#2C3E2E]/30',
  cancelled: 'bg-red-500/12 text-red-800 border-red-500/30',
};

function formatNotificationDate(timestampMs: number): string {
  if (!timestampMs) return 'Reciente';
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(timestampMs));
}

export function OrderNotificationsProvider({ children }: { children: ReactNode }) {
  const { user, authReady } = useAuth();
  const navigate = useNavigate();

  const isSignedIn = Boolean(authReady && user && user.emailVerified);
  const userId = isSignedIn && user ? user.uid : null;

  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [readKeys, setReadKeys] = useState<Set<string>>(() => new Set());
  const [sheetOpen, setSheetOpen] = useState(false);
  const [activeToast, setActiveToast] = useState<OrderStatusToastEvent | null>(null);

  const initializedUidRef = useRef<string | null>(null);
  const prevStatusMapRef = useRef<Map<string, OrderStatus>>(new Map());
  const toastTimerRef = useRef<number | null>(null);

  const clearToastTimer = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  const showToast = useCallback(
    (event: OrderStatusToastEvent) => {
      clearToastTimer();
      setActiveToast(event);
      toastTimerRef.current = window.setTimeout(() => {
        setActiveToast(null);
        toastTimerRef.current = null;
      }, 6500);
    },
    [clearToastTimer]
  );

  useEffect(() => {
    return () => {
      clearToastTimer();
    };
  }, [clearToastTimer]);

  // Load persisted read keys from localStorage when user changes
  useEffect(() => {
    if (!userId) {
      setReadKeys(new Set());
      setSheetOpen(false);
      setActiveToast(null);
      initializedUidRef.current = null;
      prevStatusMapRef.current = new Map();
      return;
    }

    try {
      const storageKey = buildReadNotificationsStorageKey(userId);
      setReadKeys(parseReadNotificationKeys(window.localStorage.getItem(storageKey)));
    } catch {
      setReadKeys(new Set());
    }
  }, [userId]);

  const persistReadKeys = useCallback(
    (nextKeys: Set<string>) => {
      if (!userId) return;
      try {
        window.localStorage.setItem(
          buildReadNotificationsStorageKey(userId),
          serializeReadNotificationKeys(nextKeys)
        );
      } catch {
        // Ignore storage quota errors
      }
    },
    [userId]
  );

  // Live Firestore onSnapshot subscription for current user's orders
  useEffect(() => {
    if (!userId) {
      setOrders([]);
      setOrdersLoading(false);
      return;
    }

    setOrdersLoading(true);
    initializedUidRef.current = null;
    prevStatusMapRef.current = new Map();

    const unsubscribe = subscribeUserOrders(
      userId,
      (nextOrders) => {
        setOrders(nextOrders);
        setOrdersLoading(false);

        const nextStatusMap = new Map<string, OrderStatus>();
        for (const order of nextOrders) {
          nextStatusMap.set(order.id, order.status);
        }

        if (initializedUidRef.current !== userId) {
          initializedUidRef.current = userId;
          prevStatusMapRef.current = nextStatusMap;
          return;
        }

        const changes = detectOrderStatusChanges(prevStatusMapRef.current, nextOrders);
        prevStatusMapRef.current = nextStatusMap;
        if (changes.length > 0) {
          showToast(changes[0]);
        }
      },
      () => {
        setOrdersLoading(false);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [showToast, userId]);

  const notifications = useMemo(
    () => buildOrderNotifications(orders, readKeys),
    [orders, readKeys]
  );

  const unreadCount = useMemo(
    () => countUnreadOrderNotifications(notifications),
    [notifications]
  );

  const markAsRead = useCallback(
    (key: string) => {
      setReadKeys((prev) => {
        if (prev.has(key)) return prev;
        const next = new Set(prev);
        next.add(key);
        persistReadKeys(next);
        return next;
      });
    },
    [persistReadKeys]
  );

  const markAllAsRead = useCallback(() => {
    setReadKeys((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const item of notifications) {
        if (!next.has(item.key)) {
          next.add(item.key);
          changed = true;
        }
      }
      if (!changed) return prev;
      persistReadKeys(next);
      return next;
    });
  }, [notifications, persistReadKeys]);

  const openNotifications = useCallback(() => {
    setSheetOpen(true);
  }, []);

  const closeNotifications = useCallback(() => {
    setSheetOpen(false);
  }, []);

  const handleOpenNotificationOrder = useCallback(
    (item: OrderNotificationItem) => {
      markAsRead(item.key);
      setSheetOpen(false);
      navigate(`/mis-pedidos?order=${encodeURIComponent(item.order.id)}`);
    },
    [markAsRead, navigate]
  );

  const handleToastClick = useCallback(() => {
    if (!activeToast) return;
    const key = getOrderNotificationKey({
      id: activeToast.orderId,
      status: activeToast.status,
    });
    markAsRead(key);
    clearToastTimer();
    setActiveToast(null);
    navigate(`/mis-pedidos?order=${encodeURIComponent(activeToast.orderId)}`);
  }, [activeToast, clearToastTimer, markAsRead, navigate]);

  return (
    <OrderNotificationsContext.Provider
      value={{
        isSignedIn,
        orders,
        ordersLoading,
        notifications,
        unreadCount,
        sheetOpen,
        openNotifications,
        closeNotifications,
        markAsRead,
        markAllAsRead,
      }}
    >
      {children}

      {/* Global Notificaciones BottomSheet */}
      <BottomSheet
        open={sheetOpen && isSignedIn}
        onClose={closeNotifications}
        title="Notificaciones"
        variant="light"
        zIndexClass="z-[75]"
        maxHeightClass="max-h-[84dvh]"
        disableBackdropBlur
        bodyClassName="px-4 py-4 space-y-2.5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
        headerExtra={
          unreadCount > 0 ? (
            <button
              type="button"
              onClick={markAllAsRead}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-full text-xs font-semibold text-[#161C17]/75 hover:text-[#161C17] hover:bg-[#161C17]/8 transition-colors"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Marcar leídas</span>
            </button>
          ) : null
        }
      >
        {ordersLoading && notifications.length === 0 ? (
          <div className="py-14 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-[#2C3E2E]" />
          </div>
        ) : notifications.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2.5">
            <div className="w-11 h-11 rounded-full bg-[#161C17]/6 mx-auto flex items-center justify-center text-[#566057]">
              <Bell className="w-5 h-5" />
            </div>
            <p className="font-display text-base font-bold text-[#161C17]">
              No tenés notificaciones todavía
            </p>
            <p className="text-xs text-[#566057] max-w-xs mx-auto leading-relaxed">
              Cuando confirmemos, enviemos o actualicemos alguno de tus pedidos, vas a verlo acá.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {notifications.map((item) => {
              const { order, timestampMs, read } = item;
              const orderNum = order.id.slice(0, 8).toUpperCase();
              const reason = (order.statusMessage ?? '').trim();

              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleOpenNotificationOrder(item)}
                  className={`w-full text-left rounded-2xl border p-3.5 transition-colors space-y-2.5 ${
                    read
                      ? 'bg-[#FBFBF7] border-[#161C17]/10 hover:border-[#161C17]/25'
                      : 'bg-[#FBFBF7] border-[#2C3E2E]/35 shadow-xs hover:border-[#2C3E2E]/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-2">
                      {!read && (
                        <span
                          className="w-2 h-2 rounded-full bg-emerald-600 shrink-0"
                          aria-label="No leída"
                        />
                      )}
                      <span className="font-display text-sm font-bold text-[#161C17] tabular-nums">
                        Pedido #{orderNum}
                      </span>
                    </div>

                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 ${
                        STATUS_BADGE_CLASSES[order.status]
                      }`}
                    >
                      {ORDER_STATUS_LABELS[order.status]}
                    </span>
                  </div>

                  {reason && (
                    <p className="text-xs text-[#161C17] bg-[#161C17]/5 rounded-xl px-3 py-2 leading-relaxed">
                      {reason}
                    </p>
                  )}

                  <ul className="space-y-0.5 text-xs text-[#566057]">
                    {order.items.map((prod, idx) => (
                      <li key={`${prod.productId}-${prod.size}-${idx}`} className="truncate">
                        {prod.qty}× {prod.name}
                        {prod.size && prod.size !== 'Único' ? ` (${prod.size})` : ''}
                      </li>
                    ))}
                  </ul>

                  <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-[#566057]">
                    <span className="tabular-nums">{formatNotificationDate(timestampMs)}</span>
                    <span className="inline-flex items-center gap-0.5 font-semibold text-[#161C17]">
                      <span>Ver pedido</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </BottomSheet>

      {/* Live Status Change Toast */}
      <AnimatePresence>
        {activeToast && (
          <motion.div
            key={activeToast.id}
            initial={{ opacity: 0, y: -16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.96 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            role="status"
            aria-live="polite"
            className="fixed top-[max(1rem,env(safe-area-inset-top))] inset-x-3 sm:left-auto sm:right-5 sm:w-96 z-[95] pointer-events-none"
          >
            <div className="pointer-events-auto rounded-2xl bg-[#161C17] text-[#FBFBF7] border border-white/15 shadow-2xl p-3.5 flex items-start gap-3">
              <div className="w-9 h-9 rounded-full bg-white/12 flex items-center justify-center shrink-0 mt-0.5">
                <Bell className="w-4 h-4 text-[#FBFBF7]" />
              </div>
              <button
                type="button"
                onClick={handleToastClick}
                className="flex-1 min-w-0 text-left space-y-0.5"
              >
                <p className="text-xs font-bold leading-snug">
                  Pedido #{activeToast.orderNumber}: {activeToast.statusLabel}
                </p>
                {activeToast.statusMessage ? (
                  <p className="text-[11px] text-[#FBFBF7]/80 line-clamp-2 leading-snug">
                    {activeToast.statusMessage}
                  </p>
                ) : (
                  <p className="text-[11px] text-[#FBFBF7]/75">
                    Tocá para ver el detalle en Mis pedidos.
                  </p>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  clearToastTimer();
                  setActiveToast(null);
                }}
                aria-label="Cerrar notificación"
                className="w-7 h-7 rounded-full flex items-center justify-center text-[#FBFBF7]/70 hover:text-[#FBFBF7] hover:bg-white/10 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </OrderNotificationsContext.Provider>
  );
}

export function useOrderNotifications() {
  const ctx = useContext(OrderNotificationsContext);
  if (!ctx) {
    throw new Error('useOrderNotifications debe usarse dentro de OrderNotificationsProvider');
  }
  return ctx;
}
