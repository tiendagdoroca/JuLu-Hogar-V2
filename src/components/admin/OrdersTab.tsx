import { useMemo, useState } from 'react';
import { Check, ChevronDown, ExternalLink, Loader2, MessageSquareText, Save } from 'lucide-react';
import { BottomSheet } from '../BottomSheet';
import { FIELD_LIMITS, formatARS, SHIPPING_METHOD_LABELS } from '../../lib/format';
import { isValidGoogleMapsUrl } from '../../lib/googleMaps';
import { validateAdminStatusMessage } from '../../lib/orderNotifications';
import { countOrdersByStatus, type OrderFilterValue } from '../../lib/orders';
import { ORDER_ALLOWED_TRANSITIONS } from '../../lib/rbac';
import { updateOrderAdmin } from '../../services/storeService';
import {
  ORDER_STATUS_LABELS,
  type Order,
  type OrderInventoryState,
  type OrderStatus,
} from '../../types/store';

interface OrdersTabProps {
  orders: Order[];
  onRefresh: () => Promise<void>;
  onNotify: (text: string, tone?: 'ok' | 'error') => void;
}

const BASE_FILTER_OPTIONS: OrderFilterValue[] = [
  'pending',
  'confirmed',
  'shipped',
  'delivered',
  'cancelled',
  'all',
];

const FILTER_LABELS: Record<OrderFilterValue, string> = {
  all: 'Todos',
  pending: 'Pendientes',
  confirmed: 'Confirmados',
  preparing: 'En preparación',
  shipped: 'Enviados',
  delivered: 'Entregados',
  cancelled: 'Cancelados',
};

const INVENTORY_STATE_LABELS: Record<Exclude<OrderInventoryState, 'none'>, string> = {
  reserved: 'Stock reservado',
  delivered: 'Stock descontado',
  released: 'Reserva liberada',
};

function formatDate(order: Order): string {
  const ms = order.createdAt?.toMillis?.();
  if (!ms) return 'Reciente';
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

export function OrdersTab({ orders, onRefresh, onNotify }: OrdersTabProps) {
  const [filter, setFilter] = useState<OrderFilterValue>('pending');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusModal, setStatusModal] = useState<{
    order: Order;
    nextStatus: 'confirmed' | 'cancelled';
  } | null>(null);
  const [statusMessageDraft, setStatusMessageDraft] = useState('');
  const [statusMessageError, setStatusMessageError] = useState('');

  const countsByStatus = useMemo(() => countOrdersByStatus(orders), [orders]);

  const filterOptions = useMemo<OrderFilterValue[]>(() => {
    if (countsByStatus.preparing > 0) {
      return [
        'pending',
        'confirmed',
        'preparing',
        'shipped',
        'delivered',
        'cancelled',
        'all',
      ];
    }
    return BASE_FILTER_OPTIONS;
  }, [countsByStatus.preparing]);

  const filtered = useMemo(() => {
    if (filter === 'all') return orders;
    return orders.filter((o) => o.status === filter);
  }, [filter, orders]);

  const handleStatusChange = async (
    order: Order,
    nextStatus: OrderStatus,
    statusMessage?: string
  ): Promise<boolean> => {
    if (nextStatus === order.status) return false;
    setBusyId(order.id);
    try {
      await updateOrderAdmin(order.id, {
        status: nextStatus,
        adminNotes: notesDraft[order.id] ?? order.adminNotes,
        ...(statusMessage !== undefined ? { statusMessage } : {}),
      });
      await onRefresh();
      onNotify(`Pedido actualizado a ${ORDER_STATUS_LABELS[nextStatus]}`);
      return true;
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Transición de estado no permitida o error al guardar.';
      onNotify(msg, 'error');
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const handleRequestStatusClick = (order: Order, nextStatus: OrderStatus) => {
    if (nextStatus === 'confirmed' || nextStatus === 'cancelled') {
      setStatusMessageDraft('');
      setStatusMessageError('');
      setStatusModal({ order, nextStatus });
      return;
    }
    void handleStatusChange(order, nextStatus);
  };

  const handleSubmitStatusModal = async () => {
    if (!statusModal) return;
    const validation = validateAdminStatusMessage(
      statusModal.nextStatus,
      statusMessageDraft
    );
    if (!validation.valid) {
      setStatusMessageError(validation.error ?? 'Revisá el mensaje.');
      return;
    }
    setStatusMessageError('');
    const ok = await handleStatusChange(
      statusModal.order,
      statusModal.nextStatus,
      validation.sanitized
    );
    if (ok) {
      setStatusModal(null);
      setStatusMessageDraft('');
      setStatusMessageError('');
    }
  };

  const handleSaveNotes = async (order: Order) => {
    setBusyId(order.id);
    try {
      await updateOrderAdmin(order.id, {
        adminNotes: notesDraft[order.id] ?? order.adminNotes,
      });
      await onRefresh();
      onNotify('Notas del pedido guardadas.');
    } catch {
      onNotify('No se pudieron guardar las notas.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={() => setFilterSheetOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={filterSheetOpen}
        aria-label="Filtrar pedidos por estado"
        className="w-full min-w-0 h-11 px-4 rounded-full bg-[#131614] border border-white/10 hover:border-white/25 text-sm font-medium text-[#F3F4F1] flex items-center justify-between gap-3 transition-colors"
      >
        <span className="flex items-center gap-2 min-w-0">
          <span className="truncate">{FILTER_LABELS[filter]}</span>
          <span className="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full bg-white/10 text-[11px] font-semibold tabular-nums text-[#D5E0D7] shrink-0">
            {countsByStatus[filter]}
          </span>
        </span>
        <ChevronDown className="w-4 h-4 text-[#A1A8A3] shrink-0" />
      </button>

      <BottomSheet
        open={filterSheetOpen}
        onClose={() => setFilterSheetOpen(false)}
        title="Filtrar pedidos"
        variant="dark"
        zIndexClass="z-[70]"
        disableBackdropBlur
        maxHeightClass="max-h-[80dvh]"
        bodyClassName="px-5 py-4 space-y-2 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
      >
        <div role="radiogroup" aria-label="Filtrar pedidos por estado" className="space-y-2">
          {filterOptions.map((opt) => {
            const selected = filter === opt;
            const count = countsByStatus[opt];
            return (
              <button
                key={opt}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => {
                  setFilter(opt);
                  setFilterSheetOpen(false);
                }}
                className={`w-full min-h-[52px] px-4 py-2.5 rounded-2xl border flex items-center justify-between gap-3 text-left text-sm font-semibold transition-colors ${
                  selected
                    ? 'bg-[#F3F4F1] text-[#0B0D0C] border-[#F3F4F1]'
                    : 'bg-[#0B0D0C] text-[#F3F4F1] border-white/12 hover:border-white/30'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                      selected
                        ? 'border-[#0B0D0C] bg-[#0B0D0C]/10'
                        : 'border-white/30'
                    }`}
                    aria-hidden="true"
                  >
                    {selected && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                  </span>
                  <span className="truncate">{FILTER_LABELS[opt]}</span>
                </span>
                <span
                  className={`inline-flex items-center justify-center min-w-[26px] h-6 px-2 rounded-full text-xs font-bold tabular-nums shrink-0 ${
                    selected
                      ? 'bg-[#0B0D0C] text-[#F3F4F1]'
                      : opt === 'pending' && count > 0
                        ? 'bg-emerald-500 text-[#0B0D0C]'
                        : 'bg-white/10 text-[#C3CBC5]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </BottomSheet>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-white/8 bg-[#131614] py-16 text-center text-sm text-[#A1A8A3]">
          No hay pedidos en esta categoría.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((order) => {
            const nextStatuses = ORDER_ALLOWED_TRANSITIONS[order.status];
            const isBusy = busyId === order.id;
            const currentNotes = notesDraft[order.id] ?? order.adminNotes;
            const invState =
              order.inventoryState && order.inventoryState !== 'none'
                ? order.inventoryState
                : null;

            return (
              <div
                key={order.id}
                className="rounded-2xl border border-white/10 bg-[#131614] p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-xs text-[#A1A8A3] tabular-nums">
                      #{order.id.slice(0, 8).toUpperCase()} · {formatDate(order)}
                    </p>
                    <p className="font-display text-base font-semibold text-[#F3F4F1] truncate">
                      {order.customerName}{' '}
                      <span className="text-xs font-normal text-[#A1A8A3]">
                        ({order.customerEmail})
                      </span>
                    </p>
                    {order.customerPhone && (
                      <p className="text-xs text-[#A1A8A3]">Tel: {order.customerPhone}</p>
                    )}
                  </div>

                  <div className="text-right space-y-1">
                    <p className="font-display text-lg font-bold tabular-nums text-[#F3F4F1]">
                      {formatARS(order.total)}
                    </p>
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <span className="inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold border border-white/15 bg-white/8 text-[#F3F4F1]">
                        {ORDER_STATUS_LABELS[order.status]}
                      </span>
                      {invState && (
                        <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-medium border border-emerald-400/20 bg-emerald-400/10 text-emerald-200">
                          {INVENTORY_STATE_LABELS[invState]}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <ul className="text-xs text-[#C3CBC5] space-y-1 border-t border-b border-white/8 py-2.5">
                  {order.items.map((item, idx) => (
                    <li key={`${item.productId}-${idx}`} className="flex justify-between gap-2">
                      <span className="truncate flex items-center gap-1.5 flex-wrap">
                        <span>{item.qty}× {item.name}</span>
                        {item.size && item.size !== 'Único' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-[#F3F4F1] font-medium">
                            {item.size}
                          </span>
                        )}
                      </span>
                      <span className="tabular-nums shrink-0">{formatARS(item.lineTotal)}</span>
                    </li>
                  ))}
                </ul>

                <div className="rounded-xl border border-white/8 bg-[#0B0D0C] px-3.5 py-2.5 text-xs space-y-1.5">
                  <div className="space-y-1 pb-2 border-b border-white/8 text-[#A1A8A3]">
                    <div className="flex justify-between gap-2">
                      <span>Subtotal</span>
                      <span className="tabular-nums text-[#F3F4F1]">
                        {formatARS(order.subtotal)}
                      </span>
                    </div>
                    {order.discountAmount > 0 && (
                      <div className="flex justify-between gap-2 text-emerald-300">
                        <span>
                          Descuento{order.couponCode ? ` (${order.couponCode})` : ''}
                        </span>
                        <span className="tabular-nums">-{formatARS(order.discountAmount)}</span>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#F3F4F1]">
                        Envío: {SHIPPING_METHOD_LABELS[order.shippingMethod]}
                      </span>
                      <span className="text-[#D5E0D7] font-semibold tabular-nums">
                        {order.isQuote ? 'A cotizar' : formatARS(order.shippingCost)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2 pt-1 border-t border-white/8 font-bold text-[#F3F4F1]">
                      <span>Total</span>
                      <span className="tabular-nums">{formatARS(order.total)}</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-[#A1A8A3]">
                    {(order.shipping.fullName || order.customerName) && (
                      <p className="truncate">
                        <span className="text-[#C3CBC5]">Nombre:</span>{' '}
                        {order.shipping.fullName || order.customerName}
                      </p>
                    )}
                    {order.shipping.dni && (
                      <p className="tabular-nums truncate">
                        <span className="text-[#C3CBC5]">DNI:</span> {order.shipping.dni}
                      </p>
                    )}
                    {(order.shipping.phone || order.customerPhone) && (
                      <p className="tabular-nums truncate">
                        <span className="text-[#C3CBC5]">Tel:</span>{' '}
                        {order.shipping.phone || order.customerPhone}
                      </p>
                    )}
                    {order.shippingMethod === 'retiroVendedor' ? (
                      <>
                        {order.shipping.pickupAddress && (
                          <p className="sm:col-span-2 break-words">
                            <span className="text-[#C3CBC5]">Punto de retiro:</span>{' '}
                            {order.shipping.pickupAddress}
                          </p>
                        )}
                      </>
                    ) : order.shippingMethod === 'envioZona' ? (
                      <>
                        {(order.shipping.shippingZoneName || order.shipping.city) && (
                          <p className="truncate">
                            <span className="text-[#C3CBC5]">Localidad:</span>{' '}
                            {order.shipping.shippingZoneName || order.shipping.city}
                          </p>
                        )}
                        {(order.shipping.province || order.shipping.postalCode) && (
                          <p className="truncate">
                            <span className="text-[#C3CBC5]">Ubicación:</span>{' '}
                            {[
                              order.shipping.province,
                              order.shipping.postalCode ? `CP ${order.shipping.postalCode}` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                        <p className="sm:col-span-2 break-words">
                          <span className="text-[#C3CBC5]">Dirección:</span>{' '}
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
                        {order.shipping.references && (
                          <p className="sm:col-span-2 break-words">
                            <span className="text-[#C3CBC5]">Referencias:</span>{' '}
                            {order.shipping.references}
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        {(order.shipping.province || order.shipping.postalCode) && (
                          <p className="truncate">
                            <span className="text-[#C3CBC5]">Ubicación:</span>{' '}
                            {[
                              order.shipping.province,
                              order.shipping.postalCode ? `CP ${order.shipping.postalCode}` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        )}
                        {order.shipping.city && (
                          <p className="truncate">
                            <span className="text-[#C3CBC5]">Localidad:</span> {order.shipping.city}
                          </p>
                        )}
                        {(order.shipping.branch || order.shipping.address) && (
                          <p className="sm:col-span-2 break-words">
                            <span className="text-[#C3CBC5]">
                              {order.shipping.branch ? 'Sucursal:' : 'Dirección:'}
                            </span>{' '}
                            {order.shipping.branch || order.shipping.address}
                          </p>
                        )}
                      </>
                    )}
                    {order.shipping.mapsUrl && isValidGoogleMapsUrl(order.shipping.mapsUrl) && (
                      <div className="sm:col-span-2 pt-0.5">
                        <a
                          href={order.shipping.mapsUrl.trim()}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300 underline underline-offset-2 hover:text-emerald-200"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Ver en Google Maps</span>
                        </a>
                      </div>
                    )}
                  </div>
                  {order.customerNotes && (
                    <p className="text-[#A1A8A3] pt-0.5">
                      <span className="text-[#C3CBC5]">Nota del cliente:</span>{' '}
                      {order.customerNotes}
                    </p>
                  )}
                  {order.statusMessage && (
                    <p className="text-[#D5E0D7] pt-0.5 flex items-start gap-1.5">
                      <MessageSquareText className="w-3.5 h-3.5 shrink-0 mt-0.5 text-emerald-300" />
                      <span>
                        <span className="text-[#C3CBC5] font-medium">Mensaje al cliente:</span>{' '}
                        {order.statusMessage}
                      </span>
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {nextStatuses.length === 0 ? (
                      <span className="text-xs text-[#A1A8A3]">
                        Estado final bloqueado ({ORDER_STATUS_LABELS[order.status]})
                      </span>
                    ) : (
                      nextStatuses.map((next) => (
                        <button
                          key={next}
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRequestStatusClick(order, next)}
                          className="h-8 px-3 rounded-full border border-white/15 bg-white/5 hover:bg-white/12 text-[11px] font-semibold text-[#F3F4F1] disabled:opacity-50"
                        >
                          → {ORDER_STATUS_LABELS[next]}
                        </button>
                      ))
                    )}
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <input
                      type="text"
                      value={currentNotes}
                      onChange={(e) =>
                        setNotesDraft((prev) => ({ ...prev, [order.id]: e.target.value }))
                      }
                      placeholder="Nota interna..."
                      className="flex-1 sm:w-56 h-8 px-3 rounded-full bg-[#0B0D0C] border border-white/10 text-xs text-[#F3F4F1]"
                    />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleSaveNotes(order)}
                      className="h-8 px-3 rounded-full bg-white/10 hover:bg-white/18 text-xs font-semibold text-[#F3F4F1] inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Save className="w-3 h-3" />
                      )}
                      <span>Guardar</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <BottomSheet
        open={Boolean(statusModal)}
        onClose={() => {
          if (busyId) return;
          setStatusModal(null);
          setStatusMessageDraft('');
          setStatusMessageError('');
        }}
        title={
          statusModal?.nextStatus === 'cancelled'
            ? 'Cancelar pedido'
            : 'Confirmar pedido'
        }
        variant="dark"
        zIndexClass="z-[70]"
        disableBackdropBlur
        maxHeightClass="max-h-[82dvh]"
        bodyClassName="px-5 py-4 space-y-4"
        footer={
          statusModal ? (
            <div className="px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-white/10 bg-[#131614] grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={busyId === statusModal.order.id}
                onClick={() => {
                  setStatusModal(null);
                  setStatusMessageDraft('');
                  setStatusMessageError('');
                }}
                className="w-full h-12 shrink-0 rounded-full border border-white/15 bg-white/5 hover:bg-white/10 text-sm font-semibold text-[#F3F4F1] transition-colors disabled:opacity-50"
              >
                Volver
              </button>
              <button
                type="button"
                disabled={busyId === statusModal.order.id}
                onClick={() => void handleSubmitStatusModal()}
                className={`w-full h-12 shrink-0 rounded-full text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 ${
                  statusModal.nextStatus === 'cancelled'
                    ? 'bg-red-600 hover:bg-red-500 text-white'
                    : 'bg-[#F3F4F1] hover:bg-white text-[#0B0D0C]'
                }`}
              >
                {busyId === statusModal.order.id && (
                  <Loader2 className="w-4 h-4 animate-spin" />
                )}
                <span>
                  {statusModal.nextStatus === 'cancelled'
                    ? 'Cancelar pedido'
                    : 'Confirmar pedido'}
                </span>
              </button>
            </div>
          ) : null
        }
      >
        {statusModal && (
          <div className="space-y-3">
            <div className="rounded-xl border border-white/10 bg-[#0B0D0C] px-3.5 py-2.5 text-xs space-y-0.5">
              <p className="text-[#A1A8A3] tabular-nums">
                Pedido #{statusModal.order.id.slice(0, 8).toUpperCase()}
              </p>
              <p className="font-semibold text-[#F3F4F1] truncate">
                {statusModal.order.customerName}
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="admin-order-status-message"
                  className="text-xs font-semibold text-[#F3F4F1]"
                >
                  Mensaje para el cliente{' '}
                  <span className="font-normal text-[#A1A8A3]">
                    {statusModal.nextStatus === 'cancelled'
                      ? '(obligatorio)'
                      : '(opcional)'}
                  </span>
                </label>
                <span className="text-[11px] tabular-nums text-[#A1A8A3]">
                  {statusMessageDraft.length}/{FIELD_LIMITS.orderStatusMessage}
                </span>
              </div>
              <textarea
                id="admin-order-status-message"
                rows={4}
                maxLength={FIELD_LIMITS.orderStatusMessage}
                value={statusMessageDraft}
                onChange={(e) => {
                  setStatusMessageDraft(e.target.value);
                  if (statusMessageError) setStatusMessageError('');
                }}
                placeholder={
                  statusModal.nextStatus === 'cancelled'
                    ? 'Indicá el motivo de cancelación que verá el cliente...'
                    : 'Escribí un mensaje breve para el cliente (ej: cuándo se despacha)...'
                }
                className="w-full min-w-0 rounded-2xl bg-[#0B0D0C] border border-white/12 focus:border-white/35 focus:outline-none px-3.5 py-3 text-sm text-[#F3F4F1] placeholder:text-[#A1A8A3]/60 resize-none"
              />
              {statusMessageError && (
                <p className="text-xs font-medium text-red-400">
                  {statusMessageError}
                </p>
              )}
              <p className="text-[11px] text-[#A1A8A3]">
                Este mensaje se guarda separado de las notas internas y se muestra en las notificaciones del cliente.
              </p>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
