import { Check } from 'lucide-react';
import { BottomSheet } from '../BottomSheet';
import { normalizeBrandKey } from '../../lib/brands';
import { buildCategoryTree } from '../../lib/categories';
import {
  DEFAULT_CUSTOM_COLOR_HEX,
  isLightSwatchHex,
  isTransparentColorName,
  resolveProductColorHex,
} from '../../lib/colorVariants';
import { formatARS, getRelativeLuminance } from '../../lib/format';
import {
  PRODUCT_COLOR_OPTIONS,
  type Category,
} from '../../types/store';

export type CatalogSortOrder =
  | 'default'
  | 'price_asc'
  | 'price_desc'
  | 'discount_desc'
  | 'name_asc';

export const CATALOG_SORT_OPTIONS: { value: CatalogSortOrder; label: string }[] = [
  { value: 'default', label: 'Predeterminado' },
  { value: 'price_asc', label: 'Menor precio' },
  { value: 'price_desc', label: 'Mayor precio' },
  { value: 'discount_desc', label: 'Mayor descuento' },
  { value: 'name_asc', label: 'A – Z' },
];

export const CATALOG_SORT_LABELS: Record<CatalogSortOrder, string> = {
  default: 'Predeterminado',
  price_asc: 'Menor precio',
  price_desc: 'Mayor precio',
  discount_desc: 'Mayor descuento',
  name_asc: 'A – Z',
};

interface CatalogFilterSheetProps {
  open: boolean;
  onClose: () => void;
  categories: Category[];
  selectedCategoryId: string;
  onSelectCategory: (categoryId: string) => void;
  selectedColors: string[];
  onToggleColor: (color: string) => void;
  customColorOptions?: Array<{ name: string; hex?: string }>;
  availableBrands: string[];
  selectedBrands: string[];
  onToggleBrand: (brand: string) => void;
  hasAnyBrands?: boolean;
  minPriceText: string;
  maxPriceText: string;
  onMinPriceChange: (value: string) => void;
  onMaxPriceChange: (value: string) => void;
  priceBounds: { min: number; max: number };
  sortOrder: CatalogSortOrder;
  onSortOrderChange: (sort: CatalogSortOrder) => void;
  activeFilterCount: number;
  resultCount: number;
  onClearAll: () => void;
}

export function CatalogFilterSheet({
  open,
  onClose,
  categories,
  selectedCategoryId,
  onSelectCategory,
  selectedColors,
  onToggleColor,
  customColorOptions = [],
  availableBrands,
  selectedBrands,
  onToggleBrand,
  hasAnyBrands = false,
  minPriceText,
  maxPriceText,
  onMinPriceChange,
  onMaxPriceChange,
  priceBounds,
  sortOrder,
  onSortOrderChange,
  activeFilterCount,
  resultCount,
  onClearAll,
}: CatalogFilterSheetProps) {
  const categoryTree = buildCategoryTree(categories, { includeOrphansAsRoot: true });
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Filtros"
      ariaLabel="Filtros del catálogo"
      variant="light"
      zIndexClass="z-50"
      maxHeightClass="max-h-[86dvh]"
      sheetClassName="pb-safe"
      bodyClassName="px-5 py-5 space-y-6"
      headerExtra={
        activeFilterCount > 0 ? (
          <span className="px-2 py-0.5 rounded-full bg-[#161C17] text-[#FBFBF7] text-[11px] font-bold tabular-nums">
            {activeFilterCount}
          </span>
        ) : undefined
      }
      footer={
        <div className="px-5 py-3.5 border-t border-[#161C17]/10 bg-[#F4F5EC] flex items-center gap-3">
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="px-4 h-11 rounded-full bg-[#FBFBF7] border border-[#161C17]/15 text-xs font-bold text-[#161C17] hover:border-[#161C17]/35 transition-colors shrink-0"
            >
              Limpiar todo
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="flex-1 h-11 rounded-full bg-[#161C17] text-[#FBFBF7] text-xs font-bold tracking-wide hover:opacity-92 active:scale-[0.99] transition-all tabular-nums"
          >
            Ver {resultCount} {resultCount === 1 ? 'producto' : 'productos'}
          </button>
        </div>
      }
    >
              {/* Orden */}
              <div className="space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wider text-[#566057]">
                  Orden
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {CATALOG_SORT_OPTIONS.map((opt) => {
                    const active = sortOrder === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => onSortOrderChange(opt.value)}
                        aria-pressed={active}
                        className={`h-11 px-3 rounded-2xl text-xs font-semibold border flex items-center justify-center text-center whitespace-nowrap transition-colors ${
                          opt.value === 'default' ? 'col-span-2' : ''
                        } ${
                          active
                            ? 'bg-[#161C17] text-[#FBFBF7] border-[#161C17]'
                            : 'bg-[#FBFBF7] text-[#161C17] border-[#161C17]/12 hover:border-[#161C17]/30'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Categoría y subcategorías */}
              {categoryTree.length > 0 && (
                <div className="space-y-2.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#566057]">
                    Categoría
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectCategory('all')}
                      aria-pressed={selectedCategoryId === 'all'}
                      className={`px-3.5 h-9 rounded-full text-xs font-semibold border transition-colors ${
                        selectedCategoryId === 'all'
                          ? 'bg-[#161C17] text-[#FBFBF7] border-[#161C17]'
                          : 'bg-[#FBFBF7] text-[#161C17] border-[#161C17]/12 hover:border-[#161C17]/30'
                      }`}
                    >
                      Todas
                    </button>
                    {categoryTree
                      .filter((node) => node.subcategories.length === 0)
                      .map(({ parent }) => {
                        const active = selectedCategoryId === parent.id;
                        return (
                          <button
                            key={parent.id}
                            type="button"
                            onClick={() => onSelectCategory(active ? 'all' : parent.id)}
                            aria-pressed={active}
                            className={`px-3.5 h-9 rounded-full text-xs font-semibold border transition-colors ${
                              active
                                ? 'bg-[#161C17] text-[#FBFBF7] border-[#161C17]'
                                : 'bg-[#FBFBF7] text-[#161C17] border-[#161C17]/12 hover:border-[#161C17]/30'
                            }`}
                          >
                            {parent.name}
                          </button>
                        );
                      })}
                  </div>

                  {categoryTree.some((node) => node.subcategories.length > 0) && (
                    <div className="space-y-2 pt-0.5">
                      {categoryTree
                        .filter((node) => node.subcategories.length > 0)
                        .map(({ parent, subcategories }) => {
                          const parentActive = selectedCategoryId === parent.id;
                          const hasSubActive = subcategories.some(
                            (sub) => sub.id === selectedCategoryId
                          );
                          return (
                            <div
                              key={parent.id}
                              className={`rounded-2xl border p-2.5 space-y-2 transition-colors ${
                                parentActive || hasSubActive
                                  ? 'border-[#161C17]/25 bg-[#FBFBF7]'
                                  : 'border-[#161C17]/10 bg-[#FBFBF7]/75'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  onSelectCategory(parentActive ? 'all' : parent.id)
                                }
                                aria-pressed={parentActive}
                                className={`px-3.5 h-9 rounded-full text-xs font-semibold border transition-colors ${
                                  parentActive
                                    ? 'bg-[#161C17] text-[#FBFBF7] border-[#161C17]'
                                    : hasSubActive
                                      ? 'bg-[#161C17]/10 text-[#161C17] border-[#161C17]/25'
                                      : 'bg-[#F4F5EC] text-[#161C17] border-[#161C17]/12 hover:border-[#161C17]/30'
                                }`}
                              >
                                {parent.name}
                              </button>

                              <div className="ml-2 pl-2.5 border-l-2 border-[#161C17]/15 flex flex-wrap gap-1.5">
                                {subcategories.map((sub) => {
                                  const subActive = selectedCategoryId === sub.id;
                                  return (
                                    <button
                                      key={sub.id}
                                      type="button"
                                      onClick={() =>
                                        onSelectCategory(subActive ? parent.id : sub.id)
                                      }
                                      aria-pressed={subActive}
                                      className={`px-3 h-8 rounded-full text-xs font-semibold border transition-colors ${
                                        subActive
                                          ? 'bg-[#161C17] text-[#FBFBF7] border-[#161C17]'
                                          : 'bg-[#FBFBF7] text-[#566057] border-[#161C17]/12 hover:text-[#161C17] hover:border-[#161C17]/30'
                                      }`}
                                    >
                                      {sub.name}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              )}

              {/* Marca (según la categoría elegida) */}
              {(availableBrands.length > 0 || hasAnyBrands) && (
                <div className="space-y-2.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#566057]">
                    Marca
                  </p>
                  {availableBrands.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {availableBrands.map((brandOption) => {
                        const brandKey = normalizeBrandKey(brandOption);
                        const active = selectedBrands.some(
                          (selected) => normalizeBrandKey(selected) === brandKey
                        );
                        return (
                          <button
                            key={brandOption}
                            type="button"
                            onClick={() => onToggleBrand(brandOption)}
                            aria-pressed={active}
                            className={`px-3.5 min-h-9 py-1.5 rounded-full text-xs font-semibold border transition-colors text-left break-words ${
                              active
                                ? 'bg-[#161C17] text-[#FBFBF7] border-[#161C17]'
                                : 'bg-[#FBFBF7] text-[#161C17] border-[#161C17]/12 hover:border-[#161C17]/30'
                            }`}
                          >
                            {brandOption}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-[#566057]">
                      No hay marcas disponibles en esta categoría.
                    </p>
                  )}
                </div>
              )}

              {/* Color */}
              <div className="space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wider text-[#566057]">
                  Color
                </p>
                {(() => {
                  const presetItems: Array<{ name: string; hex: string }> =
                    PRODUCT_COLOR_OPTIONS.map((color) => ({
                      name: color,
                      hex: resolveProductColorHex(color) ?? DEFAULT_CUSTOM_COLOR_HEX,
                    }));
                  const seenKeys = new Set(presetItems.map((item) => item.name.toLowerCase()));
                  const combinedColors: Array<{ name: string; hex: string }> = [...presetItems];
                  for (const custom of customColorOptions) {
                    const key = custom.name.trim().toLowerCase();
                    if (!key || seenKeys.has(key)) continue;
                    seenKeys.add(key);
                    combinedColors.push({
                      name: custom.name,
                      hex: resolveProductColorHex(custom.name, custom.hex) ?? DEFAULT_CUSTOM_COLOR_HEX,
                    });
                  }
                  const selectedColorKeys = new Set(
                    selectedColors.map((c) => c.trim().toLowerCase())
                  );

                  return (
                    <div className="grid grid-cols-4 sm:grid-cols-5 gap-y-4 gap-x-2 pt-1">
                      {combinedColors.map(({ name: color, hex }) => {
                        const active = selectedColorKeys.has(color.trim().toLowerCase());
                        const isLightColor = isLightSwatchHex(hex);
                        const needsBorder = getRelativeLuminance(hex) > 0.72;
                        const isTransparent = isTransparentColorName(color);
                        return (
                          <button
                            key={color}
                            type="button"
                            onClick={() => onToggleColor(color)}
                            aria-pressed={active}
                            className="flex flex-col items-center gap-1.5 min-w-0 group"
                          >
                            <span
                              className={`w-10 h-10 rounded-full flex items-center justify-center transition-all ${
                                isTransparent
                                  ? 'border border-dashed border-[#161C17]/40'
                                  : needsBorder
                                    ? 'border border-[#161C17]/25'
                                    : ''
                              } ${
                                active
                                  ? 'ring-2 ring-[#161C17] ring-offset-2 ring-offset-[#F4F5EC]'
                                  : 'group-hover:scale-105'
                              }`}
                              style={{ backgroundColor: hex }}
                              aria-hidden="true"
                            >
                              {active && (
                                <Check
                                  className={`w-4 h-4 stroke-[2.5] ${
                                    isLightColor ? 'text-[#161C17]' : 'text-white'
                                  }`}
                                />
                              )}
                            </span>
                            <span
                              className={`text-[11px] leading-tight text-center break-words w-full ${
                                active
                                  ? 'font-bold text-[#161C17]'
                                  : 'font-medium text-[#566057]'
                              }`}
                            >
                              {color}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>

              {/* Rango de precio final */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#566057]">
                    Precio final (ARS)
                  </p>
                  {priceBounds.max > 0 && (
                    <span className="text-[11px] font-medium text-[#566057] tabular-nums">
                      {formatARS(priceBounds.min)} – {formatARS(priceBounds.max)}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-[#566057]">
                      Mínimo
                    </span>
                    <div className="relative flex items-center rounded-2xl bg-[#FBFBF7] border border-[#161C17]/15 focus-within:border-[#161C17]/50 transition-colors">
                      <span className="pl-3 text-sm font-semibold text-[#566057] select-none">
                        $
                      </span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step={1}
                        value={minPriceText}
                        onChange={(e) => onMinPriceChange(e.target.value)}
                        placeholder={
                          priceBounds.max > 0 ? String(priceBounds.min) : '0'
                        }
                        aria-label="Precio final mínimo"
                        className="w-full h-11 pl-1.5 pr-3 bg-transparent text-base sm:text-sm font-semibold text-[#161C17] placeholder:text-[#566057]/55 outline-none tabular-nums"
                      />
                    </div>
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-[#566057]">
                      Máximo
                    </span>
                    <div className="relative flex items-center rounded-2xl bg-[#FBFBF7] border border-[#161C17]/15 focus-within:border-[#161C17]/50 transition-colors">
                      <span className="pl-3 text-sm font-semibold text-[#566057] select-none">
                        $
                      </span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        step={1}
                        value={maxPriceText}
                        onChange={(e) => onMaxPriceChange(e.target.value)}
                        placeholder={
                          priceBounds.max > 0 ? String(priceBounds.max) : ''
                        }
                        aria-label="Precio final máximo"
                        className="w-full h-11 pl-1.5 pr-3 bg-transparent text-base sm:text-sm font-semibold text-[#161C17] placeholder:text-[#566057]/55 outline-none tabular-nums"
                      />
                    </div>
                  </label>
                </div>
              </div>
    </BottomSheet>
  );
}
