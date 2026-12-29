import { useMemo, useState } from 'react';
import { AlertTriangle, Check, Loader2, Lock, Save, Search } from 'lucide-react';
import { parseIntegerInput, sanitizeIntegerInput } from '../../lib/numericInput';
import { upsertInventoryAdmin } from '../../services/storeService';
import type { InventoryItem, Product } from '../../types/store';

interface InventoryTabProps {
  products: Product[];
  inventory: InventoryItem[];
  onRefresh: () => Promise<void>;
  onNotify: (text: string, tone?: 'ok' | 'error') => void;
}

interface DraftRow {
  sku: string;
  stock: string;
  lowStockThreshold: string;
  notes: string;
}

export function InventoryTab({
  products,
  inventory,
  onRefresh,
  onNotify,
}: InventoryTabProps) {
  const [search, setSearch] = useState('');
  const [drafts, setDrafts] = useState<Record<string, DraftRow>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);

  const inventoryMap = useMemo(() => {
    const map = new Map<string, InventoryItem>();
    for (const item of inventory) {
      map.set(item.productId, item);
    }
    return map;
  }, [inventory]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => {
        if (!q) return true;
        const inv = inventoryMap.get(p.id);
        return (
          p.name.toLowerCase().includes(q) ||
          (inv?.sku ?? '').toLowerCase().includes(q)
        );
      })
      .map((p) => {
        const existing = inventoryMap.get(p.id);
        const fallbackStock = p.sizes.reduce((sum, s) => sum + (s.stock || 0), 0);
        return {
          product: p,
          existing,
          base: {
            sku: existing?.sku ?? '',
            stock: existing?.stock ?? fallbackStock,
            reserved: existing?.reserved ?? 0,
            lowStockThreshold: existing?.lowStockThreshold ?? 3,
            notes: existing?.notes ?? '',
            colorVariants: existing?.colorVariants ?? p.colorVariants?.map((cv) => ({
              color: cv.color,
              stock: cv.stock,
              reserved: 0,
            })),
          },
        };
      });
  }, [inventoryMap, products, search]);

  const getDraft = (
    productId: string,
    base: {
      sku: string;
      stock: number;
      lowStockThreshold: number;
      notes: string;
      colorVariants?: Array<{ color: string; stock: number; reserved?: number }>;
    }
  ): DraftRow => {
    return (
      drafts[productId] ?? {
        sku: base.sku,
        stock: String(base.stock),
        lowStockThreshold: String(base.lowStockThreshold),
        notes: base.notes,
      }
    );
  };

  const updateField = (
    productId: string,
    base: {
      sku: string;
      stock: number;
      lowStockThreshold: number;
      notes: string;
      colorVariants?: Array<{ color: string; stock: number; reserved?: number }>;
    },
    field: keyof DraftRow,
    value: string
  ) => {
    const current = getDraft(productId, base);
    setDrafts((prev) => ({
      ...prev,
      [productId]: {
        ...current,
        [field]: value,
      },
    }));
  };

  const handleSave = async (
    product: Product,
    base: {
      sku: string;
      stock: number;
      reserved: number;
      lowStockThreshold: number;
      notes: string;
      colorVariants?: Array<{ color: string; stock: number; reserved?: number }>;
    }
  ) => {
    const draft = getDraft(product.id, base);
    const stock = parseIntegerInput(draft.stock);
    const lowStockThreshold = parseIntegerInput(draft.lowStockThreshold);

    if (stock < base.reserved) {
      onNotify(
        `El stock total (${stock}) no puede ser menor que las unidades reservadas (${base.reserved}).`,
        'error'
      );
      return;
    }

    setSavingId(product.id);
    try {
      await upsertInventoryAdmin({
        productId: product.id,
        productName: product.name,
        sku: draft.sku,
        stock,
        lowStockThreshold,
        notes: draft.notes,
        colorVariants: base.colorVariants,
      });
      await onRefresh();
      setSavedId(product.id);
      window.setTimeout(() => setSavedId((curr) => (curr === product.id ? null : curr)), 1800);
      onNotify(`Inventario actualizado: ${product.name}`);
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'No se pudo guardar el inventario.';
      onNotify(msg, 'error');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative w-full sm:max-w-sm">
          <Search className="w-4 h-4 text-[#A1A8A3] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por producto o SKU..."
            className="w-full h-11 pl-10 pr-4 rounded-full bg-[#131614] border border-white/10 text-sm text-[#F3F4F1] placeholder:text-[#A1A8A3]/70"
          />
        </div>
        <p className="text-xs text-[#A1A8A3]">
          El stock reservado se actualiza automáticamente con los pedidos.
        </p>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-white/8 bg-[#131614] py-16 text-center text-sm text-[#A1A8A3]">
          No hay productos para gestionar inventario.
        </div>
      ) : (
        <div className="rounded-2xl border border-white/10 bg-[#131614] divide-y divide-white/8 overflow-hidden">
          {rows.map(({ product, base }) => {
            const draft = getDraft(product.id, base);
            const stockNum = parseIntegerInput(draft.stock);
            const reservedNum = Math.max(0, Math.round(base.reserved || 0));
            const thresholdNum = parseIntegerInput(draft.lowStockThreshold);
            const invalidStock = stockNum < reservedNum;
            const available = Math.max(0, stockNum - reservedNum);
            const isLow = available <= thresholdNum;
            const isSaving = savingId === product.id;

            return (
              <div key={product.id} className="p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-display text-sm sm:text-base font-semibold text-[#F3F4F1] truncate">
                      {product.name}
                    </p>
                    <p className="text-xs text-[#A1A8A3] tabular-nums">
                      Disponible en tienda:{' '}
                      <strong className={invalidStock ? 'text-red-300' : 'text-[#F3F4F1]'}>
                        {available}
                      </strong>
                      {isLow && !invalidStock && (
                        <span className="ml-2 inline-flex items-center gap-1 text-amber-300">
                          <AlertTriangle className="w-3 h-3" /> Stock bajo
                        </span>
                      )}
                      {invalidStock && (
                        <span className="ml-2 inline-flex items-center gap-1 text-red-300">
                          <AlertTriangle className="w-3 h-3" /> Menor que reservado ({reservedNum})
                        </span>
                      )}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={isSaving || invalidStock}
                    onClick={() => void handleSave(product, base)}
                    className="h-9 px-4 rounded-full bg-[#F3F4F1] text-[#0B0D0C] text-xs font-semibold hover:opacity-90 disabled:opacity-45 inline-flex items-center gap-1.5"
                  >
                    {isSaving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : savedId === product.id ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>{savedId === product.id ? 'Guardado' : 'Guardar'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <label className="space-y-1 text-[11px] text-[#A1A8A3]">
                    <span>SKU</span>
                    <input
                      type="text"
                      value={draft.sku}
                      onChange={(e) => updateField(product.id, base, 'sku', e.target.value)}
                      placeholder="JLH-001"
                      className="w-full h-9 px-3 rounded-xl bg-[#0B0D0C] border border-white/10 text-xs text-[#F3F4F1]"
                    />
                  </label>
                  <label className="space-y-1 text-[11px] text-[#A1A8A3]">
                    <span>Stock total</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={draft.stock}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) =>
                        updateField(product.id, base, 'stock', sanitizeIntegerInput(e.target.value))
                      }
                      className={`w-full h-9 px-3 rounded-xl bg-[#0B0D0C] border text-xs text-[#F3F4F1] tabular-nums ${
                        invalidStock ? 'border-red-400/70' : 'border-white/10'
                      }`}
                    />
                  </label>
                  <label className="space-y-1 text-[11px] text-[#A1A8A3]">
                    <span className="inline-flex items-center gap-1">
                      <Lock className="w-3 h-3" /> Reservado (automático)
                    </span>
                    <input
                      type="number"
                      value={reservedNum}
                      readOnly
                      disabled
                      aria-readonly="true"
                      className="w-full h-9 px-3 rounded-xl bg-[#0B0D0C]/60 border border-white/8 text-xs text-[#A1A8A3] tabular-nums cursor-not-allowed"
                    />
                  </label>
                  <label className="space-y-1 text-[11px] text-[#A1A8A3]">
                    <span>Alerta mínimo</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={draft.lowStockThreshold}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) =>
                        updateField(
                          product.id,
                          base,
                          'lowStockThreshold',
                          sanitizeIntegerInput(e.target.value)
                        )
                      }
                      className="w-full h-9 px-3 rounded-xl bg-[#0B0D0C] border border-white/10 text-xs text-[#F3F4F1] tabular-nums"
                    />
                  </label>
                </div>

                {product.colorVariants && product.colorVariants.length > 0 && (
                  <div className="pt-2.5 border-t border-white/8 flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-[#A1A8A3]">
                      Variantes de color:
                    </span>
                    {product.colorVariants.map((cv) => {
                      const invCv = base.colorVariants?.find((ecv) => ecv.color === cv.color);
                      const cvStock = invCv ? invCv.stock : cv.stock;
                      const cvReserved = invCv ? invCv.reserved : 0;
                      const cvAvailable = Math.max(0, cvStock - cvReserved);
                      return (
                        <span
                          key={cv.color}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0B0D0C] border border-white/10 text-xs text-[#F3F4F1]"
                        >
                          <span className="font-medium text-[#C3CBC5]">{cv.color}:</span>
                          <span
                            className={`tabular-nums font-semibold ${
                              cvAvailable <= 0 ? 'text-amber-300' : 'text-[#F3F4F1]'
                            }`}
                          >
                            {cvAvailable} disp.
                          </span>
                          {cvReserved > 0 && (
                            <span className="text-[10px] text-[#A1A8A3]">({cvReserved} res.)</span>
                          )}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
