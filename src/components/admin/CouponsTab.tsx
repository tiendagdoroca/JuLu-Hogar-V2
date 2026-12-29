import { useMemo, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  Ticket,
  Trash2,
} from 'lucide-react';
import { BottomSheet } from '../BottomSheet';
import {
  formatCouponDiscountLabel,
  getCouponStatus,
  isValidCouponCode,
  normalizeCouponCode,
} from '../../lib/coupons';
import { FIELD_LIMITS, formatARS } from '../../lib/format';
import { parseIntegerInput, sanitizeIntegerInput } from '../../lib/numericInput';
import {
  createCouponAdmin,
  deleteCouponAdmin,
  toggleCouponActiveAdmin,
  updateCouponAdmin,
} from '../../services/storeService';
import type { Coupon, CouponType } from '../../types/store';

interface CouponsTabProps {
  coupons: Coupon[];
  onRefresh: () => Promise<void>;
  onNotify: (message: string, tone?: 'ok' | 'error') => void;
}

function toDatetimeLocalValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

function getDefaultRange(): { start: string; end: string } {
  const now = new Date();
  const nextMonth = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  return {
    start: toDatetimeLocalValue(now),
    end: toDatetimeLocalValue(nextMonth),
  };
}

function formatDateRange(startsAt: Coupon['startsAt'], endsAt: Coupon['endsAt']): string {
  const fmt = new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const startStr = startsAt ? fmt.format(startsAt.toDate()) : '—';
  const endStr = endsAt ? fmt.format(endsAt.toDate()) : '—';
  return `${startStr} → ${endStr}`;
}

function getStatusMeta(coupon: Coupon): { label: string; toneClass: string } {
  const status = getCouponStatus(coupon);
  switch (status) {
    case 'vigente':
      return {
        label: 'Vigente',
        toneClass: 'border-emerald-400/30 bg-emerald-400/12 text-emerald-200',
      };
    case 'programado':
      return {
        label: 'Programado',
        toneClass: 'border-amber-400/30 bg-amber-400/10 text-amber-200',
      };
    case 'vencido':
      return {
        label: 'Vencido',
        toneClass: 'border-red-400/30 bg-red-400/10 text-red-200',
      };
    default:
      return {
        label: 'Inactivo',
        toneClass: 'border-white/12 bg-white/5 text-[#A1A8A3]',
      };
  }
}

export function CouponsTab({ coupons, onRefresh, onNotify }: CouponsTabProps) {
  const defaults = useMemo(() => getDefaultRange(), []);
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [type, setType] = useState<CouponType>('percent');
  const [valueText, setValueText] = useState('10');
  const [minSubtotalText, setMinSubtotalText] = useState('0');
  const [maxDiscountText, setMaxDiscountText] = useState('0');
  const [startsAtText, setStartsAtText] = useState(defaults.start);
  const [endsAtText, setEndsAtText] = useState(defaults.end);
  const [active, setActive] = useState(true);
  const [visible, setVisible] = useState(true);
  const [excludeDiscounted, setExcludeDiscounted] = useState(false);

  const [saving, setSaving] = useState(false);
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [initialSnapshot, setInitialSnapshot] = useState('');
  const [confirmDeleteCode, setConfirmDeleteCode] = useState<string | null>(null);
  const [busyCode, setBusyCode] = useState<string | null>(null);

  const formId = 'coupon-editor-form';

  const buildSnapshot = (state: {
    code: string;
    title: string;
    type: CouponType;
    valueText: string;
    minSubtotalText: string;
    maxDiscountText: string;
    startsAtText: string;
    endsAtText: string;
    active: boolean;
    visible: boolean;
    excludeDiscounted: boolean;
  }) => JSON.stringify(state);

  const currentSnapshot = useMemo(
    () =>
      buildSnapshot({
        code,
        title,
        type,
        valueText,
        minSubtotalText,
        maxDiscountText,
        startsAtText,
        endsAtText,
        active,
        visible,
        excludeDiscounted,
      }),
    [
      active,
      code,
      endsAtText,
      excludeDiscounted,
      maxDiscountText,
      minSubtotalText,
      startsAtText,
      title,
      type,
      valueText,
      visible,
    ]
  );

  const isDirty = Boolean(formOpen && initialSnapshot && currentSnapshot !== initialSnapshot);

  const resetForm = () => {
    const nextRange = getDefaultRange();
    setCode('');
    setTitle('');
    setType('percent');
    setValueText('10');
    setMinSubtotalText('0');
    setMaxDiscountText('0');
    setStartsAtText(nextRange.start);
    setEndsAtText(nextRange.end);
    setActive(true);
    setVisible(true);
    setExcludeDiscounted(false);
    setEditingCode(null);
    return nextRange;
  };

  const handleOpenCreate = () => {
    const nextRange = resetForm();
    setInitialSnapshot(
      buildSnapshot({
        code: '',
        title: '',
        type: 'percent',
        valueText: '10',
        minSubtotalText: '0',
        maxDiscountText: '0',
        startsAtText: nextRange.start,
        endsAtText: nextRange.end,
        active: true,
        visible: true,
        excludeDiscounted: false,
      })
    );
    setFormOpen(true);
  };

  const handleStartEdit = (coupon: Coupon) => {
    const fallbackRange = getDefaultRange();
    const nextStart = coupon.startsAt
      ? toDatetimeLocalValue(coupon.startsAt.toDate())
      : fallbackRange.start;
    const nextEnd = coupon.endsAt
      ? toDatetimeLocalValue(coupon.endsAt.toDate())
      : fallbackRange.end;
    const nextValue = String(coupon.value);
    const nextMin = String(coupon.minSubtotal);
    const nextMax = String(coupon.maxDiscount);
    setEditingCode(coupon.code);
    setCode(coupon.code);
    setTitle(coupon.title);
    setType(coupon.type);
    setValueText(nextValue);
    setMinSubtotalText(nextMin);
    setMaxDiscountText(nextMax);
    setStartsAtText(nextStart);
    setEndsAtText(nextEnd);
    setActive(coupon.active);
    setVisible(coupon.visible);
    setExcludeDiscounted(coupon.excludeDiscounted);
    setInitialSnapshot(
      buildSnapshot({
        code: coupon.code,
        title: coupon.title,
        type: coupon.type,
        valueText: nextValue,
        minSubtotalText: nextMin,
        maxDiscountText: nextMax,
        startsAtText: nextStart,
        endsAtText: nextEnd,
        active: coupon.active,
        visible: coupon.visible,
        excludeDiscounted: coupon.excludeDiscounted,
      })
    );
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = normalizeCouponCode(editingCode ?? code);
    const cleanTitle = title.trim();
    const parsedValue = parseIntegerInput(valueText);
    const parsedMin = parseIntegerInput(minSubtotalText);
    const parsedMax = parseIntegerInput(maxDiscountText);
    const startDate = new Date(startsAtText);
    const endDate = new Date(endsAtText);

    if (!isValidCouponCode(cleanCode)) {
      onNotify(
        'El código debe tener entre 3 y 20 caracteres (solo letras A-Z y números 0-9).',
        'error'
      );
      return;
    }
    if (!cleanTitle) {
      onNotify('Ingresá un título para el cupón.', 'error');
      return;
    }
    if (type === 'percent') {
      if (
        !Number.isFinite(parsedValue) ||
        parsedValue < FIELD_LIMITS.discountMinPercent ||
        parsedValue > FIELD_LIMITS.discountMaxPercent
      ) {
        onNotify(
          `El porcentaje debe estar entre ${FIELD_LIMITS.discountMinPercent}% y ${FIELD_LIMITS.discountMaxPercent}%.`,
          'error'
        );
        return;
      }
    } else if (!Number.isFinite(parsedValue) || parsedValue <= 0) {
      onNotify('El monto fijo debe ser mayor a $0.', 'error');
      return;
    }
    if (!Number.isFinite(parsedMin) || parsedMin < 0) {
      onNotify('El subtotal mínimo debe ser $0 o mayor.', 'error');
      return;
    }
    if (!Number.isFinite(parsedMax) || parsedMax < 0) {
      onNotify('El tope máximo debe ser $0 (sin tope) o mayor.', 'error');
      return;
    }
    if (!Number.isFinite(startDate.getTime()) || !Number.isFinite(endDate.getTime())) {
      onNotify('Ingresá fechas válidas de inicio y fin.', 'error');
      return;
    }
    if (endDate.getTime() < startDate.getTime()) {
      onNotify('La fecha de fin debe ser posterior o igual al inicio.', 'error');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title: cleanTitle,
        type,
        value: parsedValue,
        minSubtotal: parsedMin,
        maxDiscount: parsedMax,
        startsAt: startDate,
        endsAt: endDate,
        active,
        visible,
        excludeDiscounted,
      };
      if (editingCode) {
        await updateCouponAdmin(editingCode, payload);
      } else {
        await createCouponAdmin({ code: cleanCode, ...payload });
      }
      setFormOpen(false);
      await onRefresh();
      onNotify('Cambios aplicados');
    } catch (error) {
      const msg =
        error instanceof Error && error.message
          ? error.message
          : 'No se pudo guardar el cupón.';
      onNotify(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (coupon: Coupon) => {
    setBusyCode(coupon.code);
    try {
      await toggleCouponActiveAdmin(coupon.code, !coupon.active);
      await onRefresh();
      onNotify('Cambios aplicados');
    } catch {
      onNotify('No se pudo actualizar el cupón.', 'error');
    } finally {
      setBusyCode(null);
    }
  };

  const handleDelete = async (couponCode: string) => {
    setBusyCode(couponCode);
    try {
      await deleteCouponAdmin(couponCode);
      if (editingCode === couponCode) {
        setFormOpen(false);
      }
      setConfirmDeleteCode(null);
      await onRefresh();
      onNotify('Cupón eliminado.');
    } catch {
      onNotify('No se pudo eliminar el cupón.', 'error');
    } finally {
      setBusyCode(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-end">
        <button
          type="button"
          onClick={handleOpenCreate}
          className="h-11 px-4 rounded-xl bg-[#F3F4F1] text-[#0B0D0C] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90"
        >
          <Plus className="w-4 h-4" />
          <span>Nuevo cupón</span>
        </button>
      </div>

      {coupons.length === 0 ? (
        <div className="rounded-2xl border border-white/8 bg-[#131614] py-16 px-6 text-center space-y-2">
          <Ticket className="w-7 h-7 mx-auto text-[#A1A8A3]/70" />
          <p className="text-sm text-[#A1A8A3]">Todavía no creaste cupones de descuento.</p>
        </div>
      ) : (
        <div className="rounded-2xl border border-white/10 bg-[#131614] overflow-hidden divide-y divide-white/8">
          {coupons.map((coupon) => {
            const status = getStatusMeta(coupon);
            const isConfirming = confirmDeleteCode === coupon.code;
            const isBusy = busyCode === coupon.code;

            return (
              <div
                key={coupon.code}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold tracking-wider px-2.5 py-0.5 rounded-lg border border-dashed border-white/25 bg-white/8 text-[#F3F4F1]">
                      {coupon.code}
                    </span>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white/12 text-[#F3F4F1] tabular-nums">
                      {formatCouponDiscountLabel(coupon)}
                    </span>
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${status.toneClass}`}
                    >
                      {status.label}
                    </span>
                    {!coupon.visible && (
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-full border border-white/12 bg-white/4 text-[#A1A8A3]">
                        Solo con código
                      </span>
                    )}
                  </div>

                  <p className="text-sm font-medium text-[#F3F4F1] truncate">{coupon.title}</p>

                  <p className="text-xs text-[#A1A8A3] tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span>{formatDateRange(coupon.startsAt, coupon.endsAt)}</span>
                    {coupon.minSubtotal > 0 && <span>· Mín. {formatARS(coupon.minSubtotal)}</span>}
                    {coupon.maxDiscount > 0 && <span>· Tope {formatARS(coupon.maxDiscount)}</span>}
                    {coupon.excludeDiscounted && <span>· Sin productos con dto.</span>}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleToggleActive(coupon)}
                    title={coupon.active ? 'Pausar cupón' : 'Activar cupón'}
                    className="w-9 h-9 rounded-full border border-white/10 bg-white/4 flex items-center justify-center text-[#C3CBC5] hover:text-[#F3F4F1] hover:bg-white/10 disabled:opacity-40"
                  >
                    {coupon.active ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStartEdit(coupon)}
                    title="Editar"
                    className="w-9 h-9 rounded-full border border-white/10 bg-white/4 flex items-center justify-center text-[#C3CBC5] hover:text-[#F3F4F1] hover:bg-white/10"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>

                  {isConfirming ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(coupon.code)}
                        className="px-3 h-9 rounded-full bg-red-500/20 text-red-200 text-xs font-semibold hover:bg-red-500/30"
                      >
                        Confirmar
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteCode(null)}
                        className="px-2.5 h-9 rounded-full text-xs text-[#A1A8A3] hover:text-[#F3F4F1]"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteCode(coupon.code)}
                      title="Eliminar"
                      className="w-9 h-9 rounded-full border border-white/10 bg-white/4 flex items-center justify-center text-red-300 hover:bg-red-500/15"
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

      <BottomSheet
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingCode ? 'Editar cupón' : 'Nuevo cupón'}
        variant="dark"
        zIndexClass="z-[70]"
        maxWidthClass="sm:max-w-xl"
        maxHeightClass="max-h-[92dvh]"
        bodyClassName="px-5 pt-4 pb-6 space-y-5"
        confirmClose={isDirty}
        footer={
          <div className="px-5 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-white/10 bg-[#131614]">
            <button
              type="submit"
              form={formId}
              disabled={saving}
              className="w-full h-11 rounded-xl bg-[#F3F4F1] text-[#0B0D0C] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : editingCode ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              <span>{editingCode ? 'Guardar cambios' : 'Crear cupón'}</span>
            </button>
          </div>
        }
      >
        <form id={formId} onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <label className="sm:col-span-5 space-y-1.5">
              <span className="text-xs font-semibold text-[#C3CBC5]">Código</span>
              <input
                type="text"
                required
                disabled={Boolean(editingCode)}
                minLength={FIELD_LIMITS.couponCodeMin}
                maxLength={FIELD_LIMITS.couponCodeMax}
                value={code}
                onChange={(e) => setCode(normalizeCouponCode(e.target.value))}
                placeholder="Ej. BIENVENIDA10"
                className="w-full h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm font-mono uppercase tracking-wider text-[#F3F4F1] disabled:opacity-55 disabled:cursor-not-allowed"
              />
              {editingCode && (
                <span className="block text-[11px] text-[#A1A8A3]">
                  El código no se puede editar.
                </span>
              )}
            </label>

            <label className="sm:col-span-7 space-y-1.5">
              <span className="text-xs font-semibold text-[#C3CBC5]">Título</span>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.couponTitle}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej. 10% en tu primera compra"
                className="w-full h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1]"
              />
            </label>

            <div className="sm:col-span-6 space-y-1.5">
              <span className="text-xs font-semibold text-[#C3CBC5]">Tipo de descuento</span>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#0B0D0C] border border-white/12">
                <button
                  type="button"
                  onClick={() => {
                    setType('percent');
                    const n = parseIntegerInput(valueText);
                    if (n > FIELD_LIMITS.discountMaxPercent) {
                      setValueText('10');
                    }
                  }}
                  className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
                    type === 'percent'
                      ? 'bg-[#F3F4F1] text-[#0B0D0C]'
                      : 'text-[#A1A8A3] hover:text-[#F3F4F1]'
                  }`}
                >
                  Porcentaje (%)
                </button>
                <button
                  type="button"
                  onClick={() => setType('fixed')}
                  className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
                    type === 'fixed'
                      ? 'bg-[#F3F4F1] text-[#0B0D0C]'
                      : 'text-[#A1A8A3] hover:text-[#F3F4F1]'
                  }`}
                >
                  Monto fijo ($)
                </button>
              </div>
            </div>

            <label className="sm:col-span-6 space-y-1.5">
              <span className="text-xs font-semibold text-[#C3CBC5]">
                {type === 'percent' ? 'Descuento (%)' : 'Descuento ($ ARS)'}
              </span>
              <div className="relative">
                <input
                  type="text"
                  inputMode="numeric"
                  value={valueText}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setValueText(sanitizeIntegerInput(e.target.value))}
                  className="w-full h-11 pl-3.5 pr-9 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm tabular-nums text-[#F3F4F1]"
                />
                <span
                  aria-hidden="true"
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[#A1A8A3]"
                >
                  {type === 'percent' ? '%' : '$'}
                </span>
              </div>
            </label>

            <label className="sm:col-span-6 space-y-1.5">
              <span className="text-xs font-semibold text-[#C3CBC5]">Compra mínima ($)</span>
              <input
                type="text"
                inputMode="numeric"
                value={minSubtotalText}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setMinSubtotalText(sanitizeIntegerInput(e.target.value))}
                className="w-full h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm tabular-nums text-[#F3F4F1]"
              />
              <span className="block text-[11px] text-[#A1A8A3]">0 = sin mínimo</span>
            </label>

            <label className="sm:col-span-6 space-y-1.5">
              <span className="text-xs font-semibold text-[#C3CBC5]">Tope máximo ($)</span>
              <input
                type="text"
                inputMode="numeric"
                value={maxDiscountText}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setMaxDiscountText(sanitizeIntegerInput(e.target.value))}
                className="w-full h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm tabular-nums text-[#F3F4F1]"
              />
              <span className="block text-[11px] text-[#A1A8A3]">0 = sin tope</span>
            </label>

            <label className="sm:col-span-6 space-y-1.5">
              <span className="text-xs font-semibold text-[#C3CBC5]">Inicio</span>
              <input
                type="datetime-local"
                required
                value={startsAtText}
                onChange={(e) => setStartsAtText(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1]"
              />
            </label>

            <label className="sm:col-span-6 space-y-1.5">
              <span className="text-xs font-semibold text-[#C3CBC5]">Fin</span>
              <input
                type="datetime-local"
                required
                value={endsAtText}
                onChange={(e) => setEndsAtText(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1]"
              />
            </label>
          </div>

          <div className="space-y-3 pt-2 border-t border-white/8">
            <label className="flex items-start gap-2.5 text-xs text-[#C3CBC5] cursor-pointer">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-[#D5E0D7] shrink-0"
              />
              <span>Cupón activo</span>
            </label>

            <label className="flex items-start gap-2.5 text-xs text-[#C3CBC5] cursor-pointer">
              <input
                type="checkbox"
                checked={visible}
                onChange={(e) => setVisible(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-[#D5E0D7] shrink-0"
              />
              <span className="space-y-0.5">
                <span className="block font-medium text-[#F3F4F1]">Mostrar a los clientes</span>
                <span className="block text-[11px] text-[#A1A8A3]">
                  Si está apagado, solo se usa escribiendo el código.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 text-xs text-[#C3CBC5] cursor-pointer">
              <input
                type="checkbox"
                checked={excludeDiscounted}
                onChange={(e) => setExcludeDiscounted(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-[#D5E0D7] shrink-0"
              />
              <span className="space-y-0.5">
                <span className="block font-medium text-[#F3F4F1]">
                  Excluir productos con descuento
                </span>
                <span className="block text-[11px] text-[#A1A8A3]">
                  Solo cuenta el subtotal de productos sin promo ni oferta propia.
                </span>
              </span>
            </label>
          </div>
        </form>
      </BottomSheet>
    </div>
  );
}
