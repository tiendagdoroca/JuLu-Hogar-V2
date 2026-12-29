import { useMemo, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { BottomSheet } from '../BottomSheet';
import { FIELD_LIMITS, formatARS, isPromoActiveNow } from '../../lib/format';
import { parseIntegerInput, sanitizeIntegerInput } from '../../lib/numericInput';
import {
  createPromoAdmin,
  deletePromoAdmin,
  updatePromoAdmin,
} from '../../services/storeService';
import type { Product, Promo } from '../../types/store';
import { ImageWithFallback } from '../ImageWithFallback';

interface PromosTabProps {
  promos: Promo[];
  products: Product[];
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
  const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  return {
    start: toDatetimeLocalValue(now),
    end: toDatetimeLocalValue(nextWeek),
  };
}

function formatDateRange(startsAt: Promo['startsAt'], endsAt: Promo['endsAt']): string {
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

function getPromoStatusLabel(promo: Promo): { label: string; toneClass: string } {
  if (!promo.active) {
    return {
      label: 'Inactiva',
      toneClass: 'border-white/12 bg-white/5 text-[#A1A8A3]',
    };
  }
  const now = Date.now();
  const startMs = promo.startsAt?.toMillis?.() ?? 0;
  const endMs = promo.endsAt?.toMillis?.() ?? 0;
  if (now < startMs) {
    return {
      label: 'Programada',
      toneClass: 'border-amber-400/30 bg-amber-400/10 text-amber-200',
    };
  }
  if (now > endMs) {
    return {
      label: 'Vencida',
      toneClass: 'border-red-400/30 bg-red-400/10 text-red-200',
    };
  }
  if (isPromoActiveNow(promo, now)) {
    return {
      label: 'Vigente',
      toneClass: 'border-emerald-400/30 bg-emerald-400/12 text-emerald-200',
    };
  }
  return {
    label: 'Inactiva',
    toneClass: 'border-white/12 bg-white/5 text-[#A1A8A3]',
  };
}

export function PromosTab({
  promos,
  products,
  onRefresh,
  onNotify,
}: PromosTabProps) {
  const defaults = useMemo(() => getDefaultRange(), []);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [discountPercentText, setDiscountPercentText] = useState('15');
  const [startsAtText, setStartsAtText] = useState(defaults.start);
  const [endsAtText, setEndsAtText] = useState(defaults.end);
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [active, setActive] = useState(true);
  const [productSearch, setProductSearch] = useState('');
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [initialSnapshot, setInitialSnapshot] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const formId = 'promo-editor-form';

  const productMap = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) => p.name.toLowerCase().includes(q));
  }, [productSearch, products]);

  const selectedSet = useMemo(
    () => new Set(selectedProductIds),
    [selectedProductIds]
  );

  const buildSnapshot = (state: {
    name: string;
    description: string;
    discountPercentText: string;
    startsAtText: string;
    endsAtText: string;
    selectedProductIds: string[];
    active: boolean;
  }) => JSON.stringify(state);

  const currentSnapshot = useMemo(
    () =>
      buildSnapshot({
        name,
        description,
        discountPercentText,
        startsAtText,
        endsAtText,
        selectedProductIds,
        active,
      }),
    [active, description, discountPercentText, endsAtText, name, selectedProductIds, startsAtText]
  );

  const isDirty = Boolean(formOpen && initialSnapshot && currentSnapshot !== initialSnapshot);

  const resetForm = () => {
    const nextRange = getDefaultRange();
    setName('');
    setDescription('');
    setDiscountPercentText('15');
    setStartsAtText(nextRange.start);
    setEndsAtText(nextRange.end);
    setSelectedProductIds([]);
    setActive(true);
    setProductSearch('');
    setEditingId(null);
    return nextRange;
  };

  const handleOpenCreate = () => {
    const nextRange = resetForm();
    setInitialSnapshot(
      buildSnapshot({
        name: '',
        description: '',
        discountPercentText: '15',
        startsAtText: nextRange.start,
        endsAtText: nextRange.end,
        selectedProductIds: [],
        active: true,
      })
    );
    setFormOpen(true);
  };

  const handleStartEdit = (promo: Promo) => {
    const fallbackRange = getDefaultRange();
    const nextStart = promo.startsAt
      ? toDatetimeLocalValue(promo.startsAt.toDate())
      : fallbackRange.start;
    const nextEnd = promo.endsAt
      ? toDatetimeLocalValue(promo.endsAt.toDate())
      : fallbackRange.end;
    const nextDiscount = String(promo.discountPercent);
    setEditingId(promo.id);
    setName(promo.name);
    setDescription(promo.description);
    setDiscountPercentText(nextDiscount);
    setStartsAtText(nextStart);
    setEndsAtText(nextEnd);
    setSelectedProductIds(promo.productIds);
    setActive(promo.active);
    setProductSearch('');
    setInitialSnapshot(
      buildSnapshot({
        name: promo.name,
        description: promo.description,
        discountPercentText: nextDiscount,
        startsAtText: nextStart,
        endsAtText: nextEnd,
        selectedProductIds: promo.productIds,
        active: promo.active,
      })
    );
    setFormOpen(true);
  };

  const toggleProduct = (productId: string) => {
    setSelectedProductIds((prev) => {
      if (prev.includes(productId)) {
        return prev.filter((id) => id !== productId);
      }
      if (prev.length >= FIELD_LIMITS.promoMaxProducts) {
        onNotify(`Máximo ${FIELD_LIMITS.promoMaxProducts} productos por promo.`, 'error');
        return prev;
      }
      return [...prev, productId];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const parsedDiscount = parseIntegerInput(discountPercentText);
    const startDate = new Date(startsAtText);
    const endDate = new Date(endsAtText);

    if (!cleanName) {
      onNotify('Ingresá el nombre de la promo.', 'error');
      return;
    }
    if (
      !Number.isFinite(parsedDiscount) ||
      parsedDiscount < FIELD_LIMITS.discountMinPercent ||
      parsedDiscount > FIELD_LIMITS.discountMaxPercent
    ) {
      onNotify(
        `El descuento debe estar entre ${FIELD_LIMITS.discountMinPercent}% y ${FIELD_LIMITS.discountMaxPercent}%.`,
        'error'
      );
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
        name: cleanName,
        description: description.trim(),
        productIds: selectedProductIds,
        discountPercent: parsedDiscount,
        startsAt: startDate,
        endsAt: endDate,
        active,
      };
      if (editingId) {
        await updatePromoAdmin(editingId, payload);
      } else {
        await createPromoAdmin(payload);
      }
      setFormOpen(false);
      await onRefresh();
      onNotify('Cambios aplicados');
    } catch {
      onNotify('No se pudo guardar la promo.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (promo: Promo) => {
    if (!promo.startsAt || !promo.endsAt) {
      onNotify('La promo no tiene fechas válidas.', 'error');
      return;
    }
    setBusyId(promo.id);
    try {
      await updatePromoAdmin(promo.id, {
        name: promo.name,
        description: promo.description,
        productIds: promo.productIds,
        discountPercent: promo.discountPercent,
        startsAt: promo.startsAt.toDate(),
        endsAt: promo.endsAt.toDate(),
        active: !promo.active,
      });
      await onRefresh();
      onNotify('Cambios aplicados');
    } catch {
      onNotify('No se pudo actualizar la promo.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (promoId: string) => {
    setBusyId(promoId);
    try {
      await deletePromoAdmin(promoId);
      if (editingId === promoId) {
        setFormOpen(false);
      }
      setConfirmDeleteId(null);
      await onRefresh();
      onNotify('Promo eliminada.');
    } catch {
      onNotify('No se pudo eliminar la promo.', 'error');
    } finally {
      setBusyId(null);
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
          <span>Nueva promo</span>
        </button>
      </div>

      {promos.length === 0 ? (
        <div className="rounded-2xl border border-white/8 bg-[#131614] py-16 px-6 text-center">
          <p className="text-sm text-[#A1A8A3]">Todavía no creaste promociones.</p>
        </div>
      ) : (
        <div className="rounded-2xl border border-white/10 bg-[#131614] overflow-hidden divide-y divide-white/8">
          {promos.map((promo) => {
            const validProductCount = promo.productIds.filter((id) => productMap.has(id)).length;
            const status = getPromoStatusLabel(promo);
            const isConfirming = confirmDeleteId === promo.id;
            const isBusy = busyId === promo.id;

            return (
              <div
                key={promo.id}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-base font-semibold text-[#F3F4F1] truncate">
                      {promo.name}
                    </span>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white/12 text-[#F3F4F1] tabular-nums">
                      -{promo.discountPercent}%
                    </span>
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${status.toneClass}`}
                    >
                      {status.label}
                    </span>
                  </div>

                  {promo.description && (
                    <p className="text-xs text-[#C3CBC5] line-clamp-2">{promo.description}</p>
                  )}

                  <p className="text-xs text-[#A1A8A3] tabular-nums">
                    {formatDateRange(promo.startsAt, promo.endsAt)} · {validProductCount}{' '}
                    {validProductCount === 1 ? 'producto' : 'productos'}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleToggleActive(promo)}
                    title={promo.active ? 'Desactivar promo' : 'Activar promo'}
                    className="w-9 h-9 rounded-full border border-white/10 bg-white/4 flex items-center justify-center text-[#C3CBC5] hover:text-[#F3F4F1] hover:bg-white/10 disabled:opacity-40"
                  >
                    {promo.active ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStartEdit(promo)}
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
                        onClick={() => void handleDelete(promo.id)}
                        className="px-3 h-9 rounded-full bg-red-500/20 text-red-200 text-xs font-semibold hover:bg-red-500/30"
                      >
                        Confirmar
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 h-9 rounded-full text-xs text-[#A1A8A3] hover:text-[#F3F4F1]"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(promo.id)}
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
        title={editingId ? 'Editar promo' : 'Nueva promo'}
        variant="dark"
        zIndexClass="z-[70]"
        maxWidthClass="sm:max-w-2xl"
        maxHeightClass="max-h-[92dvh]"
        bodyClassName="px-4 sm:px-6 py-5"
        confirmClose={isDirty}
        footer={
          <div className="px-4 sm:px-6 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-white/10 bg-[#131614]">
            <button
              type="submit"
              form={formId}
              disabled={saving}
              className="w-full h-11 rounded-xl bg-[#F3F4F1] text-[#0B0D0C] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : editingId ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              <span>{editingId ? 'Guardar cambios' : 'Crear promo'}</span>
            </button>
          </div>
        }
      >
        <form id={formId} onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <label className="sm:col-span-8 space-y-1.5">
              <span className="text-xs font-semibold text-[#C3CBC5]">Nombre</span>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.promoName}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ej. Semana del Hogar"
                className="w-full h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1]"
              />
            </label>

            <label className="sm:col-span-4 space-y-1.5">
              <span className="text-xs font-semibold text-[#C3CBC5]">Descuento (%)</span>
              <div className="relative">
                <input
                  type="text"
                  inputMode="numeric"
                  value={discountPercentText}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setDiscountPercentText(sanitizeIntegerInput(e.target.value))}
                  className="w-full h-11 pl-3.5 pr-9 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm tabular-nums text-[#F3F4F1]"
                />
                <span
                  aria-hidden="true"
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[#A1A8A3]"
                >
                  %
                </span>
              </div>
            </label>

            <label className="sm:col-span-12 space-y-1.5">
              <span className="text-xs font-semibold text-[#C3CBC5]">Descripción</span>
              <textarea
                rows={2}
                maxLength={FIELD_LIMITS.promoDescription}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Descripción breve (opcional)"
                className="w-full p-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1] resize-y"
              />
            </label>

            <label className="sm:col-span-6 space-y-1.5">
              <span className="text-xs font-semibold text-[#C3CBC5]">Inicio (startsAt)</span>
              <input
                type="datetime-local"
                required
                value={startsAtText}
                onChange={(e) => setStartsAtText(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1]"
              />
            </label>

            <label className="sm:col-span-6 space-y-1.5">
              <span className="text-xs font-semibold text-[#C3CBC5]">Fin (endsAt)</span>
              <input
                type="datetime-local"
                required
                value={endsAtText}
                onChange={(e) => setEndsAtText(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1]"
              />
            </label>
          </div>

          {/* Product multi-select */}
          <div className="space-y-2.5 pt-2 border-t border-white/8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#C3CBC5]">
                Productos en promo ({selectedProductIds.length} / {FIELD_LIMITS.promoMaxProducts})
              </span>
              <div className="flex items-center gap-2">
                {filteredProducts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = new Set(selectedProductIds);
                      for (const p of filteredProducts) {
                        if (next.size >= FIELD_LIMITS.promoMaxProducts) break;
                        next.add(p.id);
                      }
                      setSelectedProductIds(Array.from(next));
                    }}
                    className="text-xs font-medium text-[#D5E0D7] hover:underline"
                  >
                    Sumar visibles
                  </button>
                )}
                {selectedProductIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedProductIds([])}
                    className="text-xs font-medium text-[#A1A8A3] hover:text-[#F3F4F1]"
                  >
                    Limpiar
                  </button>
                )}
              </div>
            </div>

            {products.length === 0 ? (
              <p className="text-xs text-[#A1A8A3]">Todavía no hay productos cargados.</p>
            ) : (
              <>
                <div className="relative">
                  <Search className="w-4 h-4 text-[#A1A8A3] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="Filtrar productos..."
                    className="w-full h-10 pl-10 pr-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-xs text-[#F3F4F1]"
                  />
                </div>

                <div className="max-h-60 overflow-y-auto overscroll-contain rounded-xl border border-white/10 bg-[#0B0D0C] divide-y divide-white/6">
                  {filteredProducts.length === 0 ? (
                    <p className="px-3.5 py-4 text-xs text-[#A1A8A3] text-center">
                      Sin coincidencias.
                    </p>
                  ) : (
                    filteredProducts.map((product) => {
                      const checked = selectedSet.has(product.id);
                      return (
                        <label
                          key={product.id}
                          className="px-3 py-2.5 flex items-center gap-3 cursor-pointer hover:bg-white/[0.03]"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleProduct(product.id)}
                            className="w-4 h-4 accent-[#D5E0D7] shrink-0"
                          />
                          <div className="w-10 h-9 rounded-lg overflow-hidden border border-white/8 shrink-0">
                            <ImageWithFallback
                              src={product.images[0]?.secureUrl}
                              alt={product.name}
                              themeColor={product.themeColor}
                              variant="dark"
                              defaultWidth={160}
                              className="w-full h-full flex items-center justify-center p-0.5"
                              imgClassName="w-full h-full object-contain"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-[#F3F4F1] truncate">
                              {product.name}
                            </p>
                            <p className="text-[11px] text-[#A1A8A3] tabular-nums">
                              {formatARS(product.price)}
                              {!product.active ? ' · Oculto' : ''}
                            </p>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-[#C3CBC5] cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="w-4 h-4 accent-[#D5E0D7]"
            />
            <span>Promo activa</span>
          </label>
        </form>
      </BottomSheet>
    </div>
  );
}
