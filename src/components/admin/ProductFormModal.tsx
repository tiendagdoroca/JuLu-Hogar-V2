import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Loader2,
  Palette,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { BottomSheet, OptionPickerSheet, type OptionPickerItem } from '../BottomSheet';
import {
  ColorPickerSheet,
  ColorPickerTrigger,
} from './ColorPickerSheet';
import { ColorVariantRecolorSheet } from './ColorVariantRecolorSheet';
import {
  CLOUDINARY_ASSET_FOLDER,
  buildCloudinaryUrl,
  deleteCloudinaryImage,
  getCloudinaryAdminStatus,
  uploadProductImage,
  validateImageFile,
  type CloudinaryAdminStatus,
} from '../../lib/cloudinary';
import { useAuth } from '../../context/AuthContext';
import {
  getRootCategories,
  getSubcategories,
  splitCategorySelection,
} from '../../lib/categories';
import {
  cleanBrandValue,
  cleanModelValue,
  extractUniqueBrands,
  normalizeBrandKey,
  resolveCanonicalBrand,
} from '../../lib/brands';
import {
  CUSTOM_COLOR_MAX_LENGTH,
  DEFAULT_CUSTOM_COLOR_HEX,
  canonicalizeColorName,
  isPresetColorName,
  resolveProductColorHex,
  sanitizeColorName,
} from '../../lib/colorVariants';
import {
  FIELD_LIMITS,
  extractDominantColor,
  extractDominantColorFromFile,
  formatARS,
  getContrastTextColor,
  getEffectiveDiscountDetails,
  getFinalPrice,
  getRichTone,
  getSoftAccent,
  hexToRgba,
  isValidHexColor,
  isValidSlug,
  normalizeHex,
  slugify,
} from '../../lib/format';
import {
  parseIntegerInput,
  sanitizeIntegerInput,
} from '../../lib/numericInput';
import {
  createCategoryAdmin,
  createProductAdmin,
  removeProductFromPromoAdmin,
  updateProductAdmin,
  upsertInventoryAdmin,
} from '../../services/storeService';
import {
  PRODUCT_COLOR_HEX,
  PRODUCT_COLOR_OPTIONS,
  PRODUCT_SPEC_SUGGESTIONS,
  type Category,
  type ColorMode,
  type ColorVariant,
  type InventoryItem,
  type Product,
  type ProductImage,
  type ProductSpec,
  type Promo,
} from '../../types/store';

interface ProductFormModalProps {
  open: boolean;
  editingProduct: Product | null;
  categories: Category[];
  products?: Product[];
  inventory?: InventoryItem[];
  promos?: Promo[];
  defaultThemeColor: string;
  onClose: () => void;
  onSaved: (message: string) => void;
  onCategoryCreated: (category: Category) => void;
  onPromoUpdated?: (promoId: string, nextProductIds: string[]) => void;
}

const COLOR_SWATCHES = [
  '#253528',
  '#1F2937',
  '#3B2F2F',
  '#2C3E50',
  '#4A3728',
  '#365314',
  '#5B2121',
  '#1E293B',
];

interface UploadState {
  active: boolean;
  current: number;
  total: number;
  percent: number;
  label: string;
}

interface ColorVariantDraft extends ColorVariant {
  stockText: string;
}

function normalizeColorVariants(
  variants: ColorVariantDraft[],
  originalColor: string,
  baseImages: ProductImage[]
): ColorVariantDraft[] {
  const cleanOriginal = originalColor.trim();
  const seen = new Set<string>();
  const result: ColorVariantDraft[] = [];

  if (cleanOriginal) {
    const existing = variants.find(
      (v) => v.color.trim().toLowerCase() === cleanOriginal.toLowerCase()
    );
    const resolvedOriginalHex = resolveProductColorHex(cleanOriginal, existing?.hex);
    seen.add(cleanOriginal.toLowerCase());
    result.push({
      color: cleanOriginal,
      ...(resolvedOriginalHex ? { hex: resolvedOriginalHex } : {}),
      stock: existing ? parseIntegerInput(existing.stockText, existing.stock) : 0,
      stockText: existing ? existing.stockText : '0',
      images: baseImages.map((img) => ({ ...img })),
    });
  }

  for (const cv of variants) {
    const color = cv.color.trim();
    if (!color) continue;
    const key = color.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const resolvedHex = resolveProductColorHex(color, cv.hex);
    result.push({
      color,
      ...(resolvedHex ? { hex: resolvedHex } : {}),
      stock: parseIntegerInput(cv.stockText, cv.stock),
      stockText: cv.stockText,
      images: cv.images.map((img) => ({ ...img })),
    });
  }

  return result;
}

const COLOR_PICKER_OPTIONS: OptionPickerItem[] = PRODUCT_COLOR_OPTIONS.map((colorName) => ({
  value: colorName,
  label: colorName,
  swatchHex: PRODUCT_COLOR_HEX[colorName],
}));

const ORIGINAL_COLOR_PICKER_OPTIONS: OptionPickerItem[] = [
  { value: '', label: 'Sin definir (producto de un solo color)' },
  ...COLOR_PICKER_OPTIONS,
];

interface ProductImageCardProps {
  img: ProductImage;
  index: number;
  total: number;
  isReplacing: boolean;
  isDeleting: boolean;
  signedDeleteReady: boolean;
  onMove: (index: number, direction: -1 | 1) => void;
  onSetMain: (index: number) => void;
  onRequestReplace: (index: number) => void;
  onRemove: (index: number) => void;
}

const ProductImageCard = memo(function ProductImageCard({
  img,
  index,
  total,
  isReplacing,
  isDeleting,
  signedDeleteReady,
  onMove,
  onSetMain,
  onRequestReplace,
  onRemove,
}: ProductImageCardProps) {
  const isMain = index === 0;
  return (
    <div
      className={`rounded-2xl border bg-[#0B0D0C] overflow-hidden flex flex-col min-w-0 ${
        isMain ? 'border-[#D5E0D7]/60' : 'border-white/10'
      }`}
    >
      <div className="relative aspect-[4/3] w-full flex items-center justify-center p-2 bg-[#171A18]">
        <img
          src={buildCloudinaryUrl(img.secureUrl, 160)}
          alt={`Imagen ${index + 1}`}
          loading="lazy"
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          className="w-full h-full object-contain"
        />
        {isMain && (
          <span className="absolute top-2 left-2 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#F3F4F1] text-[#0B0D0C]">
            Principal
          </span>
        )}
      </div>

      <div className="p-1.5 flex items-center justify-between gap-1 border-t border-white/8">
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            disabled={index === 0}
            onClick={() => onMove(index, -1)}
            aria-label="Mover antes"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#A1A8A3] hover:text-[#F3F4F1] hover:bg-white/8 disabled:opacity-25"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={index === total - 1}
            onClick={() => onMove(index, 1)}
            aria-label="Mover después"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#A1A8A3] hover:text-[#F3F4F1] hover:bg-white/8 disabled:opacity-25"
          >
            <ArrowDown className="w-3.5 h-3.5" />
          </button>
          {!isMain && (
            <button
              type="button"
              onClick={() => onSetMain(index)}
              className="px-2 h-8 rounded-lg text-[10px] font-semibold text-[#C3CBC5] hover:text-[#F3F4F1] hover:bg-white/8"
            >
              Portada
            </button>
          )}
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            disabled={isReplacing || isDeleting}
            onClick={() => onRequestReplace(index)}
            aria-label="Reemplazar imagen"
            title="Reemplazar imagen"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#C3CBC5] hover:text-[#F3F4F1] hover:bg-white/8 disabled:opacity-35"
          >
            {isReplacing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            disabled={isDeleting || isReplacing}
            onClick={() => onRemove(index)}
            aria-label="Quitar imagen"
            title={
              img.publicId && signedDeleteReady
                ? 'Eliminar del producto y de Cloudinary'
                : 'Quitar del producto'
            }
            className="w-8 h-8 rounded-lg flex items-center justify-center text-red-300 hover:bg-red-500/15 disabled:opacity-35"
          >
            {isDeleting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Trash2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
});

interface ColorVariantCardProps {
  variant: ColorVariantDraft;
  index: number;
  isOriginalVariant: boolean;
  baseImageCount: number;
  onOpenColorPicker: (index: number) => void;
  onStockChange: (index: number, rawValue: string) => void;
  onRemoveVariant: (index: number, isOriginal: boolean) => void;
  onRemoveImage: (index: number, imgIdx: number) => void;
  onUseBaseImages: (index: number) => void;
}

const ColorVariantCard = memo(function ColorVariantCard({
  variant,
  index,
  isOriginalVariant,
  baseImageCount,
  onOpenColorPicker,
  onStockChange,
  onRemoveVariant,
  onRemoveImage,
  onUseBaseImages,
}: ColorVariantCardProps) {
  const swatchHex = resolveProductColorHex(variant.color, variant.hex);
  return (
    <div className="p-3.5 rounded-2xl bg-[#0B0D0C] border border-white/10 space-y-3 min-w-0">
      <div className="flex items-start gap-2 min-w-0">
        <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => onOpenColorPicker(index)}
              aria-haspopup="dialog"
              aria-label={`Cambiar color de variante ${variant.color}`}
              className="w-full min-w-0 h-10 px-3 rounded-xl bg-[#131614] border border-white/12 hover:border-white/28 text-xs font-semibold text-[#F3F4F1] flex items-center justify-between gap-2 text-left transition-colors"
            >
              <span className="flex items-center gap-2 min-w-0 flex-1">
                {swatchHex && (
                  <span
                    className="w-4 h-4 rounded-full border border-white/30 shrink-0"
                    style={{ backgroundColor: swatchHex }}
                    aria-hidden="true"
                  />
                )}
                <span className="truncate flex-1 min-w-0">{variant.color}</span>
              </span>
              <ChevronDown className="w-4 h-4 text-[#A1A8A3] shrink-0" />
            </button>
            {isOriginalVariant && (
              <span className="shrink-0 px-2 py-0.5 rounded-md bg-[#D5E0D7]/15 border border-[#D5E0D7]/30 text-[10px] font-semibold text-[#D5E0D7]">
                Original
              </span>
            )}
          </div>

          <label className="flex items-center gap-2 shrink-0">
            <span className="text-xs text-[#A1A8A3]">Stock:</span>
            <input
              type="text"
              inputMode="numeric"
              value={variant.stockText}
              placeholder="0"
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => onStockChange(index, e.target.value)}
              className="w-20 h-10 px-2.5 rounded-xl bg-[#131614] border border-white/12 text-xs text-[#F3F4F1] tabular-nums"
            />
          </label>
        </div>

        <button
          type="button"
          onClick={() => onRemoveVariant(index, isOriginalVariant)}
          aria-label={`Eliminar variante ${variant.color}`}
          className="w-9 h-10 rounded-lg flex items-center justify-center text-[#A1A8A3] hover:text-red-300 hover:bg-red-500/10 shrink-0 transition-colors"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {variant.images.map((img, imgIdx) => (
          <div
            key={`v-img-${imgIdx}`}
            className="relative w-14 h-14 rounded-lg overflow-hidden border border-white/15 bg-[#1c211e] shrink-0"
          >
            <img
              src={buildCloudinaryUrl(img.secureUrl, 160)}
              alt={`${variant.color} ${imgIdx + 1}`}
              loading="lazy"
              decoding="async"
              draggable={false}
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain p-0.5"
            />
            {!isOriginalVariant && (
              <button
                type="button"
                aria-label={`Quitar foto ${imgIdx + 1} de ${variant.color}`}
                onClick={() => onRemoveImage(index, imgIdx)}
                className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/75 text-white flex items-center justify-center text-[10px] hover:bg-red-600"
              >
                ×
              </button>
            )}
          </div>
        ))}
        {isOriginalVariant && (
          <span className="text-[11px] text-[#A1A8A3]">
            Sincronizadas con las {baseImageCount} fotos base.
          </span>
        )}
        {!isOriginalVariant && baseImageCount > 0 && variant.images.length === 0 && (
          <button
            type="button"
            onClick={() => onUseBaseImages(index)}
            className="h-9 px-3 rounded-xl bg-white/8 hover:bg-white/14 text-[11px] font-semibold text-[#F3F4F1]"
          >
            Usar fotos base
          </button>
        )}
      </div>
    </div>
  );
});

export function ProductFormModal({
  open,
  editingProduct,
  categories,
  products = [],
  inventory = [],
  promos = [],
  defaultThemeColor,
  onClose,
  onSaved,
  onCategoryCreated,
  onPromoUpdated,
}: ProductFormModalProps) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [description, setDescription] = useState('');
  const [priceText, setPriceText] = useState('');
  const [discountEnabled, setDiscountEnabled] = useState(false);
  const [discountPercentText, setDiscountPercentText] = useState('10');
  const [parentCategoryId, setParentCategoryId] = useState('');
  const [subcategoryId, setSubcategoryId] = useState('');
  const categoryId = subcategoryId || parentCategoryId;
  const [badge, setBadge] = useState('');
  const [active, setActive] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [colorMode, setColorMode] = useState<ColorMode>('auto');
  const [themeColor, setThemeColor] = useState(defaultThemeColor);
  const [stockText, setStockText] = useState('0');
  const [colors, setColors] = useState<string[]>([]);
  const [originalColor, setOriginalColor] = useState('');
  const [colorVariants, setColorVariants] = useState<ColorVariantDraft[]>([]);
  const [recolorOpen, setRecolorOpen] = useState(false);
  const [specs, setSpecs] = useState<ProductSpec[]>([]);
  const [images, setImages] = useState<ProductImage[]>([]);

  const [uploadState, setUploadState] = useState<UploadState>({
    active: false,
    current: 0,
    total: 0,
    percent: 0,
    label: '',
  });
  const { user } = useAuth();
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [imageNotice, setImageNotice] = useState<{ text: string; tone: 'ok' | 'warn' | 'error' } | null>(null);
  const [cloudinaryStatus, setCloudinaryStatus] = useState<CloudinaryAdminStatus | null>(null);
  const [replacingIdx, setReplacingIdx] = useState<number | null>(null);
  const [deletingIdx, setDeletingIdx] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const inventoryRef = useRef<InventoryItem[]>(inventory);
  inventoryRef.current = inventory;

  const [quickCatName, setQuickCatName] = useState('');
  const [showQuickCat, setShowQuickCat] = useState(false);
  const [creatingCat, setCreatingCat] = useState(false);

  const [extractingColor, setExtractingColor] = useState(false);
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const [colorNotice, setColorNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmRemovePromoId, setConfirmRemovePromoId] = useState<string | null>(null);
  const [removingPromoId, setRemovingPromoId] = useState<string | null>(null);
  const [promoNotice, setPromoNotice] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  const [categoryPickerOpen, setCategoryPickerOpen] = useState(false);
  const [subcategoryPickerOpen, setSubcategoryPickerOpen] = useState(false);
  const [brandPickerOpen, setBrandPickerOpen] = useState(false);
  const [addingNewBrand, setAddingNewBrand] = useState(false);
  const [newBrandDraft, setNewBrandDraft] = useState('');
  const [variantColorPickerTarget, setVariantColorPickerTarget] = useState<'original' | number | null>(null);
  const [customColorHexes, setCustomColorHexes] = useState<Record<string, string>>({});
  const [addingCustomColorInList, setAddingCustomColorInList] = useState(false);
  const [customColorListName, setCustomColorListName] = useState('');
  const [customColorListHex, setCustomColorListHex] = useState(DEFAULT_CUSTOM_COLOR_HEX);
  const [variantCustomColorOpen, setVariantCustomColorOpen] = useState(false);
  const [variantCustomColorName, setVariantCustomColorName] = useState('');
  const [variantCustomColorHex, setVariantCustomColorHex] = useState(DEFAULT_CUSTOM_COLOR_HEX);
  const [initialSnapshot, setInitialSnapshot] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const replaceTargetIdxRef = useRef<number | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const requestCloseRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!open || !user) return;
    let active = true;
    void (async () => {
      try {
        const token = await user.getIdToken();
        const status = await getCloudinaryAdminStatus(token);
        if (active && status) {
          setCloudinaryStatus(status);
        }
      } catch {
        // Keep null if offline
      }
    })();
    return () => {
      active = false;
    };
  }, [open, user]);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setUploadErrors([]);
    setImageNotice(null);
    setReplacingIdx(null);
    setDeletingIdx(null);
    setUploadState({ active: false, current: 0, total: 0, percent: 0, label: '' });
    setColorNotice(null);
    setShowQuickCat(false);
    setQuickCatName('');
    setIsDragging(false);
    setConfirmRemovePromoId(null);
    setRemovingPromoId(null);
    setPromoNotice(null);
    setCategoryPickerOpen(false);
    setSubcategoryPickerOpen(false);
    setBrandPickerOpen(false);
    setAddingNewBrand(false);
    setNewBrandDraft('');
    setVariantColorPickerTarget(null);
    setAddingCustomColorInList(false);
    setCustomColorListName('');
    setCustomColorListHex(DEFAULT_CUSTOM_COLOR_HEX);
    setVariantCustomColorOpen(false);
    setVariantCustomColorName('');
    setVariantCustomColorHex(DEFAULT_CUSTOM_COLOR_HEX);

    if (editingProduct) {
      const nextName = editingProduct.name;
      const nextSlug = editingProduct.slug;
      const nextBrand = cleanBrandValue(editingProduct.brand, FIELD_LIMITS.productBrand);
      const nextModel = cleanModelValue(editingProduct.model, FIELD_LIMITS.productModel);
      const nextDesc = editingProduct.description;
      const nextPrice = String(editingProduct.price);
      const nextDiscEnabled = editingProduct.discountEnabled === true;
      const nextDiscPct =
        editingProduct.discountEnabled && editingProduct.discountPercent >= 1
          ? String(editingProduct.discountPercent)
          : '10';
      const split = splitCategorySelection(editingProduct.categoryId, categories);
      const nextParentCat = split.parentCategoryId || editingProduct.categoryId || '';
      const nextSubCat = split.subcategoryId;
      const nextBadge = editingProduct.badge;
      const nextActive = editingProduct.active;
      const nextUnavailable = editingProduct.unavailable === true;
      const nextColorMode = editingProduct.colorMode;
      const nextThemeColor = normalizeHex(editingProduct.themeColor, defaultThemeColor);
      const existingInv = inventoryRef.current.find((item) => item.productId === editingProduct.id);
      const initialStock = existingInv
        ? existingInv.stock
        : typeof editingProduct.availableStock === 'number'
          ? editingProduct.availableStock
          : 0;
      const nextStockText = String(Math.max(0, Math.round(initialStock)));
      const nextColors = Array.isArray(editingProduct.colors) ? [...editingProduct.colors] : [];
      const nextImages = editingProduct.images.map((img) => ({ ...img }));
      const nextCustomHexes: Record<string, string> = {};
      const rawVariants: ColorVariantDraft[] = Array.isArray(editingProduct.colorVariants)
        ? editingProduct.colorVariants.map((cv) => {
            const resolvedHex = resolveProductColorHex(cv.color, cv.hex);
            if (resolvedHex && !isPresetColorName(cv.color)) {
              nextCustomHexes[cv.color.trim().toLowerCase()] = resolvedHex;
            }
            return {
              color: cv.color,
              ...(resolvedHex ? { hex: resolvedHex } : {}),
              stock: Math.max(0, Math.round(Number(cv.stock) || 0)),
              stockText: String(Math.max(0, Math.round(Number(cv.stock) || 0))),
              images: cv.images.map((img) => ({ ...img })),
            };
          })
        : [];
      const detectedOriginalColor =
        rawVariants.length > 0 &&
        nextImages.length > 0 &&
        rawVariants[0].images.length > 0 &&
        rawVariants[0].images[0].secureUrl === nextImages[0].secureUrl
          ? rawVariants[0].color
          : '';
      const nextColorVariants = detectedOriginalColor
        ? normalizeColorVariants(rawVariants, detectedOriginalColor, nextImages)
        : rawVariants;
      const nextSpecs = Array.isArray(editingProduct.specs)
        ? editingProduct.specs.map((s) => ({ label: s.label, value: s.value }))
        : [];

      setName(nextName);
      setSlug(nextSlug);
      setSlugTouched(true);
      setBrand(nextBrand);
      setModel(nextModel);
      setDescription(nextDesc);
      setPriceText(nextPrice);
      setDiscountEnabled(nextDiscEnabled);
      setDiscountPercentText(nextDiscPct);
      setParentCategoryId(nextParentCat);
      setSubcategoryId(nextSubCat);
      setBadge(nextBadge);
      setActive(nextActive);
      setUnavailable(nextUnavailable);
      setColorMode(nextColorMode);
      setThemeColor(nextThemeColor);
      setStockText(nextStockText);
      setColors(nextColors);
      setOriginalColor(detectedOriginalColor);
      setColorVariants(nextColorVariants);
      setCustomColorHexes(nextCustomHexes);
      setSpecs(nextSpecs);
      setImages(nextImages);
      setInitialSnapshot(
        JSON.stringify({
          name: nextName,
          slug: nextSlug,
          brand: nextBrand,
          model: nextModel,
          description: nextDesc,
          priceText: nextPrice,
          discountEnabled: nextDiscEnabled,
          discountPercentText: nextDiscPct,
          categoryId: nextSubCat || nextParentCat,
          badge: nextBadge,
          active: nextActive,
          unavailable: nextUnavailable,
          colorMode: nextColorMode,
          themeColor: nextThemeColor,
          stockText: nextStockText,
          colors: nextColors,
          originalColor: detectedOriginalColor,
          colorVariants: nextColorVariants.map((cv) => ({
            color: cv.color,
            hex: cv.hex ?? '',
            stockText: cv.stockText,
            images: cv.images.map((i) => i.secureUrl),
          })),
          specs: nextSpecs,
          images: nextImages,
        })
      );
    } else {
      const rootCategories = getRootCategories(categories);
      const nextParentCat = rootCategories[0]?.id ?? categories[0]?.id ?? '';
      const nextThemeColor = normalizeHex(defaultThemeColor);
      setName('');
      setSlug('');
      setSlugTouched(false);
      setBrand('');
      setModel('');
      setDescription('');
      setPriceText('');
      setDiscountEnabled(false);
      setDiscountPercentText('10');
      setParentCategoryId(nextParentCat);
      setSubcategoryId('');
      setBadge('');
      setActive(true);
      setUnavailable(false);
      setColorMode('auto');
      setThemeColor(nextThemeColor);
      setStockText('0');
      setColors([]);
      setOriginalColor('');
      setColorVariants([]);
      setCustomColorHexes({});
      setSpecs([]);
      setImages([]);
      setInitialSnapshot(
        JSON.stringify({
          name: '',
          slug: '',
          brand: '',
          model: '',
          description: '',
          priceText: '',
          discountEnabled: false,
          discountPercentText: '10',
          categoryId: nextParentCat,
          badge: '',
          active: true,
          unavailable: false,
          colorMode: 'auto',
          themeColor: nextThemeColor,
          stockText: '0',
          colors: [],
          originalColor: '',
          colorVariants: [],
          specs: [],
          images: [],
        })
      );
    }
  }, [categories, defaultThemeColor, editingProduct, open]);

  // Keep the original color variant (index 0) synced with all base product images.
  useEffect(() => {
    if (!originalColor) return;
    setColorVariants((prev) => {
      if (prev.length === 0) return prev;
      const first = prev[0];
      if (first.color.trim().toLowerCase() !== originalColor.trim().toLowerCase()) {
        return prev;
      }
      const sameLength = first.images.length === images.length;
      const sameUrls =
        sameLength &&
        first.images.every(
          (img, idx) =>
            img.secureUrl === images[idx]?.secureUrl && img.publicId === images[idx]?.publicId
        );
      if (sameUrls) return prev;
      const updatedFirst: ColorVariantDraft = {
        ...first,
        images: images.map((img) => ({ ...img })),
      };
      return [updatedFirst, ...prev.slice(1)];
    });
  }, [images, originalColor]);

  const handleOriginalColorChange = useCallback(
    (nextColor: string, nextHex?: string) => {
      const cleanNext = sanitizeColorName(nextColor, CUSTOM_COLOR_MAX_LENGTH);
      const prevOriginal = originalColor.trim();
      setOriginalColor(cleanNext);
      if (!cleanNext) return;

      const resolvedHex = resolveProductColorHex(
        cleanNext,
        nextHex ?? customColorHexes[cleanNext.toLowerCase()]
      );
      if (resolvedHex && !isPresetColorName(cleanNext)) {
        setCustomColorHexes((prevMap) => ({
          ...prevMap,
          [cleanNext.toLowerCase()]: resolvedHex,
        }));
      }

      setColorVariants((prev) => {
        const existingMatchIdx = prev.findIndex(
          (v) => v.color.trim().toLowerCase() === cleanNext.toLowerCase()
        );
        if (existingMatchIdx >= 0) {
          const matched = prev[existingMatchIdx];
          const rest = prev.filter((_, idx) => idx !== existingMatchIdx);
          const mergedHex = resolvedHex ?? matched.hex;
          return normalizeColorVariants(
            [
              {
                ...matched,
                color: cleanNext,
                ...(mergedHex ? { hex: mergedHex } : {}),
                images: images.map((img) => ({ ...img })),
              },
              ...rest,
            ],
            cleanNext,
            images
          );
        }

        if (
          prevOriginal &&
          prev.length > 0 &&
          prev[0].color.trim().toLowerCase() === prevOriginal.toLowerCase()
        ) {
          const renamedFirst: ColorVariantDraft = {
            ...prev[0],
            color: cleanNext,
            ...(resolvedHex ? { hex: resolvedHex } : {}),
            images: images.map((img) => ({ ...img })),
          };
          return normalizeColorVariants([renamedFirst, ...prev.slice(1)], cleanNext, images);
        }

        const inheritedStock = parseIntegerInput(stockText, 0);
        const firstVariant: ColorVariantDraft = {
          color: cleanNext,
          ...(resolvedHex ? { hex: resolvedHex } : {}),
          stock: inheritedStock,
          stockText: String(inheritedStock),
          images: images.map((img) => ({ ...img })),
        };
        return normalizeColorVariants([firstVariant, ...prev], cleanNext, images);
      });
    },
    [customColorHexes, images, originalColor, stockText]
  );

  const handleOpenVariantColorPicker = useCallback(
    (vIdx: number) => {
      const target = colorVariants[vIdx];
      if (target && !isPresetColorName(target.color)) {
        setVariantCustomColorOpen(true);
        setVariantCustomColorName(target.color);
        setVariantCustomColorHex(
          resolveProductColorHex(target.color, target.hex) ?? DEFAULT_CUSTOM_COLOR_HEX
        );
      } else {
        setVariantCustomColorOpen(false);
        setVariantCustomColorName('');
        setVariantCustomColorHex(DEFAULT_CUSTOM_COLOR_HEX);
      }
      setVariantColorPickerTarget(vIdx);
    },
    [colorVariants]
  );

  const handleVariantStockChange = useCallback((vIdx: number, rawValue: string) => {
    const cleaned = sanitizeIntegerInput(rawValue);
    const num = parseIntegerInput(cleaned, 0);
    setColorVariants((prev) =>
      prev.map((v, i) => (i === vIdx ? { ...v, stockText: cleaned, stock: num } : v))
    );
  }, []);

  const handleVariantRemove = useCallback((vIdx: number, isOriginal: boolean) => {
    if (isOriginal) {
      setOriginalColor('');
    }
    setColorVariants((prev) => prev.filter((_, i) => i !== vIdx));
  }, []);

  const handleVariantRemoveImage = useCallback((vIdx: number, imgIdx: number) => {
    setColorVariants((prev) =>
      prev.map((v, i) =>
        i === vIdx ? { ...v, images: v.images.filter((_, mi) => mi !== imgIdx) } : v
      )
    );
  }, []);

  const handleVariantUseBaseImages = useCallback(
    (vIdx: number) => {
      setColorVariants((prev) =>
        prev.map((v, i) =>
          i === vIdx ? { ...v, images: images.map((img) => ({ ...img })) } : v
        )
      );
    },
    [images]
  );

  const handleRequestReplaceImage = useCallback((index: number) => {
    replaceTargetIdxRef.current = index;
    replaceInputRef.current?.click();
  }, []);

  const handleNameChange = (value: string) => {
    setName(value);
    if (!slugTouched) {
      setSlug(slugify(value));
    }
  };

  const syncColorFromImageUrl = async (url: string) => {
    if (!url) return;
    setExtractingColor(true);
    setColorNotice(null);
    // Use a lightweight Cloudinary thumbnail with CORS enabled for fast canvas extraction
    const sampleUrl = buildCloudinaryUrl(url, 256);
    const detected = await extractDominantColor(sampleUrl);
    setExtractingColor(false);
    if (detected) {
      setThemeColor(detected);
      setColorNotice(`Color sincronizado: ${detected}`);
    } else {
      setColorNotice(
        'No se encontró un color dominante claro en esta imagen. Podés elegirlo en Manual.'
      );
    }
  };

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const remainingSlots = FIELD_LIMITS.productMaxImages - images.length;
    if (remainingSlots <= 0) {
      setUploadErrors([`Máximo ${FIELD_LIMITS.productMaxImages} imágenes por producto.`]);
      return;
    }

    const errors: string[] = [];
    const validFiles: File[] = [];

    for (const file of incoming) {
      const err = validateImageFile(file);
      if (err) {
        errors.push(err);
      } else if (validFiles.length < remainingSlots) {
        validFiles.push(file);
      } else {
        errors.push(`Se alcanzó el límite de ${FIELD_LIMITS.productMaxImages} imágenes.`);
        break;
      }
    }

    setUploadErrors(errors);
    if (validFiles.length === 0) return;

    const hadMainImage = images.length > 0;
    const uploaded: ProductImage[] = [];

    setUploadState({
      active: true,
      current: 0,
      total: validFiles.length,
      percent: 5,
      label: `Preparando ${validFiles.length === 1 ? 'imagen' : `${validFiles.length} imágenes`}...`,
    });

    for (let i = 0; i < validFiles.length; i++) {
      const file = validFiles[i];
      const basePct = Math.round((i / validFiles.length) * 100);
      setUploadState({
        active: true,
        current: i + 1,
        total: validFiles.length,
        percent: Math.max(8, basePct + Math.round(35 / validFiles.length)),
        label: `Subiendo ${i + 1} de ${validFiles.length}...`,
      });

      try {
        // Extract color directly from the first newly uploaded file when becoming the main image
        const shouldExtractNow = !hadMainImage && i === 0 && colorMode === 'auto';
        const colorPromise = shouldExtractNow
          ? extractDominantColorFromFile(file)
          : Promise.resolve(null);

        const idToken = user ? await user.getIdToken() : '';
        const [imgRecord, detectedLocal] = await Promise.all([
          uploadProductImage(file, idToken),
          colorPromise,
        ]);

        uploaded.push(imgRecord);

        if (shouldExtractNow) {
          if (detectedLocal) {
            setThemeColor(detectedLocal);
            setColorNotice(`Color detectado: ${detectedLocal}`);
          } else {
            void syncColorFromImageUrl(imgRecord.secureUrl);
          }
        }

        setUploadState({
          active: true,
          current: i + 1,
          total: validFiles.length,
          percent: Math.round(((i + 1) / validFiles.length) * 100),
          label: `Subida ${i + 1} de ${validFiles.length}`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : `No se pudo subir "${file.name}".`;
        setUploadErrors((prev) => [...prev, msg]);
      }
    }

    if (uploaded.length > 0) {
      setImages((prev) => [...prev, ...uploaded].slice(0, FIELD_LIMITS.productMaxImages));
    }

    window.setTimeout(() => {
      setUploadState({ active: false, current: 0, total: 0, percent: 0, label: '' });
    }, 350);
  };

  const handleMoveImage = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= images.length) return;
    const copy = [...images];
    [copy[index], copy[target]] = [copy[target], copy[index]];
    setImages(copy);
    if (colorMode === 'auto' && (index === 0 || target === 0)) {
      void syncColorFromImageUrl(copy[0].secureUrl);
    }
  };

  const handleSetMainImage = (index: number) => {
    if (index === 0 || index >= images.length) return;
    const next = [images[index], ...images.filter((_, i) => i !== index)];
    setImages(next);
    if (colorMode === 'auto') {
      void syncColorFromImageUrl(next[0].secureUrl);
    }
  };

  const handleReplaceImage = async (index: number, file: File) => {
    const validationErr = validateImageFile(file);
    if (validationErr) {
      setUploadErrors([validationErr]);
      return;
    }
    const current = images[index];
    if (!current) return;
    if (!user) {
      setUploadErrors(['Iniciá sesión como administrador para reemplazar imágenes.']);
      return;
    }

    setReplacingIdx(index);
    setUploadErrors([]);
    setImageNotice(null);
    try {
      const idToken = await user.getIdToken();
      const nextImg = await uploadProductImage(file, idToken);
      setImages((prev) => prev.map((item, idx) => (idx === index ? nextImg : item)));
      if (index === 0 && colorMode === 'auto') {
        void syncColorFromImageUrl(nextImg.secureUrl);
      }

      if (current.publicId) {
        if (cloudinaryStatus?.signedDeleteReady) {
          const del = await deleteCloudinaryImage(current.publicId, idToken);
          if (del.deleted) {
            setImageNotice({
              text: 'Imagen reemplazada y archivo anterior eliminado en Cloudinary.',
              tone: 'ok',
            });
          } else {
            setImageNotice({
              text: `Imagen reemplazada. No se eliminó la anterior: ${del.error ?? 'error desconocido.'}`,
              tone: 'warn',
            });
          }
        } else {
          const missing = cloudinaryStatus?.missingSecrets?.length
            ? cloudinaryStatus.missingSecrets.join(', ')
            : 'CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET';
          setImageNotice({
            text: `Imagen reemplazada en el producto. El archivo anterior sigue en Cloudinary hasta configurar: ${missing}.`,
            tone: 'warn',
          });
        }
      } else {
        setImageNotice({ text: 'Imagen reemplazada.', tone: 'ok' });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo reemplazar la imagen.';
      setUploadErrors([msg]);
    } finally {
      setReplacingIdx(null);
    }
  };

  const handleRemoveImage = async (index: number) => {
    const target = images[index];
    if (!target) return;
    setImageNotice(null);

    if (target.publicId && user && cloudinaryStatus?.signedDeleteReady) {
      setDeletingIdx(index);
      try {
        const idToken = await user.getIdToken();
        const result = await deleteCloudinaryImage(target.publicId, idToken);
        setImages((prev) => prev.filter((_, idx) => idx !== index));
        if (result.deleted) {
          setImageNotice({
            text: 'Imagen quitada del producto y eliminada de Cloudinary.',
            tone: 'ok',
          });
        } else {
          setImageNotice({
            text: `Quitada del producto. Error al borrar en Cloudinary: ${result.error ?? 'error desconocido.'}`,
            tone: 'warn',
          });
        }
      } finally {
        setDeletingIdx(null);
      }
      return;
    }

    setImages((prev) => prev.filter((_, idx) => idx !== index));
    if (target.publicId) {
      const missing = cloudinaryStatus?.missingSecrets?.length
        ? cloudinaryStatus.missingSecrets.join(', ')
        : 'CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET';
      setImageNotice({
        text: `Quitada del producto. Para eliminar también el archivo remoto en Cloudinary faltan: ${missing}.`,
        tone: 'warn',
      });
    }
  };

  const handleAddSpecRow = () => {
    setSpecs((prev) => {
      if (prev.length >= FIELD_LIMITS.productMaxSpecs) return prev;
      return [...prev, { label: '', value: '' }];
    });
  };

  const handleAddSpecSuggestion = (suggestion: string) => {
    setSpecs((prev) => {
      const lower = suggestion.toLowerCase();
      if (prev.some((s) => s.label.trim().toLowerCase() === lower)) return prev;
      const emptyIdx = prev.findIndex((s) => !s.label.trim() && !s.value.trim());
      if (emptyIdx >= 0) {
        return prev.map((s, idx) => (idx === emptyIdx ? { ...s, label: suggestion } : s));
      }
      if (prev.length >= FIELD_LIMITS.productMaxSpecs) return prev;
      return [...prev, { label: suggestion, value: '' }];
    });
  };

  const handleUpdateSpec = (index: number, field: 'label' | 'value', nextValue: string) => {
    setSpecs((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, [field]: nextValue } : row))
    );
  };

  const handleRemoveSpec = (index: number) => {
    setSpecs((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleCreateQuickCategory = async () => {
    const trimmed = quickCatName.trim();
    if (!trimmed) return;
    const catSlug = slugify(trimmed);
    if (!isValidSlug(catSlug, FIELD_LIMITS.categorySlug)) {
      setFormError('Ingresá un nombre válido para la categoría.');
      return;
    }
    setCreatingCat(true);
    setFormError(null);
    try {
      const rootCategories = getRootCategories(categories);
      const order = rootCategories.length;
      const newId = await createCategoryAdmin({
        name: trimmed,
        slug: catSlug,
        order,
        active: true,
      });
      onCategoryCreated({
        id: newId,
        name: trimmed,
        slug: catSlug,
        order,
        active: true,
      });
      setParentCategoryId(newId);
      setSubcategoryId('');
      setQuickCatName('');
      setShowQuickCat(false);
    } catch {
      setFormError('No se pudo crear la categoría.');
    } finally {
      setCreatingCat(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploadState.active) {
      setFormError('Esperá a que termine la subida de imágenes.');
      return;
    }
    setFormError(null);

    const cleanName = name.trim();
    const cleanSlug = slugify(slug || cleanName);
    const parsedPrice = parseIntegerInput(priceText, 0);

    if (!cleanName) {
      setFormError('Ingresá el nombre del producto.');
      return;
    }
    if (!isValidSlug(cleanSlug, FIELD_LIMITS.productSlug)) {
      setFormError('El enlace (slug) solo admite letras minúsculas, números y guiones.');
      return;
    }
    if (
      !Number.isFinite(parsedPrice) ||
      parsedPrice < 0 ||
      parsedPrice > FIELD_LIMITS.productMaxPrice
    ) {
      setFormError('Ingresá un precio válido en ARS.');
      return;
    }
    const parsedDiscountPercent = parseIntegerInput(discountPercentText, 0);
    if (
      discountEnabled &&
      (!Number.isFinite(parsedDiscountPercent) ||
        parsedDiscountPercent < FIELD_LIMITS.discountMinPercent ||
        parsedDiscountPercent > FIELD_LIMITS.discountMaxPercent)
    ) {
      setFormError(
        `Ingresá un porcentaje de descuento entre ${FIELD_LIMITS.discountMinPercent} y ${FIELD_LIMITS.discountMaxPercent}.`
      );
      return;
    }
    if (!categoryId) {
      setFormError('Seleccioná o creá una categoría.');
      return;
    }
    if (!isValidHexColor(themeColor)) {
      setFormError('Ingresá un color hexadecimal válido (ej. #253528).');
      return;
    }
    const existingInv = editingProduct
      ? inventory.find((item) => item.productId === editingProduct.id) ?? null
      : null;
    const existingReserved = existingInv ? Math.max(0, Math.round(existingInv.reserved)) : 0;
    const parsedStock = parseIntegerInput(stockText, 0);
    const normalizedVariantDrafts = normalizeColorVariants(colorVariants, originalColor, images);
    const finalColorVariants: ColorVariant[] = normalizedVariantDrafts.map((cv) => {
      const resolvedHex = resolveProductColorHex(
        cv.color,
        cv.hex ?? customColorHexes[cv.color.trim().toLowerCase()]
      );
      return {
        color: cv.color,
        ...(resolvedHex ? { hex: resolvedHex } : {}),
        stock: Math.min(FIELD_LIMITS.sizeMaxStock, Math.max(0, parseIntegerInput(cv.stockText, 0))),
        images: cv.images.map((img) => ({ ...img })),
      };
    });
    const effectiveStock =
      finalColorVariants.length > 0
        ? finalColorVariants.reduce((sum, cv) => sum + cv.stock, 0)
        : parsedStock;

    if (!Number.isFinite(effectiveStock) || effectiveStock < 0 || effectiveStock > 1_000_000) {
      setFormError('Ingresá un stock válido (número entero entre 0 y 1.000.000).');
      return;
    }
    if (effectiveStock < existingReserved) {
      setFormError(
        `El stock total (${effectiveStock}) no puede ser menor que las unidades reservadas (${existingReserved}).`
      );
      return;
    }

    setSaving(true);
    try {
      const nextFeatured =
        editingProduct && editingProduct.categoryId === categoryId
          ? editingProduct.featured
          : false;

      const cleanSpecs = specs
        .map((s) => ({
          label: s.label.trim().slice(0, FIELD_LIMITS.specLabel),
          value: s.value.trim().slice(0, FIELD_LIMITS.specValue),
        }))
        .filter((s) => s.label.length > 0 && s.value.length > 0)
        .slice(0, FIELD_LIMITS.productMaxSpecs);

      const payload = {
        name: cleanName,
        slug: cleanSlug,
        brand: cleanBrandValue(brand, FIELD_LIMITS.productBrand),
        model: cleanModelValue(model, FIELD_LIMITS.productModel),
        description: description.trim(),
        price: parsedPrice,
        discountEnabled,
        discountPercent: discountEnabled ? parsedDiscountPercent : 0,
        categoryId,
        sizes: [{ label: 'Único', stock: Math.min(FIELD_LIMITS.sizeMaxStock, effectiveStock) }],
        colors,
        colorVariants: finalColorVariants,
        specs: cleanSpecs,
        images,
        themeColor: normalizeHex(themeColor, defaultThemeColor),
        colorMode,
        badge: badge.trim(),
        featured: nextFeatured,
        active,
        unavailable,
      };

      let targetProductId = editingProduct?.id ?? '';
      if (editingProduct) {
        await updateProductAdmin(editingProduct.id, payload);
      } else {
        targetProductId = await createProductAdmin(payload);
      }

      if (targetProductId) {
        await upsertInventoryAdmin({
          productId: targetProductId,
          productName: cleanName,
          sku: existingInv?.sku ?? '',
          stock: effectiveStock,
          lowStockThreshold: existingInv?.lowStockThreshold ?? 3,
          notes: existingInv?.notes ?? '',
          colorVariants:
            finalColorVariants.length > 0
              ? finalColorVariants.map((cv) => {
                  const existingCv = existingInv?.colorVariants?.find(
                    (ecv) => ecv.color === cv.color
                  );
                  return {
                    color: cv.color,
                    stock: cv.stock,
                    reserved: existingCv
                      ? Math.max(0, Math.round(Number(existingCv.reserved) || 0))
                      : 0,
                  };
                })
              : undefined,
        });
      }

      onSaved('Cambios aplicados');
      onClose();
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'No se pudo guardar el producto. Revisá los campos.';
      setFormError(msg);
    } finally {
      setSaving(false);
    }
  };

  const availableBrands = useMemo(
    () => extractUniqueBrands(products, brand ? [brand] : []),
    [brand, products]
  );

  const handleConfirmNewBrand = () => {
    const resolved = resolveCanonicalBrand(
      newBrandDraft,
      availableBrands,
      FIELD_LIMITS.productBrand
    );
    if (!resolved) return;
    setBrand(resolved);
    setNewBrandDraft('');
    setAddingNewBrand(false);
    setBrandPickerOpen(false);
  };

  if (!open) return null;

  const previewTone = getRichTone(themeColor);
  const previewBtnBg = getSoftAccent(themeColor);
  const previewBtnText = getContrastTextColor(previewBtnBg);
  const mainImageUrl = images[0]?.secureUrl;
  const parsedPreviewPrice = parseIntegerInput(priceText, 0);
  const parsedPreviewPercent = parseIntegerInput(discountPercentText, 0);
  const isDiscountPreviewValid =
    discountEnabled &&
    Number.isFinite(parsedPreviewPrice) &&
    parsedPreviewPrice > 0 &&
    Number.isFinite(parsedPreviewPercent) &&
    parsedPreviewPercent >= FIELD_LIMITS.discountMinPercent &&
    parsedPreviewPercent <= FIELD_LIMITS.discountMaxPercent;
  const previewFinalPrice = isDiscountPreviewValid
    ? getFinalPrice({
        price: parsedPreviewPrice,
        discountEnabled: true,
        discountPercent: parsedPreviewPercent,
      })
    : Number.isFinite(parsedPreviewPrice) && parsedPreviewPrice >= 0
      ? parsedPreviewPrice
      : 0;

  const currentSnapshot = JSON.stringify({
    name,
    slug,
    brand: cleanBrandValue(brand, FIELD_LIMITS.productBrand),
    model: cleanModelValue(model, FIELD_LIMITS.productModel),
    description,
    priceText,
    discountEnabled,
    discountPercentText,
    categoryId,
    badge,
    active,
    unavailable,
    colorMode,
    themeColor,
    stockText,
    colors,
    originalColor,
    colorVariants: colorVariants.map((cv) => ({
      color: cv.color,
      hex: cv.hex ?? '',
      stockText: cv.stockText,
      images: cv.images.map((i) => i.secureUrl),
    })),
    specs,
    images,
  });
  const isDirty = Boolean(open && initialSnapshot && currentSnapshot !== initialSnapshot);
  const rootCategories = getRootCategories(categories);
  const availableSubcategories = parentCategoryId
    ? getSubcategories(categories, parentCategoryId)
    : [];
  const selectedParentCategory = categories.find((c) => c.id === parentCategoryId) ?? null;
  const selectedSubcategory = availableSubcategories.find((c) => c.id === subcategoryId) ?? null;
  const editingInventory = editingProduct
    ? inventory.find((item) => item.productId === editingProduct.id) ?? null
    : null;
  const editingReserved = editingInventory ? Math.max(0, Math.round(editingInventory.reserved)) : 0;
  const variantsTotalStock = colorVariants.reduce(
    (sum, cv) => sum + parseIntegerInput(cv.stockText, 0),
    0
  );
  const previewStock =
    colorVariants.length > 0 ? variantsTotalStock : parseIntegerInput(stockText, 0);
  const previewAvailable = Math.max(0, previewStock - editingReserved);

  return (
    <>
      <BottomSheet
        open={open}
        onClose={onClose}
        title={editingProduct ? 'Editar producto' : 'Nuevo producto'}
        variant="dark"
        zIndexClass="z-50"
        maxWidthClass="sm:max-w-2xl"
        maxHeightClass="max-h-[96dvh] sm:max-h-[92vh]"
        bodyClassName="px-4 sm:px-6 py-5"
        confirmClose={isDirty}
        onRequestCloseRef={requestCloseRef}
        disableBackdropBlur
        footer={
          <div className="px-4 sm:px-6 py-3.5 border-t border-white/8 flex items-center justify-end gap-3 bg-[#131614] pb-[max(0.875rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={() => (requestCloseRef.current ? requestCloseRef.current() : onClose())}
              className="px-5 h-11 rounded-full text-xs font-semibold text-[#C3CBC5] hover:text-[#F3F4F1] transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={saving || uploadState.active}
              onClick={() => formRef.current?.requestSubmit()}
              className="px-6 h-11 rounded-full bg-[#F3F4F1] text-[#0B0D0C] text-xs font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity inline-flex items-center gap-2"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{editingProduct ? 'Guardar cambios' : 'Crear producto'}</span>
            </button>
          </div>
        }
      >
        <form ref={formRef} onSubmit={handleSubmit} className="space-y-6">
          {formError && (
            <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-xs font-medium text-red-200 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {/* 1. Categoría, 2. Subcategoría, 3. Marca, 4. Modelo, 5. Nombre (+ slug), 6. Precio (+ descuento) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* 1. Categoría */}
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#C3CBC5]">Categoría</span>
                <button
                  type="button"
                  onClick={() => setShowQuickCat((v) => !v)}
                  className="text-xs font-medium text-[#D5E0D7] hover:underline shrink-0"
                >
                  {showQuickCat ? 'Cancelar' : 'Nueva categoría'}
                </button>
              </div>

              {showQuickCat ? (
                <div className="flex items-center gap-2 min-w-0">
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.categoryName}
                    value={quickCatName}
                    onChange={(e) => setQuickCatName(e.target.value)}
                    placeholder="Nombre"
                    className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1]"
                  />
                  <button
                    type="button"
                    disabled={creatingCat || !quickCatName.trim()}
                    onClick={handleCreateQuickCategory}
                    className="h-11 px-4 rounded-xl bg-[#F3F4F1] text-[#0B0D0C] text-xs font-semibold disabled:opacity-50 shrink-0"
                  >
                    {creatingCat ? '...' : 'Crear'}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setCategoryPickerOpen(true)}
                  aria-haspopup="dialog"
                  aria-expanded={categoryPickerOpen}
                  className="w-full min-w-0 h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 hover:border-white/28 text-sm text-[#F3F4F1] flex items-center justify-between gap-2 text-left transition-colors"
                >
                  <span className={`truncate flex-1 min-w-0 ${selectedParentCategory ? 'text-[#F3F4F1]' : 'text-[#A1A8A3]/70'}`}>
                    {selectedParentCategory
                      ? `${selectedParentCategory.name}${!selectedParentCategory.active ? ' (Oculta)' : ''}`
                      : 'Seleccionar categoría'}
                  </span>
                  <ChevronDown className="w-4 h-4 text-[#A1A8A3] shrink-0" />
                </button>
              )}
            </div>

            {/* 2. Subcategoría (depende de la categoría) */}
            <div className="space-y-1.5 min-w-0">
              <span className="block text-xs font-semibold text-[#C3CBC5]">
                Subcategoría (opcional)
              </span>
              <button
                type="button"
                disabled={!parentCategoryId || availableSubcategories.length === 0}
                onClick={() => setSubcategoryPickerOpen(true)}
                aria-haspopup="dialog"
                aria-expanded={subcategoryPickerOpen}
                className="w-full min-w-0 h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 hover:border-white/28 disabled:opacity-50 text-sm text-[#F3F4F1] flex items-center justify-between gap-2 text-left transition-colors"
              >
                <span
                  className={`truncate flex-1 min-w-0 ${
                    selectedSubcategory ? 'text-[#F3F4F1]' : 'text-[#A1A8A3]/75'
                  }`}
                >
                  {availableSubcategories.length === 0
                    ? 'Sin subcategorías'
                    : selectedSubcategory
                      ? `${selectedSubcategory.name}${!selectedSubcategory.active ? ' (Oculta)' : ''}`
                      : 'Ninguna (solo categoría principal)'}
                </span>
                <ChevronDown className="w-4 h-4 text-[#A1A8A3] shrink-0" />
              </button>
            </div>

            {/* 3. Marca */}
            <div className="space-y-1.5 min-w-0">
              <span className="block text-xs font-semibold text-[#C3CBC5]">
                Marca (opcional)
              </span>
              <button
                type="button"
                onClick={() => {
                  setAddingNewBrand(false);
                  setNewBrandDraft('');
                  setBrandPickerOpen(true);
                }}
                aria-haspopup="dialog"
                aria-expanded={brandPickerOpen}
                className="w-full min-w-0 h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 hover:border-white/28 text-sm text-[#F3F4F1] flex items-center justify-between gap-2 text-left transition-colors"
              >
                <span
                  className={`truncate flex-1 min-w-0 ${
                    brand ? 'text-[#F3F4F1]' : 'text-[#A1A8A3]/70'
                  }`}
                >
                  {brand || 'Seleccionar o agregar marca'}
                </span>
                <ChevronDown className="w-4 h-4 text-[#A1A8A3] shrink-0" />
              </button>
            </div>

            {/* 4. Modelo */}
            <label className="space-y-1.5 min-w-0">
              <span className="block text-xs font-semibold text-[#C3CBC5]">Modelo (opcional)</span>
              <input
                type="text"
                maxLength={FIELD_LIMITS.productModel}
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="Ej: Air Force 1, Classic..."
                className="w-full min-w-0 h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1] placeholder:text-[#A1A8A3]/60"
              />
            </label>

            {/* 5. Nombre + Enlace (slug) */}
            <label className="space-y-1.5 sm:col-span-2 min-w-0">
              <span className="text-xs font-semibold text-[#C3CBC5]">Nombre</span>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.productName}
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="Nombre del producto"
                className="w-full min-w-0 h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1] placeholder:text-[#A1A8A3]/60"
              />
            </label>

            <label className="space-y-1.5 min-w-0">
              <span className="text-xs font-semibold text-[#C3CBC5]">Enlace (slug)</span>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.productSlug}
                value={slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(slugify(e.target.value));
                }}
                placeholder="nombre-del-producto"
                className="w-full min-w-0 h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1] placeholder:text-[#A1A8A3]/60 font-mono"
              />
            </label>

            {/* 6. Precio (ARS) */}
            <label className="space-y-1.5 min-w-0">
              <span className="text-xs font-semibold text-[#C3CBC5]">Precio (ARS)</span>
              <input
                type="text"
                inputMode="numeric"
                value={priceText}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setPriceText(sanitizeIntegerInput(e.target.value))}
                placeholder="0"
                className="w-full min-w-0 h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm tabular-nums text-[#F3F4F1] placeholder:text-[#A1A8A3]/60"
              />
            </label>

            {/* Discount controls directly below price */}
            <div className="sm:col-span-2 rounded-2xl border border-white/10 bg-[#0B0D0C]/70 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <span className="text-xs font-semibold text-[#F3F4F1] block">
                    Activar descuento
                  </span>
                  <span className="text-[11px] text-[#A1A8A3] block">
                    El precio cargado arriba queda como precio de lista.
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={discountEnabled}
                  aria-label="Activar descuento"
                  onClick={() => setDiscountEnabled((prev) => !prev)}
                  className={`relative w-12 h-7 rounded-full transition-colors shrink-0 border ${
                    discountEnabled
                      ? 'bg-[#D5E0D7] border-[#D5E0D7]'
                      : 'bg-white/10 border-white/15'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-5.5 h-5.5 rounded-full transition-transform ${
                      discountEnabled
                        ? 'translate-x-5 bg-[#0B0D0C]'
                        : 'translate-x-0 bg-[#F3F4F1]'
                    }`}
                  />
                </button>
              </div>

              {discountEnabled && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-white/8">
                  <label className="space-y-1.5">
                    <span className="text-xs font-semibold text-[#C3CBC5]">
                      Porcentaje de descuento (%)
                    </span>
                    <div className="relative">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={discountPercentText}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => setDiscountPercentText(sanitizeIntegerInput(e.target.value))}
                        placeholder="15"
                        className="w-full h-11 pl-3.5 pr-9 rounded-xl bg-[#131614] border border-white/12 text-sm tabular-nums text-[#F3F4F1] placeholder:text-[#A1A8A3]/60"
                      />
                      <span
                        aria-hidden="true"
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-[#A1A8A3]"
                      >
                        %
                      </span>
                    </div>
                  </label>

                  <div className="space-y-1.5">
                    <span className="text-xs font-semibold text-[#C3CBC5] block">
                      Precio final (vista previa)
                    </span>
                    <div className="h-11 px-3.5 rounded-xl bg-[#131614] border border-white/10 flex items-center justify-between gap-2">
                      <span className="text-sm font-bold tabular-nums text-[#F3F4F1]">
                        {isDiscountPreviewValid ? formatARS(previewFinalPrice) : '—'}
                      </span>
                      {isDiscountPreviewValid && (
                        <span className="text-[11px] font-semibold tabular-nums text-[#A1A8A3] line-through">
                          {formatARS(parsedPreviewPrice)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {(() => {
                if (!editingProduct) return null;
                const liveOwnPercent =
                  discountEnabled &&
                  Number.isFinite(parsedPreviewPercent) &&
                  parsedPreviewPercent >= FIELD_LIMITS.discountMinPercent &&
                  parsedPreviewPercent <= FIELD_LIMITS.discountMaxPercent
                    ? parsedPreviewPercent
                    : 0;
                const promoDetails = getEffectiveDiscountDetails(
                  {
                    id: editingProduct.id,
                    discountEnabled: liveOwnPercent > 0,
                    discountPercent: liveOwnPercent,
                  },
                  promos
                );
                const activePromo = promoDetails.bestPromo;
                if (!activePromo) {
                  return promoNotice ? (
                    <p
                      className={`text-[11px] font-medium pt-2 border-t border-white/8 ${
                        promoNotice.tone === 'error' ? 'text-red-300' : 'text-[#D5E0D7]'
                      }`}
                    >
                      {promoNotice.text}
                    </p>
                  ) : null;
                }

                const isPromoWinning = promoDetails.source === 'promo';
                const isConfirming = confirmRemovePromoId === activePromo.id;
                const isRemoving = removingPromoId === activePromo.id;

                const handleRemoveFromPromo = async () => {
                  setRemovingPromoId(activePromo.id);
                  setPromoNotice(null);
                  try {
                    const nextIds = await removeProductFromPromoAdmin(
                      activePromo.id,
                      editingProduct.id,
                      activePromo.productIds
                    );
                    onPromoUpdated?.(activePromo.id, nextIds);
                    setConfirmRemovePromoId(null);
                    setPromoNotice({
                      text: `Producto quitado de la promo ${activePromo.name}.`,
                      tone: 'ok',
                    });
                  } catch {
                    setPromoNotice({
                      text: 'No se pudo quitar el producto de la promo.',
                      tone: 'error',
                    });
                  } finally {
                    setRemovingPromoId(null);
                  }
                };

                return (
                  <div className="pt-2.5 border-t border-white/8 space-y-2">
                    <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="text-xs text-amber-100 leading-snug">
                        {isPromoWinning ? (
                          <span>
                            Se aplica{' '}
                            <strong className="font-bold tabular-nums">
                              -{activePromo.discountPercent}%
                            </strong>{' '}
                            por la promo{' '}
                            <strong className="font-semibold">{activePromo.name}</strong>
                          </span>
                        ) : (
                          <span>
                            También está en la promo{' '}
                            <strong className="font-semibold">{activePromo.name}</strong> (
                            <span className="tabular-nums">-{activePromo.discountPercent}%</span>
                            ). Hoy se aplica tu descuento propio (
                            <span className="tabular-nums">-{promoDetails.ownPercent}%</span>).
                          </span>
                        )}
                      </div>

                      {isConfirming ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={isRemoving}
                            onClick={() => void handleRemoveFromPromo()}
                            className="px-3 h-8 rounded-full bg-red-500/25 border border-red-400/40 text-red-100 text-[11px] font-semibold hover:bg-red-500/35 disabled:opacity-50"
                          >
                            {isRemoving ? 'Quitando...' : 'Confirmar'}
                          </button>
                          <button
                            type="button"
                            disabled={isRemoving}
                            onClick={() => setConfirmRemovePromoId(null)}
                            className="px-2.5 h-8 rounded-full text-[11px] font-medium text-[#C3CBC5] hover:text-[#F3F4F1]"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRemovePromoId(activePromo.id)}
                          className="self-start sm:self-auto shrink-0 px-3 h-8 rounded-full border border-amber-300/40 bg-amber-400/10 text-[11px] font-semibold text-amber-100 hover:bg-amber-400/20 transition-colors"
                        >
                          Quitar de la promo
                        </button>
                      )}
                    </div>

                    {promoNotice && (
                      <p
                        className={`text-[11px] font-medium ${
                          promoNotice.tone === 'error' ? 'text-red-300' : 'text-[#D5E0D7]'
                        }`}
                      >
                        {promoNotice.text}
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>

          {/* 7. Stock (synced with inventory) */}
          <div className="space-y-3 border-t border-white/8 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="product-stock-input"
                className="text-sm font-semibold text-[#F3F4F1]"
              >
                Stock {colorVariants.length > 0 && <span className="text-xs text-[#A1A8A3] font-normal">(calculado de las variantes)</span>}
              </label>
              <span className="text-[11px] text-[#A1A8A3] tabular-nums">
                {editingReserved > 0
                  ? `Reservado: ${editingReserved} · Disponible: ${previewAvailable}`
                  : 'Conectado al inventario'}
              </span>
            </div>

            <input
              id="product-stock-input"
              type="text"
              inputMode="numeric"
              disabled={colorVariants.length > 0}
              value={colorVariants.length > 0 ? String(variantsTotalStock) : stockText}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setStockText(sanitizeIntegerInput(e.target.value))}
              placeholder="0"
              className="w-full min-w-0 h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1] tabular-nums disabled:opacity-80"
            />
            {colorVariants.length > 0 && (
              <p className="text-[11px] text-[#A1A8A3]">
                El stock total se calcula automáticamente sumando el stock de cada variante de color abajo (sin duplicar el color original).
              </p>
            )}
            {editingReserved > 0 && previewStock < editingReserved && (
              <p className="text-xs text-red-300">
                El stock no puede ser menor que las unidades reservadas ({editingReserved}).
              </p>
            )}
          </div>

          {/* 8. Fotos, Color dominante, Colores y Variantes de Color */}
          <div className="space-y-3 border-t border-white/8 pt-5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-[#F3F4F1]">Fotos</span>
              <span className="text-xs text-[#A1A8A3] tabular-nums">
                {images.length} / {FIELD_LIMITS.productMaxImages} · Máx. 5 MB
              </span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) {
                  void handleFilesSelected(e.target.files);
                  e.target.value = '';
                }
              }}
            />

            <button
              type="button"
              disabled={uploadState.active || images.length >= FIELD_LIMITS.productMaxImages}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                if (e.dataTransfer.files?.length) {
                  void handleFilesSelected(e.dataTransfer.files);
                }
              }}
              className={`w-full rounded-2xl border border-dashed px-4 py-6 flex flex-col items-center justify-center gap-2 text-center transition-colors disabled:opacity-50 ${
                isDragging
                  ? 'border-[#F3F4F1] bg-white/10'
                  : 'border-white/20 bg-[#0B0D0C] hover:border-white/35 hover:bg-white/[0.04]'
              }`}
            >
              <Upload className="w-5 h-5 text-[#D5E0D7]" />
              <span className="text-sm font-semibold text-[#F3F4F1]">
                Subir fotos del producto
              </span>
              <span className="text-xs text-[#A1A8A3]">
                JPG, PNG, WebP, AVIF o GIF · Hasta 5 MB · Carpeta {CLOUDINARY_ASSET_FOLDER}
              </span>
            </button>

            <input
              ref={replaceInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                const idx = replaceTargetIdxRef.current;
                replaceTargetIdxRef.current = null;
                if (file && idx !== null) {
                  void handleReplaceImage(idx, file);
                }
                e.target.value = '';
              }}
            />

            {cloudinaryStatus && !cloudinaryStatus.signedDeleteReady && (
              <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100/90 flex items-start gap-2">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-300" />
                <span>
                  Subida unsigned activa en <strong>{cloudinaryStatus.assetFolder}</strong>. Para eliminación y firma remota faltan los Secrets:{' '}
                  <strong>{cloudinaryStatus.missingSecrets.join(', ')}</strong>.
                </span>
              </div>
            )}

            {imageNotice && (
              <p
                className={`rounded-xl px-3 py-2 text-xs border ${
                  imageNotice.tone === 'ok'
                    ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                    : imageNotice.tone === 'warn'
                      ? 'border-amber-400/30 bg-amber-500/10 text-amber-100'
                      : 'border-red-400/30 bg-red-500/10 text-red-200'
                }`}
              >
                {imageNotice.text}
              </p>
            )}

            {uploadState.active && (
              <div className="rounded-xl border border-white/10 bg-[#0B0D0C] p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#F3F4F1] font-medium inline-flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    {uploadState.label}
                  </span>
                  <span className="text-[#A1A8A3] tabular-nums">{uploadState.percent}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#D5E0D7] transition-all duration-300"
                    style={{ width: `${Math.max(6, uploadState.percent)}%` }}
                  />
                </div>
              </div>
            )}

            {uploadErrors.length > 0 && (
              <div className="rounded-xl border border-red-400/30 bg-red-500/10 p-3 space-y-1">
                {uploadErrors.map((err, i) => (
                  <p key={`${err}-${i}`} className="text-xs text-red-200 flex items-start gap-2">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{err}</span>
                  </p>
                ))}
              </div>
            )}

            {images.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {images.map((img, idx) => (
                  <ProductImageCard
                    key={`${img.secureUrl}-${idx}`}
                    img={img}
                    index={idx}
                    total={images.length}
                    isReplacing={replacingIdx === idx}
                    isDeleting={deletingIdx === idx}
                    signedDeleteReady={Boolean(cloudinaryStatus?.signedDeleteReady)}
                    onMove={handleMoveImage}
                    onSetMain={handleSetMainImage}
                    onRequestReplace={handleRequestReplaceImage}
                    onRemove={handleRemoveImage}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Dominant Theme Color Section */}
          <div className="space-y-3 border-t border-white/8 pt-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <span className="text-sm font-semibold text-[#F3F4F1] inline-flex items-center gap-2">
                <Palette className="w-4 h-4 text-[#A1A8A3]" />
                <span>Color dominante</span>
              </span>

              <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0B0D0C] border border-white/10 w-fit">
                <button
                  type="button"
                  onClick={() => {
                    setColorMode('auto');
                    if (mainImageUrl) {
                      void syncColorFromImageUrl(mainImageUrl);
                    }
                  }}
                  className={`px-3.5 h-9 rounded-lg text-xs font-semibold transition-colors ${
                    colorMode === 'auto'
                      ? 'bg-[#F3F4F1] text-[#0B0D0C]'
                      : 'text-[#A1A8A3] hover:text-[#F3F4F1]'
                  }`}
                >
                  Automático
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setColorMode('manual');
                    setColorNotice(null);
                  }}
                  className={`px-3.5 h-9 rounded-lg text-xs font-semibold transition-colors ${
                    colorMode === 'manual'
                      ? 'bg-[#F3F4F1] text-[#0B0D0C]'
                      : 'text-[#A1A8A3] hover:text-[#F3F4F1]'
                  }`}
                >
                  Manual
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <ColorPickerTrigger
                value={themeColor}
                fallback={defaultThemeColor}
                ariaLabel="Selector de color"
                onClick={() => setColorPickerOpen(true)}
              />
              <button
                type="button"
                disabled={!mainImageUrl || extractingColor}
                onClick={() => {
                  if (mainImageUrl) {
                    setColorMode('auto');
                    void syncColorFromImageUrl(mainImageUrl);
                  }
                }}
                className="h-11 px-3.5 rounded-xl border border-white/14 bg-white/6 hover:bg-white/12 text-xs font-semibold text-[#F3F4F1] inline-flex items-center gap-2 disabled:opacity-40 transition-colors"
              >
                {extractingColor ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>Sincronizar con la imagen</span>
              </button>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {COLOR_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  onClick={() => {
                    setColorMode('manual');
                    setThemeColor(swatch);
                    setColorNotice(null);
                  }}
                  aria-label={`Color ${swatch}`}
                  className={`w-8 h-8 rounded-full border transition-transform hover:scale-110 ${
                    normalizeHex(themeColor) === swatch
                      ? 'border-white scale-110'
                      : 'border-white/20'
                  }`}
                  style={{ backgroundColor: swatch }}
                />
              ))}
            </div>

            {/* Live Card Preview */}
            <div
              className="rounded-2xl border border-white/10 p-4 flex items-center gap-4"
              style={{
                background: `radial-gradient(circle at 22% 50%, ${hexToRgba(previewTone, 0.52)}, #0B0D0C 78%)`,
              }}
            >
              <div className="w-20 h-16 rounded-xl bg-black/25 flex items-center justify-center p-1.5 shrink-0">
                {mainImageUrl ? (
                  <img
                    src={buildCloudinaryUrl(mainImageUrl, 160)}
                    alt="Vista previa"
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <span
                    className="w-8 h-8 rounded-full border border-white/20"
                    style={{ backgroundColor: normalizeHex(themeColor) }}
                  />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-xs font-semibold text-[#F3F4F1] truncate">
                  {name.trim() || 'Vista previa'}
                </p>
                <p className="text-[11px] text-[#D5DDD6]">
                  {colorNotice || `Modo ${colorMode === 'auto' ? 'automático' : 'manual'} · ${normalizeHex(themeColor)}`}
                </p>
                <span
                  className="inline-block text-[10px] font-semibold px-2.5 py-0.5 rounded-full"
                  style={{ backgroundColor: previewBtnBg, color: previewBtnText }}
                >
                  Consultar
                </span>
              </div>
            </div>
          </div>

          {/* Colors */}
          <div className="space-y-3 border-t border-white/8 pt-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[#F3F4F1]">Colores</span>
              {colors.length > 0 && (
                <button
                  type="button"
                  onClick={() => setColors([])}
                  className="text-xs font-medium text-[#A1A8A3] hover:text-[#F3F4F1]"
                >
                  Limpiar ({colors.length})
                </button>
              )}
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-3 gap-2">
              {PRODUCT_COLOR_OPTIONS.map((colorName) => {
                const checked = colors.some(
                  (c) => c.trim().toLowerCase() === colorName.toLowerCase()
                );
                return (
                  <label
                    key={colorName}
                    className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors min-w-0 ${
                      checked
                        ? 'border-[#D5E0D7]/60 bg-[#D5E0D7]/12 text-[#F3F4F1]'
                        : 'border-white/10 bg-[#0B0D0C] text-[#C3CBC5] hover:border-white/25'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setColors((prev) =>
                          prev.some((c) => c.trim().toLowerCase() === colorName.toLowerCase())
                            ? prev.filter((c) => c.trim().toLowerCase() !== colorName.toLowerCase())
                            : [...prev, colorName]
                        )
                      }
                      className="w-4 h-4 accent-[#D5E0D7] shrink-0"
                    />
                    <span
                      className="w-3 h-3 rounded-full border border-white/25 shrink-0"
                      style={{ backgroundColor: PRODUCT_COLOR_HEX[colorName] }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{colorName}</span>
                  </label>
                );
              })}
              {colors
                .filter((c) => !isPresetColorName(c))
                .map((customColor) => {
                  const customHex =
                    resolveProductColorHex(
                      customColor,
                      customColorHexes[customColor.trim().toLowerCase()]
                    ) ?? DEFAULT_CUSTOM_COLOR_HEX;
                  return (
                    <label
                      key={`custom-${customColor}`}
                      className="flex items-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors min-w-0 border-[#D5E0D7]/60 bg-[#D5E0D7]/12 text-[#F3F4F1]"
                    >
                      <input
                        type="checkbox"
                        checked
                        onChange={() =>
                          setColors((prev) =>
                            prev.filter(
                              (c) => c.trim().toLowerCase() !== customColor.trim().toLowerCase()
                            )
                          )
                        }
                        className="w-4 h-4 accent-[#D5E0D7] shrink-0"
                      />
                      <span
                        className="w-3 h-3 rounded-full border border-white/35 shrink-0"
                        style={{ backgroundColor: customHex }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{customColor}</span>
                    </label>
                  );
                })}
            </div>

            {addingCustomColorInList ? (
              <div className="rounded-2xl border border-white/12 bg-[#0B0D0C] p-3 space-y-2.5">
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <label className="flex-1 min-w-0 space-y-1">
                    <span className="text-[11px] font-semibold text-[#C3CBC5] block">
                      Nombre del color (máx. {CUSTOM_COLOR_MAX_LENGTH})
                    </span>
                    <input
                      type="text"
                      maxLength={CUSTOM_COLOR_MAX_LENGTH}
                      value={customColorListName}
                      onChange={(e) => setCustomColorListName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const clean = canonicalizeColorName(
                            customColorListName,
                            CUSTOM_COLOR_MAX_LENGTH
                          );
                          if (!clean) return;
                          const hex = normalizeHex(customColorListHex, DEFAULT_CUSTOM_COLOR_HEX);
                          if (!isPresetColorName(clean)) {
                            setCustomColorHexes((prev) => ({
                              ...prev,
                              [clean.toLowerCase()]: hex,
                            }));
                          }
                          setColors((prev) =>
                            prev.some((c) => c.trim().toLowerCase() === clean.toLowerCase())
                              ? prev
                              : [...prev, clean]
                          );
                          setCustomColorListName('');
                          setAddingCustomColorInList(false);
                        }
                      }}
                      placeholder="Ej: Verde agua, Salmón..."
                      className="w-full min-w-0 h-10 px-3 rounded-xl bg-[#131614] border border-white/15 text-xs text-[#F3F4F1] placeholder:text-[#A1A8A3]/60"
                    />
                  </label>
                  <label className="space-y-1 shrink-0">
                    <span className="text-[11px] font-semibold text-[#C3CBC5] block">
                      Color (hex)
                    </span>
                    <div className="h-10 px-2.5 rounded-xl bg-[#131614] border border-white/15 flex items-center gap-2">
                      <input
                        type="color"
                        value={normalizeHex(customColorListHex, DEFAULT_CUSTOM_COLOR_HEX)}
                        onChange={(e) =>
                          setCustomColorListHex(
                            normalizeHex(e.target.value, DEFAULT_CUSTOM_COLOR_HEX)
                          )
                        }
                        aria-label="Elegir color en hex"
                        className="w-7 h-7 rounded-md border-0 bg-transparent cursor-pointer p-0 shrink-0"
                      />
                      <span className="text-xs font-mono text-[#F3F4F1] tabular-nums">
                        {normalizeHex(customColorListHex, DEFAULT_CUSTOM_COLOR_HEX)}
                      </span>
                    </div>
                  </label>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAddingCustomColorInList(false);
                      setCustomColorListName('');
                    }}
                    className="px-3.5 h-9 rounded-full text-xs font-semibold text-[#C3CBC5] hover:text-[#F3F4F1]"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={!sanitizeColorName(customColorListName, CUSTOM_COLOR_MAX_LENGTH)}
                    onClick={() => {
                      const clean = canonicalizeColorName(
                        customColorListName,
                        CUSTOM_COLOR_MAX_LENGTH
                      );
                      if (!clean) return;
                      const hex = normalizeHex(customColorListHex, DEFAULT_CUSTOM_COLOR_HEX);
                      if (!isPresetColorName(clean)) {
                        setCustomColorHexes((prev) => ({
                          ...prev,
                          [clean.toLowerCase()]: hex,
                        }));
                      }
                      setColors((prev) =>
                        prev.some((c) => c.trim().toLowerCase() === clean.toLowerCase())
                          ? prev
                          : [...prev, clean]
                      );
                      setCustomColorListName('');
                      setAddingCustomColorInList(false);
                    }}
                    className="px-4 h-9 rounded-full bg-[#F3F4F1] text-[#0B0D0C] text-xs font-semibold disabled:opacity-45"
                  >
                    Agregar color
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setCustomColorListName('');
                  setCustomColorListHex(DEFAULT_CUSTOM_COLOR_HEX);
                  setAddingCustomColorInList(true);
                }}
                className="w-full h-10 px-3.5 rounded-xl border border-dashed border-white/20 bg-[#0B0D0C] hover:border-white/35 text-xs font-semibold text-[#D5E0D7] inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Otro color</span>
              </button>
            )}
          </div>

          {/* Color Variants & Browser Canvas Recolor */}
          <div className="space-y-4 border-t border-white/8 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-sm font-semibold text-[#F3F4F1] block">Variantes de Color (con fotos y stock)</span>
                <span className="text-[11px] text-[#A1A8A3]">El color original va primero con todas las fotos base y su propio stock.</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRecolorOpen(true)}
                  disabled={images.length === 0}
                  className="h-9 px-3.5 rounded-xl bg-white/10 hover:bg-white/18 border border-white/20 text-xs font-semibold text-[#F3F4F1] inline-flex items-center gap-1.5 disabled:opacity-40 transition-colors"
                >
                  <Palette className="w-3.5 h-3.5" />
                  <span>Recolorear fotos</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setColorVariants((prev) => {
                      const nextColor =
                        PRODUCT_COLOR_OPTIONS.find(
                          (c) =>
                            c !== originalColor &&
                            !prev.some((v) => v.color.toLowerCase() === c.toLowerCase())
                        ) ?? PRODUCT_COLOR_OPTIONS[0];
                      return [
                        ...prev,
                        {
                          color: nextColor,
                          hex: PRODUCT_COLOR_HEX[nextColor],
                          stock: 0,
                          stockText: '0',
                          images: images.map((img) => ({ ...img })),
                        },
                      ];
                    })
                  }
                  className="h-9 px-3.5 rounded-xl bg-white/10 hover:bg-white/16 text-xs font-semibold text-[#F3F4F1] inline-flex items-center gap-1.5 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Agregar</span>
                </button>
              </div>
            </div>

            {/* Original Color Selector */}
            <div className="space-y-1.5 rounded-2xl bg-[#0B0D0C]/70 border border-white/10 p-3 min-w-0">
              <span className="text-xs font-semibold text-[#F3F4F1] block">Color original</span>
              {(() => {
                const origHex = resolveProductColorHex(
                  originalColor,
                  colorVariants[0]?.hex ??
                    (originalColor ? customColorHexes[originalColor.trim().toLowerCase()] : undefined)
                );
                return (
                  <button
                    type="button"
                    onClick={() => {
                      if (originalColor && !isPresetColorName(originalColor)) {
                        setVariantCustomColorOpen(true);
                        setVariantCustomColorName(originalColor);
                        setVariantCustomColorHex(origHex ?? DEFAULT_CUSTOM_COLOR_HEX);
                      } else {
                        setVariantCustomColorOpen(false);
                        setVariantCustomColorName('');
                        setVariantCustomColorHex(DEFAULT_CUSTOM_COLOR_HEX);
                      }
                      setVariantColorPickerTarget('original');
                    }}
                    aria-haspopup="dialog"
                    aria-expanded={variantColorPickerTarget === 'original'}
                    className="w-full min-w-0 h-11 px-3 rounded-xl bg-[#131614] border border-white/12 hover:border-white/28 text-xs font-semibold text-[#F3F4F1] flex items-center justify-between gap-2 text-left transition-colors"
                  >
                    <span className="flex items-center gap-2.5 min-w-0 flex-1">
                      {origHex && (
                        <span
                          className="w-4 h-4 rounded-full border border-white/30 shrink-0"
                          style={{ backgroundColor: origHex }}
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className={`truncate flex-1 min-w-0 ${
                          originalColor ? 'text-[#F3F4F1]' : 'text-[#A1A8A3]/80'
                        }`}
                      >
                        {originalColor || 'Sin definir (producto de un solo color)'}
                      </span>
                    </span>
                    <ChevronDown className="w-4 h-4 text-[#A1A8A3] shrink-0" />
                  </button>
                );
              })()}
              <span className="text-[11px] text-[#A1A8A3] block">
                Al elegirlo, se agrega como primera variante con todas las fotos cargadas arriba y su propio stock sin duplicar el total.
              </span>
            </div>

            {colorVariants.length > 0 && (
              <div className="space-y-3">
                {colorVariants.map((variant, vIdx) => {
                  const isOriginalVariant =
                    Boolean(originalColor) &&
                    vIdx === 0 &&
                    variant.color.trim().toLowerCase() === originalColor.trim().toLowerCase();
                  return (
                    <ColorVariantCard
                      key={`variant-${vIdx}`}
                      variant={variant}
                      index={vIdx}
                      isOriginalVariant={isOriginalVariant}
                      baseImageCount={images.length}
                      onOpenColorPicker={handleOpenVariantColorPicker}
                      onStockChange={handleVariantStockChange}
                      onRemoveVariant={handleVariantRemove}
                      onRemoveImage={handleVariantRemoveImage}
                      onUseBaseImages={handleVariantUseBaseImages}
                    />
                  );
                })}
              </div>
            )}
          </div>

          {/* Browser Canvas Recolor Sheet (all base images) */}
          <ColorVariantRecolorSheet
            open={recolorOpen}
            baseImages={images}
            productSlug={slug || name}
            originalColor={originalColor}
            onGetIdToken={() => (user ? user.getIdToken() : Promise.resolve(''))}
            existingVariantColors={colorVariants.map((cv) => cv.color)}
            onClose={() => setRecolorOpen(false)}
            onApprove={(color, uploadedImages, hex) => {
              const resolvedHex = resolveProductColorHex(color, hex);
              if (resolvedHex && !isPresetColorName(color)) {
                setCustomColorHexes((prev) => ({
                  ...prev,
                  [color.trim().toLowerCase()]: resolvedHex,
                }));
              }
              setColorVariants((prevList) => {
                const idx = prevList.findIndex(
                  (v) => v.color.trim().toLowerCase() === color.trim().toLowerCase()
                );
                let next: ColorVariantDraft[];
                if (idx >= 0) {
                  next = prevList.map((v, i) =>
                    i === idx
                      ? { ...v, ...(resolvedHex ? { hex: resolvedHex } : {}), images: uploadedImages }
                      : v
                  );
                } else {
                  next = [
                    ...prevList,
                    {
                      color,
                      ...(resolvedHex ? { hex: resolvedHex } : {}),
                      stock: 0,
                      stockText: '0',
                      images: uploadedImages,
                    },
                  ];
                }
                return originalColor ? normalizeColorVariants(next, originalColor, images) : next;
              });
            }}
          />

          {/* 9. Descripción, Etiqueta y Toggles */}
          <div className="space-y-4 border-t border-white/8 pt-5">
            <label className="space-y-1.5 block min-w-0">
              <span className="text-xs font-semibold text-[#C3CBC5]">Descripción</span>
              <textarea
                rows={3}
                maxLength={FIELD_LIMITS.productDescription}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Detalles del producto"
                className="w-full min-w-0 p-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1] placeholder:text-[#A1A8A3]/60 resize-y"
              />
            </label>

            <label className="space-y-1.5 block min-w-0">
              <span className="text-xs font-semibold text-[#C3CBC5]">Etiqueta (opcional)</span>
              <input
                type="text"
                maxLength={FIELD_LIMITS.productBadge}
                value={badge}
                onChange={(e) => setBadge(e.target.value)}
                placeholder="Nuevo"
                className="w-full min-w-0 h-11 px-3.5 rounded-xl bg-[#0B0D0C] border border-white/12 text-sm text-[#F3F4F1] placeholder:text-[#A1A8A3]/60"
              />
            </label>

            {/* Toggles */}
            <div className="flex flex-wrap items-center gap-6">
              <label className="inline-flex items-center gap-3 text-sm text-[#F3F4F1] cursor-pointer min-h-[44px]">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="w-5 h-5 accent-[#D5E0D7]"
                />
                <span>Visible en la tienda</span>
              </label>

              <div className="inline-flex items-center gap-3 min-h-[44px]">
                <button
                  type="button"
                  role="switch"
                  aria-checked={unavailable}
                  aria-label="No disponible"
                  onClick={() => setUnavailable((prev) => !prev)}
                  className={`relative w-12 h-7 rounded-full transition-colors shrink-0 border ${
                    unavailable
                      ? 'bg-[#D5E0D7] border-[#D5E0D7]'
                      : 'bg-white/10 border-white/15'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-5.5 h-5.5 rounded-full transition-transform ${
                      unavailable
                        ? 'translate-x-5 bg-[#0B0D0C]'
                        : 'translate-x-0 bg-[#F3F4F1]'
                    }`}
                  />
                </button>
                <span className="text-sm text-[#F3F4F1]">No disponible</span>
              </div>
            </div>
          </div>

          {/* 10. Características (specs) */}
          <div className="space-y-3 border-t border-white/8 pt-5 pb-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-sm font-semibold text-[#F3F4F1] block">
                  Características
                </span>
                <span className="text-[11px] text-[#A1A8A3] tabular-nums">
                  {specs.length} / {FIELD_LIMITS.productMaxSpecs} · Las filas vacías no se guardan
                </span>
              </div>
              <button
                type="button"
                disabled={specs.length >= FIELD_LIMITS.productMaxSpecs}
                onClick={handleAddSpecRow}
                className="h-9 px-3.5 rounded-xl bg-white/10 hover:bg-white/16 text-xs font-semibold text-[#F3F4F1] inline-flex items-center gap-1.5 shrink-0 disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Agregar</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {PRODUCT_SPEC_SUGGESTIONS.map((suggestion) => {
                const alreadyAdded = specs.some(
                  (s) => s.label.trim().toLowerCase() === suggestion.toLowerCase()
                );
                return (
                  <button
                    key={suggestion}
                    type="button"
                    disabled={alreadyAdded || specs.length >= FIELD_LIMITS.productMaxSpecs}
                    onClick={() => handleAddSpecSuggestion(suggestion)}
                    className={`px-2.5 h-8 rounded-full text-[11px] font-semibold border transition-colors ${
                      alreadyAdded
                        ? 'border-white/8 bg-white/5 text-[#A1A8A3]/60 cursor-default'
                        : 'border-white/12 bg-[#0B0D0C] text-[#C3CBC5] hover:border-white/30 hover:text-[#F3F4F1]'
                    }`}
                  >
                    + {suggestion}
                  </button>
                );
              })}
            </div>

            {specs.length > 0 && (
              <div className="space-y-2">
                {specs.map((row, idx) => (
                  <div
                    key={`spec-row-${idx}`}
                    className="grid grid-cols-[1fr_1fr_auto] gap-2 items-center"
                  >
                    <input
                      type="text"
                      maxLength={FIELD_LIMITS.specLabel}
                      value={row.label}
                      onChange={(e) => handleUpdateSpec(idx, 'label', e.target.value)}
                      placeholder="Nombre"
                      aria-label={`Nombre de característica ${idx + 1}`}
                      className="h-10 px-3 rounded-xl bg-[#0B0D0C] border border-white/12 text-xs text-[#F3F4F1] placeholder:text-[#A1A8A3]/60 min-w-0"
                    />
                    <input
                      type="text"
                      maxLength={FIELD_LIMITS.specValue}
                      value={row.value}
                      onChange={(e) => handleUpdateSpec(idx, 'value', e.target.value)}
                      placeholder="Valor"
                      aria-label={`Valor de característica ${idx + 1}`}
                      className="h-10 px-3 rounded-xl bg-[#0B0D0C] border border-white/12 text-xs text-[#F3F4F1] placeholder:text-[#A1A8A3]/60 min-w-0"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveSpec(idx)}
                      aria-label={`Eliminar característica ${row.label || idx + 1}`}
                      className="w-9 h-10 rounded-xl flex items-center justify-center text-[#A1A8A3] hover:text-red-300 hover:bg-red-500/10 shrink-0 transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>
      </BottomSheet>

      <OptionPickerSheet
        open={categoryPickerOpen}
        onClose={() => setCategoryPickerOpen(false)}
        title="Elegí una categoría"
        variant="dark"
        zIndexClass="z-[70]"
        disableBackdropBlur
        selectedValue={parentCategoryId}
        onSelect={(val) => {
          if (val !== parentCategoryId) {
            setParentCategoryId(val);
            setSubcategoryId('');
          }
        }}
        options={(rootCategories.length > 0 ? rootCategories : categories).map((cat) => ({
          value: cat.id,
          label: cat.name,
          subtitle: !cat.active ? 'Oculta en la tienda' : undefined,
        }))}
        emptyText="No hay categorías creadas."
      />
      <OptionPickerSheet
        open={subcategoryPickerOpen}
        onClose={() => setSubcategoryPickerOpen(false)}
        title="Elegí una subcategoría"
        variant="dark"
        zIndexClass="z-[70]"
        disableBackdropBlur
        selectedValue={subcategoryId}
        onSelect={(val) => setSubcategoryId(val)}
        options={[
          { value: '', label: 'Ninguna (solo categoría principal)' },
          ...availableSubcategories.map((sub) => ({
            value: sub.id,
            label: sub.name,
            subtitle: !sub.active ? 'Oculta en la tienda' : undefined,
          })),
        ]}
        emptyText="No hay subcategorías en esta categoría."
      />
      <BottomSheet
        open={brandPickerOpen}
        onClose={() => {
          setBrandPickerOpen(false);
          setAddingNewBrand(false);
          setNewBrandDraft('');
        }}
        title="Marca del producto"
        variant="dark"
        zIndexClass="z-[75]"
        disableBackdropBlur
        maxWidthClass="sm:max-w-md"
        maxHeightClass="max-h-[82dvh]"
        bodyClassName="px-4 sm:px-5 py-4 space-y-4"
      >
        <div className="space-y-2.5">
          {addingNewBrand ? (
            <div className="rounded-2xl border border-white/12 bg-[#0B0D0C] p-3 space-y-2.5">
              <label className="block space-y-1.5 min-w-0">
                <span className="text-xs font-semibold text-[#C3CBC5] block">
                  Nueva marca
                </span>
                <input
                  type="text"
                  autoFocus
                  maxLength={FIELD_LIMITS.productBrand}
                  value={newBrandDraft}
                  onChange={(e) => setNewBrandDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleConfirmNewBrand();
                    }
                  }}
                  placeholder="Ej: Nike, Samsung, Stanley..."
                  className="w-full min-w-0 h-11 px-3.5 rounded-xl bg-[#131614] border border-white/15 text-sm text-[#F3F4F1] placeholder:text-[#A1A8A3]/60"
                />
              </label>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAddingNewBrand(false);
                    setNewBrandDraft('');
                  }}
                  className="px-3.5 h-9 rounded-full text-xs font-semibold text-[#C3CBC5] hover:text-[#F3F4F1]"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={!cleanBrandValue(newBrandDraft, FIELD_LIMITS.productBrand)}
                  onClick={handleConfirmNewBrand}
                  className="px-4 h-9 rounded-full bg-[#F3F4F1] text-[#0B0D0C] text-xs font-semibold disabled:opacity-45"
                >
                  Usar marca
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setNewBrandDraft('');
                setAddingNewBrand(true);
              }}
              className="w-full min-w-0 h-11 px-3.5 rounded-xl border border-dashed border-white/20 bg-white/[0.04] hover:bg-white/[0.08] text-xs font-semibold text-[#F3F4F1] flex items-center justify-center gap-2 transition-colors"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Agregar nueva</span>
            </button>
          )}
        </div>

        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => {
              setBrand('');
              setAddingNewBrand(false);
              setBrandPickerOpen(false);
            }}
            className={`w-full min-w-0 px-3.5 min-h-11 py-2.5 rounded-xl border text-left text-xs font-semibold flex items-center justify-between gap-3 transition-colors ${
              !brand
                ? 'border-[#D5E0D7]/60 bg-[#D5E0D7]/12 text-[#F3F4F1]'
                : 'border-white/10 bg-[#0B0D0C] text-[#C3CBC5] hover:border-white/25 hover:text-[#F3F4F1]'
            }`}
          >
            <span className="truncate flex-1 min-w-0">Sin marca</span>
            {!brand && <Check className="w-4 h-4 text-[#D5E0D7] shrink-0" />}
          </button>

          {availableBrands.length === 0 ? (
            <p className="text-xs text-[#A1A8A3] text-center py-4 px-2">
              Todavía no hay marcas guardadas en otros productos. Tocá «Agregar nueva» para cargar una.
            </p>
          ) : (
            availableBrands.map((brandOption) => {
              const selected = normalizeBrandKey(brand) === normalizeBrandKey(brandOption);
              return (
                <button
                  key={brandOption}
                  type="button"
                  onClick={() => {
                    setBrand(brandOption);
                    setAddingNewBrand(false);
                    setBrandPickerOpen(false);
                  }}
                  className={`w-full min-w-0 px-3.5 min-h-11 py-2.5 rounded-xl border text-left text-sm font-semibold flex items-center justify-between gap-3 transition-colors ${
                    selected
                      ? 'border-[#D5E0D7]/60 bg-[#D5E0D7]/14 text-[#F3F4F1]'
                      : 'border-white/10 bg-[#0B0D0C] text-[#F3F4F1] hover:border-white/25'
                  }`}
                >
                  <span className="truncate flex-1 min-w-0">{brandOption}</span>
                  {selected && <Check className="w-4 h-4 text-[#D5E0D7] shrink-0" />}
                </button>
              );
            })
          )}
        </div>
      </BottomSheet>
      <BottomSheet
        open={variantColorPickerTarget !== null}
        onClose={() => {
          setVariantColorPickerTarget(null);
          setVariantCustomColorOpen(false);
        }}
        title={
          variantColorPickerTarget === 'original'
            ? 'Color original'
            : 'Color de la variante'
        }
        variant="dark"
        zIndexClass="z-[80]"
        disableBackdropBlur
        maxWidthClass="max-w-lg"
        maxHeightClass="max-h-[82dvh]"
        bodyClassName="px-5 py-4 space-y-2 pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        {(() => {
          const currentVal =
            variantColorPickerTarget === 'original'
              ? originalColor
              : typeof variantColorPickerTarget === 'number'
                ? colorVariants[variantColorPickerTarget]?.color ?? ''
                : '';
          const options =
            variantColorPickerTarget === 'original'
              ? ORIGINAL_COLOR_PICKER_OPTIONS
              : COLOR_PICKER_OPTIONS;

          const applySelectedColor = (nextColor: string, nextHex?: string) => {
            if (variantColorPickerTarget === 'original') {
              handleOriginalColorChange(nextColor, nextHex);
            } else if (typeof variantColorPickerTarget === 'number') {
              const targetIdx = variantColorPickerTarget;
              const targetVariant = colorVariants[targetIdx];
              const resolvedHex = resolveProductColorHex(nextColor, nextHex);
              const isOriginalTarget =
                Boolean(originalColor) &&
                targetIdx === 0 &&
                targetVariant?.color.trim().toLowerCase() === originalColor.trim().toLowerCase();
              if (resolvedHex && !isPresetColorName(nextColor)) {
                setCustomColorHexes((prev) => ({
                  ...prev,
                  [nextColor.trim().toLowerCase()]: resolvedHex,
                }));
              }
              if (isOriginalTarget) {
                handleOriginalColorChange(nextColor, resolvedHex);
              } else {
                setColorVariants((prev) =>
                  prev.map((v, i) =>
                    i === targetIdx
                      ? { ...v, color: nextColor, ...(resolvedHex ? { hex: resolvedHex } : {}) }
                      : v
                  )
                );
              }
            }
            setVariantColorPickerTarget(null);
            setVariantCustomColorOpen(false);
          };

          const isCurrentCustom = Boolean(currentVal && !isPresetColorName(currentVal));

          return (
            <div className="space-y-2">
              <div className="rounded-2xl border border-white/12 bg-[#0B0D0C] p-3 space-y-2.5">
                <button
                  type="button"
                  onClick={() => setVariantCustomColorOpen((prev) => !prev)}
                  className="w-full flex items-center justify-between gap-3 text-left text-sm font-semibold text-[#F3F4F1]"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-5 h-5 rounded-full border border-white/30 shrink-0"
                      style={{
                        backgroundColor: normalizeHex(
                          variantCustomColorHex,
                          DEFAULT_CUSTOM_COLOR_HEX
                        ),
                      }}
                      aria-hidden="true"
                    />
                    <span>Otro color</span>
                  </span>
                  {isCurrentCustom && (
                    <span className="text-[11px] font-semibold text-[#D5E0D7] truncate max-w-[120px]">
                      {currentVal}
                    </span>
                  )}
                </button>

                {variantCustomColorOpen && (
                  <div className="space-y-2.5 pt-2 border-t border-white/10">
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <label className="flex-1 min-w-0 space-y-1">
                        <span className="text-[11px] font-semibold text-[#C3CBC5] block">
                          Nombre del color (máx. {CUSTOM_COLOR_MAX_LENGTH})
                        </span>
                        <input
                          type="text"
                          maxLength={CUSTOM_COLOR_MAX_LENGTH}
                          value={variantCustomColorName}
                          onChange={(e) => setVariantCustomColorName(e.target.value)}
                          placeholder="Ej: Verde agua, Salmón..."
                          className="w-full min-w-0 h-10 px-3 rounded-xl bg-[#131614] border border-white/15 text-xs text-[#F3F4F1] placeholder:text-[#A1A8A3]/60"
                        />
                      </label>

                      <label className="space-y-1 shrink-0">
                        <span className="text-[11px] font-semibold text-[#C3CBC5] block">
                          Color (hex)
                        </span>
                        <div className="h-10 px-2.5 rounded-xl bg-[#131614] border border-white/15 flex items-center gap-2">
                          <input
                            type="color"
                            value={normalizeHex(
                              variantCustomColorHex,
                              DEFAULT_CUSTOM_COLOR_HEX
                            )}
                            onChange={(e) =>
                              setVariantCustomColorHex(
                                normalizeHex(e.target.value, DEFAULT_CUSTOM_COLOR_HEX)
                              )
                            }
                            aria-label="Elegir color hexadecimal de variante"
                            className="w-7 h-7 rounded-md border-0 bg-transparent cursor-pointer p-0 shrink-0"
                          />
                          <span className="text-xs font-mono text-[#F3F4F1] tabular-nums">
                            {normalizeHex(variantCustomColorHex, DEFAULT_CUSTOM_COLOR_HEX)}
                          </span>
                        </div>
                      </label>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={!sanitizeColorName(variantCustomColorName, CUSTOM_COLOR_MAX_LENGTH)}
                        onClick={() => {
                          const clean = canonicalizeColorName(
                            variantCustomColorName,
                            CUSTOM_COLOR_MAX_LENGTH
                          );
                          if (!clean) return;
                          applySelectedColor(
                            clean,
                            normalizeHex(variantCustomColorHex, DEFAULT_CUSTOM_COLOR_HEX)
                          );
                        }}
                        className="px-4 h-9 rounded-full bg-[#F3F4F1] text-[#0B0D0C] text-xs font-semibold disabled:opacity-45"
                      >
                        Aplicar color
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div role="radiogroup" aria-label="Colores disponibles" className="space-y-2">
                {options.map((opt) => {
                  const selected =
                    currentVal.trim().toLowerCase() === opt.value.trim().toLowerCase();
                  return (
                    <button
                      key={opt.value || '__empty__'}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => applySelectedColor(opt.value, opt.swatchHex)}
                      className={`w-full min-h-[48px] px-4 py-2.5 rounded-2xl border flex items-center justify-between gap-3 text-left text-sm font-semibold transition-colors ${
                        selected
                          ? 'bg-[#F3F4F1] text-[#0B0D0C] border-[#F3F4F1]'
                          : 'bg-[#0B0D0C] text-[#F3F4F1] border-white/12 hover:border-white/30'
                      }`}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                            selected ? 'border-[#0B0D0C] bg-[#0B0D0C]/10' : 'border-white/30'
                          }`}
                          aria-hidden="true"
                        >
                          {selected && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                        </span>
                        {opt.swatchHex && (
                          <span
                            className={`w-5 h-5 rounded-full border shrink-0 ${
                              selected ? 'border-[#0B0D0C]/30' : 'border-white/25'
                            }`}
                            style={{ backgroundColor: opt.swatchHex }}
                            aria-hidden="true"
                          />
                        )}
                        <span className="truncate">{opt.label}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </BottomSheet>
      <ColorPickerSheet
        open={colorPickerOpen}
        onClose={() => setColorPickerOpen(false)}
        title="Color de tema del producto"
        value={themeColor}
        fallback={defaultThemeColor}
        previewMode="background"
        zIndexClass="z-[90]"
        onApply={(hex) => {
          setColorMode('manual');
          setThemeColor(hex);
          setColorNotice(null);
        }}
      />
    </>
  );
}
