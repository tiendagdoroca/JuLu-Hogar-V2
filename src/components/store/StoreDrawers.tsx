import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { BottomSheet, OptionPickerSheet } from '../BottomSheet';
import {
  AtSign,
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  Heart,
  Info,
  LayoutGrid,
  Loader2,
  LogOut,
  MessageCircle,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Ticket,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useShop } from '../../context/ShopContext';
import { buildCategoryTree } from '../../lib/categories';
import {
  SHIPPING_METHOD_LABELS,
  buildWhatsappUrl,
  extractPostalCodeDigits,
  formatARS,
  getContrastTextColor,
  getReadablePriceColor,
  isValidHttpsUrl,
  normalizeHex,
} from '../../lib/format';
import {
  SHIPPING_PROVINCE_OPTIONS,
  hasShippingQtyChangedForMethod,
  resolveCarrierRates,
  resolveDefaultShippingMethod,
  type ShippingRates,
} from '../../lib/shippingRates';
import {
  evaluateCoupon,
  formatCouponDiscountLabel,
  isValidCouponCode,
  normalizeCouponCode,
} from '../../lib/coupons';
import { getCouponByCode, getPublicCoupons } from '../../services/storeService';
import {
  ADMIN_PATH,
  DEFAULT_STORE_SETTINGS,
  type Category,
  type Coupon,
  type Product,
  type ShippingMethodKey,
} from '../../types/store';
import { ImageWithFallback } from '../ImageWithFallback';
import { PriceTag } from './PriceTag';

interface DrawerShellProps {
  open: boolean;
  title: string;
  onClose: () => void;
  side?: 'left' | 'right';
  children: React.ReactNode;
}

function DrawerShell({
  open,
  title,
  onClose,
  side = 'right',
  children,
}: DrawerShellProps) {
  const fromX = side === 'left' ? '-100%' : '100%';
  const panelRef = useRef<HTMLDivElement>(null);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex"
          role="dialog"
          aria-modal="true"
          aria-label={title}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            onClick={onClose}
            className="absolute inset-0 bg-[#0F1410]/55"
          />

          <motion.div
            ref={panelRef}
            initial={{ x: fromX }}
            animate={{ x: 0 }}
            exit={{ x: fromX }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            onAnimationComplete={(definition) => {
              const isEnter =
                open &&
                typeof definition === 'object' &&
                definition !== null &&
                'x' in definition &&
                (definition as { x?: unknown }).x === 0;
              if (isEnter && panelRef.current) {
                panelRef.current.style.removeProperty('transform');
                panelRef.current.style.removeProperty('will-change');
              }
            }}
            className={`relative z-10 w-[90vw] max-w-sm h-full bg-[#F4F5EC] text-[#161C17] flex flex-col shadow-2xl pt-safe pb-safe ${
              side === 'right' ? 'ml-auto rounded-l-3xl' : 'mr-auto rounded-r-3xl'
            }`}
          >
            <div className="px-5 h-16 border-b border-[#161C17]/10 flex items-center justify-between gap-3 shrink-0">
              <h2 className="font-display text-lg font-bold tracking-tight text-[#161C17]">
                {title}
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar"
                className="w-10 h-10 rounded-full bg-[#161C17]/6 hover:bg-[#161C17]/12 flex items-center justify-center text-[#161C17] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div
              className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain"
              style={{
                transform: 'translateZ(0)',
                WebkitOverflowScrolling: 'touch',
              }}
            >
              {children}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

/* ==================== MENU DRAWER ==================== */
export function MenuDrawer({
  open,
  onClose,
  categories,
  selectedCategoryId,
  onSelectCategory,
}: {
  open: boolean;
  onClose: () => void;
  categories: Category[];
  selectedCategoryId: string;
  onSelectCategory: (id: string) => void;
}) {
  const [adminVisible, setAdminVisible] = useState(false);
  const [openParentId, setOpenParentId] = useState<string | null>(null);
  const tapCountRef = useRef(0);
  const tapResetTimerRef = useRef<number | null>(null);
  const categoryTree = buildCategoryTree(categories, { includeOrphansAsRoot: true });

  useEffect(() => {
    if (!open) {
      if (tapResetTimerRef.current !== null) {
        window.clearTimeout(tapResetTimerRef.current);
        tapResetTimerRef.current = null;
      }
      tapCountRef.current = 0;
      setAdminVisible(false);
      return;
    }

    if (selectedCategoryId === 'all') {
      setOpenParentId(null);
      return;
    }

    const activeCat = categories.find((c) => c.id === selectedCategoryId);
    const parentCandidate = activeCat?.parentId ?? selectedCategoryId;
    const existsInTree = categoryTree.some((node) => node.parent.id === parentCandidate);
    setOpenParentId(existsInTree ? parentCandidate : null);
  }, [categories, open, selectedCategoryId]);

  const toggleAccordion = (parentId: string) => {
    setOpenParentId((prev) => (prev === parentId ? null : parentId));
  };

  useEffect(() => {
    return () => {
      if (tapResetTimerRef.current !== null) {
        window.clearTimeout(tapResetTimerRef.current);
        tapResetTimerRef.current = null;
      }
    };
  }, []);

  const handleSecretTap = () => {
    if (adminVisible) return;
    if (tapResetTimerRef.current !== null) {
      window.clearTimeout(tapResetTimerRef.current);
      tapResetTimerRef.current = null;
    }

    const nextCount = tapCountRef.current + 1;
    if (nextCount >= 4) {
      tapCountRef.current = 0;
      setAdminVisible(true);
      return;
    }

    tapCountRef.current = nextCount;
    tapResetTimerRef.current = window.setTimeout(() => {
      tapCountRef.current = 0;
      tapResetTimerRef.current = null;
    }, 600);
  };

  return (
    <DrawerShell open={open} title="JU LU HOGAR" onClose={onClose} side="left">
      <div className="min-h-full flex flex-col p-5">
        <div className="space-y-6">
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 px-2 text-[#161C17]">
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
              <p className="text-xs font-bold uppercase tracking-wider">
                Categorías
              </p>
            </div>
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  onSelectCategory('all');
                  onClose();
                }}
                className={`w-full text-left px-5 min-h-11 py-2.5 rounded-2xl text-sm font-semibold leading-snug break-words transition-colors ${
                  selectedCategoryId === 'all'
                    ? 'bg-[#161C17] text-[#FBFBF7]'
                    : 'text-[#161C17] hover:bg-[#161C17]/8'
                }`}
              >
                Todos los productos
              </button>

              {categoryTree.map(({ parent, subcategories }) => {
                const isParentSelected = selectedCategoryId === parent.id;
                const hasSelectedSub = subcategories.some((sub) => sub.id === selectedCategoryId);
                const isExpanded = openParentId === parent.id;

                return (
                  <div
                    key={parent.id}
                    className={`rounded-2xl transition-colors ${
                      isExpanded || hasSelectedSub || isParentSelected ? 'bg-[#161C17]/4' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleAccordion(parent.id)}
                      aria-expanded={isExpanded}
                      className={`w-full min-w-0 text-left px-5 min-h-11 py-2.5 rounded-2xl text-sm font-semibold transition-colors flex items-center justify-between gap-3 ${
                        isParentSelected && !isExpanded
                          ? 'bg-[#161C17] text-[#FBFBF7]'
                          : hasSelectedSub || isParentSelected
                            ? 'text-[#161C17] font-bold hover:bg-[#161C17]/8'
                            : 'text-[#161C17] hover:bg-[#161C17]/8'
                      }`}
                    >
                      <span className="flex-1 min-w-0 break-words leading-snug">
                        {parent.name}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                          isExpanded ? 'rotate-180' : ''
                        } ${
                          isParentSelected && !isExpanded ? 'text-[#FBFBF7]' : 'text-[#566057]'
                        }`}
                      />
                    </button>

                    <AnimatePresence initial={false}>
                      {isExpanded && (
                        <motion.div
                          key={`cat-acc-${parent.id}`}
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                          className="overflow-hidden"
                        >
                          <div className="ml-4 mr-2 pb-2 pt-0.5 pl-3 border-l border-[#161C17]/15 space-y-1">
                            <button
                              type="button"
                              onClick={() => {
                                onSelectCategory(parent.id);
                                onClose();
                              }}
                              className={`w-full min-w-0 text-left px-3.5 min-h-9 py-2 rounded-xl text-xs font-semibold leading-snug break-words transition-colors ${
                                isParentSelected
                                  ? 'bg-[#161C17] text-[#FBFBF7]'
                                  : 'text-[#566057] hover:text-[#161C17] hover:bg-[#161C17]/8'
                              }`}
                            >
                              Ver todo
                            </button>

                            {subcategories.map((sub) => {
                              const isSubSelected = selectedCategoryId === sub.id;
                              return (
                                <button
                                  key={sub.id}
                                  type="button"
                                  onClick={() => {
                                    onSelectCategory(sub.id);
                                    onClose();
                                  }}
                                  className={`w-full min-w-0 text-left px-3.5 min-h-9 py-2 rounded-xl text-xs font-semibold leading-snug break-words transition-colors ${
                                    isSubSelected
                                      ? 'bg-[#161C17] text-[#FBFBF7]'
                                      : 'text-[#566057] hover:text-[#161C17] hover:bg-[#161C17]/8'
                                  }`}
                                >
                                  {sub.name}
                                </button>
                              );
                            })}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </div>

          {adminVisible && (
            <div className="border-t border-[#161C17]/10 pt-5">
              <Link
                to={ADMIN_PATH}
                onClick={onClose}
                className="w-full h-12 rounded-2xl border border-[#161C17]/15 bg-[#FBFBF7] text-[#161C17] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#161C17]/5 transition-colors"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Panel de administración</span>
              </Link>
            </div>
          )}
        </div>

        {!adminVisible && (
          <div
            aria-hidden="true"
            onClick={handleSecretTap}
            className="flex-1 min-h-32 w-full select-none"
            style={{ WebkitTapHighlightColor: 'transparent' }}
          />
        )}
      </div>
    </DrawerShell>
  );
}

/* ==================== PROVINCE PICKER BOTTOM SHEET ==================== */
function ProvincePickerSheet({
  open,
  selectedProvince,
  onSelect,
  onClose,
}: {
  open: boolean;
  selectedProvince: string;
  onSelect: (province: string) => void;
  onClose: () => void;
}) {
  return (
    <OptionPickerSheet
      open={open}
      onClose={onClose}
      title="Elegí tu provincia"
      variant="light"
      zIndexClass="z-[70]"
      selectedValue={selectedProvince}
      onSelect={onSelect}
      options={SHIPPING_PROVINCE_OPTIONS.map((prov) => ({ value: prov, label: prov }))}
    />
  );
}

/* ==================== CART DRAWER ==================== */
function isBranchMethod(method: ShippingMethodKey | null): boolean {
  return method === 'correoSucursal' || method === 'andreaniSucursal';
}

function isCarrierMethod(
  method: ShippingMethodKey | null
): method is Exclude<ShippingMethodKey, 'coordinar'> {
  return method !== null && method !== 'coordinar';
}

export function CartDrawer({
  open,
  onClose,
  whatsappNumber,
  shippingRates,
  correoEnabled = true,
  andreaniEnabled = true,
  priceColor,
  offerPriceColor,
}: {
  open: boolean;
  onClose: () => void;
  whatsappNumber: string;
  shippingRates?: ShippingRates;
  correoEnabled?: boolean;
  andreaniEnabled?: boolean;
  priceColor?: string;
  offerPriceColor?: string;
}) {
  const {
    cart,
    cartCount,
    cartTotal,
    appliedCouponCode,
    appliedCoupon,
    couponEvaluation,
    couponValidating,
    couponVerifyError,
    couponNotice,
    applyCoupon,
    removeCoupon,
    revalidateAppliedCoupon,
    shippingDetails,
    setShippingDetails,
    updateCartQty,
    removeFromCart,
    clearCart,
    buildOrderWhatsappUrl,
    submitOrder,
  } = useShop();
  const { user: authUser, signInWithGoogle } = useAuth();

  const resolvedCartPriceColor = getReadablePriceColor(
    normalizeHex(priceColor ?? '', DEFAULT_STORE_SETTINGS.priceColor ?? ''),
    '#FBFBF7'
  );
  const resolvedCartOfferColor = getReadablePriceColor(
    normalizeHex(offerPriceColor ?? '', DEFAULT_STORE_SETTINGS.offerPriceColor ?? ''),
    '#FBFBF7'
  );
  const resolvedCartOfferBadgeInk = getContrastTextColor(resolvedCartOfferColor);
  const resolvedFooterPriceColor = getReadablePriceColor(
    normalizeHex(priceColor ?? '', DEFAULT_STORE_SETTINGS.priceColor ?? ''),
    '#F4F5EC'
  );

  const [shippingOpen, setShippingOpen] = useState(false);
  const [shippingSettledOpen, setShippingSettledOpen] = useState(false);
  const shippingPanelRef = useRef<HTMLDivElement>(null);
  const shippingCardRef = useRef<HTMLDivElement>(null);
  const provinceBtnRef = useRef<HTMLButtonElement>(null);
  const methodGroupRef = useRef<HTMLDivElement>(null);
  const fullNameInputRef = useRef<HTMLInputElement>(null);
  const dniInputRef = useRef<HTMLInputElement>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const postalCodeInputRef = useRef<HTMLInputElement>(null);
  const cityInputRef = useRef<HTMLInputElement>(null);
  const branchInputRef = useRef<HTMLInputElement>(null);
  const addressInputRef = useRef<HTMLInputElement>(null);
  const shakeTimerRef = useRef<number | null>(null);
  const scrollTimerRef = useRef<number | null>(null);
  const [provinceSheetOpen, setProvinceSheetOpen] = useState(false);
  const [shippingFieldError, setShippingFieldError] = useState<{
    field:
      | 'province'
      | 'method'
      | 'fullName'
      | 'dni'
      | 'phone'
      | 'postalCodeRaw'
      | 'city'
      | 'branch'
      | 'address';
    message: string;
  } | null>(null);
  const [shippingShake, setShippingShake] = useState(false);

  const [couponSheetOpen, setCouponSheetOpen] = useState(false);
  const [couponInput, setCouponInput] = useState('');
  const [couponError, setCouponError] = useState('');
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponJustApplied, setCouponJustApplied] = useState<string | null>(null);
  const [publicCoupons, setPublicCoupons] = useState<Coupon[]>([]);
  const [loadingPublicCoupons, setLoadingPublicCoupons] = useState(false);
  const [publicCouponsLoaded, setPublicCouponsLoaded] = useState(false);
  const couponCloseTimerRef = useRef<number | null>(null);
  const [orderSubmitting, setOrderSubmitting] = useState(false);
  const [orderError, setOrderError] = useState<{ code?: string; message: string } | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<{
    orderId: string;
    whatsappUrl: string | null;
    items: Array<{
      key: string;
      name: string;
      size: string;
      qty: number;
      lineTotal: number;
    }>;
    subtotal: number;
    discountAmount: number;
    couponCode: string;
    shippingMethod: ShippingMethodKey | null;
    shippingCost: number;
    isQuote: boolean;
    total: number;
  } | null>(null);
  const orderSubmitLockRef = useRef(false);

  const hasUnavailableItems = cart.some((item) => item.unavailable === true);
  const cartQtyByProduct = new Map<string, number>();
  for (const item of cart) {
    cartQtyByProduct.set(
      item.productId,
      (cartQtyByProduct.get(item.productId) ?? 0) + item.qty
    );
  }
  const cartSignature = cart
    .map((item) => `${item.key}:${item.qty}:${item.price}:${item.unavailable ? '1' : '0'}`)
    .join('|');

  useEffect(() => {
    setOrderError(null);
  }, [cartSignature]);

  useEffect(() => {
    if (cart.length > 0 && confirmedOrder) {
      setConfirmedOrder(null);
    }
  }, [cart.length, confirmedOrder]);

  useEffect(() => {
    if (!open) {
      setProvinceSheetOpen(false);
      setCouponSheetOpen(false);
      setCouponJustApplied(null);
      setOrderError(null);
      setConfirmedOrder(null);
    }
  }, [open]);

  useEffect(() => {
    return () => {
      if (couponCloseTimerRef.current !== null) {
        window.clearTimeout(couponCloseTimerRef.current);
      }
      if (shakeTimerRef.current !== null) {
        window.clearTimeout(shakeTimerRef.current);
      }
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
      }
    };
  }, []);

  // Revalidate stored coupon ONLY when the cart opens or the applied code changes
  useEffect(() => {
    if (!open || !appliedCouponCode) {
      return;
    }
    void revalidateAppliedCoupon();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, appliedCouponCode]);

  // Fetch public visible coupons when opening the coupon sheet
  useEffect(() => {
    if (!couponSheetOpen) return;
    let cancelled = false;
    setCouponError('');
    setLoadingPublicCoupons(true);
    getPublicCoupons()
      .then((list) => {
        if (cancelled) return;
        setPublicCoupons(list);
        setPublicCouponsLoaded(true);
      })
      .catch(() => {
        if (cancelled) return;
        setPublicCoupons([]);
        setPublicCouponsLoaded(true);
      })
      .finally(() => {
        if (!cancelled) setLoadingPublicCoupons(false);
      });
    return () => {
      cancelled = true;
    };
  }, [couponSheetOpen]);

  useEffect(() => {
    if (!shippingOpen) {
      setShippingSettledOpen(false);
    }
  }, [shippingOpen]);

  const extractedCP = extractPostalCodeDigits(shippingDetails.postalCodeRaw);
  const hasRawCP = shippingDetails.postalCodeRaw.trim().length > 0;
  const hasValidCP = extractedCP.length === 4;

  const isProvinceSelected = (SHIPPING_PROVINCE_OPTIONS as readonly string[]).includes(
    shippingDetails.province
  );
  const selectedProvince = isProvinceSelected ? shippingDetails.province : '';
  const carrierAvailability = { correoEnabled, andreaniEnabled };
  const carrierRates = resolveCarrierRates(
    shippingRates,
    selectedProvince,
    cartCount,
    carrierAvailability
  );
  const pairCountChanged = hasShippingQtyChangedForMethod(
    shippingDetails.method,
    shippingDetails.acceptedPairCount,
    cartCount
  );

  // Keep selected shipping option and cost synced with live rates and total unit count
  useEffect(() => {
    const availability = { correoEnabled, andreaniEnabled };
    const liveCarrierRates = resolveCarrierRates(
      shippingRates,
      selectedProvince,
      cartCount,
      availability
    );
    const defaultMethod = resolveDefaultShippingMethod(
      shippingRates,
      selectedProvince,
      cartCount,
      availability
    );

    if (shippingDetails.method === null && defaultMethod === 'coordinar') {
      setShippingDetails((prev) => ({
        ...prev,
        method: 'coordinar',
        cost: 0,
        isQuote: false,
      }));
      return;
    }

    if (isCarrierMethod(shippingDetails.method)) {
      const matched = liveCarrierRates.find((r) => r.key === shippingDetails.method);
      if (!matched) {
        setShippingDetails((prev) => ({
          ...prev,
          method: defaultMethod,
          cost: 0,
          isQuote: false,
          accepted: false,
        }));
        return;
      }

      const nextIsQuote = matched.price === null;
      const nextCost = matched.price ?? 0;
      if (
        shippingDetails.cost !== nextCost ||
        Boolean(shippingDetails.isQuote) !== nextIsQuote
      ) {
        setShippingDetails((prev) => ({
          ...prev,
          cost: nextCost,
          isQuote: nextIsQuote,
          accepted: false,
        }));
      }
    }
  }, [
    shippingRates,
    correoEnabled,
    andreaniEnabled,
    selectedProvince,
    cartCount,
    shippingDetails.method,
    shippingDetails.cost,
    shippingDetails.isQuote,
    setShippingDetails,
  ]);

  const availableOptions: {
    key: ShippingMethodKey;
    label: string;
    priceLabel: string;
    cost: number;
    isQuote: boolean;
    sublabel?: string;
  }[] = carrierRates.map((rate) => {
    const isQuote = rate.price === null;
    const numericCost = rate.price ?? 0;
    return {
      key: rate.key,
      label: SHIPPING_METHOD_LABELS[rate.key],
      priceLabel: isQuote ? 'a cotizar' : formatARS(numericCost),
      cost: numericCost,
      isQuote,
    };
  });

  availableOptions.push({
    key: 'coordinar',
    label: SHIPPING_METHOD_LABELS.coordinar,
    priceLabel: '',
    cost: 0,
    isQuote: false,
    sublabel: 'Acordás el envío por WhatsApp',
  });

  const focusShippingField = (
    field:
      | 'province'
      | 'method'
      | 'fullName'
      | 'dni'
      | 'phone'
      | 'postalCodeRaw'
      | 'city'
      | 'branch'
      | 'address'
  ) => {
    const map: Record<typeof field, HTMLElement | null> = {
      province: provinceBtnRef.current,
      method: methodGroupRef.current,
      fullName: fullNameInputRef.current,
      dni: dniInputRef.current,
      phone: phoneInputRef.current,
      postalCodeRaw: postalCodeInputRef.current,
      city: cityInputRef.current,
      branch: branchInputRef.current,
      address: addressInputRef.current,
    };
    const el = map[field];
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (
      el instanceof HTMLInputElement ||
      el instanceof HTMLButtonElement
    ) {
      window.setTimeout(() => el.focus({ preventScroll: true }), 180);
    }
  };

  const triggerShippingError = (
    field:
      | 'province'
      | 'method'
      | 'fullName'
      | 'dni'
      | 'phone'
      | 'postalCodeRaw'
      | 'city'
      | 'branch'
      | 'address',
    message: string
  ) => {
    setShippingFieldError({ field, message });
    focusShippingField(field);
  };

  const clearFieldErrorIfMatches = (
    field?:
      | 'province'
      | 'method'
      | 'fullName'
      | 'dni'
      | 'phone'
      | 'postalCodeRaw'
      | 'city'
      | 'branch'
      | 'address'
  ) => {
    setShippingFieldError((prev) => {
      if (!prev) return null;
      if (!field || prev.field === field) return null;
      return prev;
    });
  };

  const handleProvinceChange = (province: string) => {
    clearFieldErrorIfMatches();
    const nextDefaultMethod = resolveDefaultShippingMethod(
      shippingRates,
      province,
      cartCount,
      { correoEnabled, andreaniEnabled }
    );
    setShippingDetails((prev) => ({
      ...prev,
      province,
      method: nextDefaultMethod,
      cost: 0,
      isQuote: false,
      accepted: false,
    }));
  };

  const handleSelectMethod = (
    key: ShippingMethodKey,
    cost: number,
    isQuote: boolean
  ) => {
    clearFieldErrorIfMatches('method');
    setShippingDetails((prev) => ({
      ...prev,
      method: key,
      cost: key === 'coordinar' || isQuote ? 0 : cost,
      isQuote: key === 'coordinar' ? false : isQuote,
      accepted: false,
    }));
  };

  const handleFieldChange = (
    field:
      | 'fullName'
      | 'dni'
      | 'phone'
      | 'postalCodeRaw'
      | 'city'
      | 'address'
      | 'branch',
    value: string
  ) => {
    clearFieldErrorIfMatches(field);
    setShippingDetails((prev) => ({
      ...prev,
      [field]: value,
      ...(field === 'postalCodeRaw'
        ? { postalCode: extractPostalCodeDigits(value) }
        : {}),
      accepted: false,
    }));
  };

  const handleAcceptShipping = () => {
    const method = shippingDetails.method;
    if (!selectedProvince) {
      triggerShippingError('province', 'Elegí tu provincia para continuar.');
      return;
    }
    if (!method) {
      triggerShippingError('method', 'Elegí una opción de envío para continuar.');
      return;
    }
    if (!shippingDetails.fullName.trim()) {
      triggerShippingError('fullName', 'Ingresá tu nombre y apellido.');
      return;
    }

    let finalCost = 0;
    let finalIsQuote = false;

    if (method !== 'coordinar') {
      const matched = carrierRates.find((r) => r.key === method);
      if (!matched) {
        triggerShippingError(
          'method',
          'Esta opción no está disponible para tu provincia o cantidad de productos.'
        );
        return;
      }
      finalIsQuote = matched.price === null;
      finalCost = matched.price ?? 0;
    }

    if (!shippingDetails.dni.trim()) {
      triggerShippingError('dni', 'Ingresá tu DNI.');
      return;
    }
    if (!shippingDetails.phone.trim()) {
      triggerShippingError('phone', 'Ingresá tu teléfono.');
      return;
    }
    if (!hasValidCP) {
      triggerShippingError(
        'postalCodeRaw',
        'Ingresá un código postal obligatorio válido (4 dígitos o CPA).'
      );
      return;
    }
    if (!shippingDetails.city.trim()) {
      triggerShippingError('city', 'Ingresá tu localidad.');
      return;
    }
    if (isBranchMethod(method)) {
      if (!shippingDetails.branch.trim()) {
        triggerShippingError('branch', 'Indicá la sucursal preferida.');
        return;
      }
    } else if (!shippingDetails.address.trim()) {
      triggerShippingError('address', 'Ingresá tu dirección.');
      return;
    }

    setShippingFieldError(null);
    setShippingDetails((prev) => ({
      ...prev,
      province: selectedProvince,
      postalCode: extractedCP,
      cost: finalCost,
      isQuote: finalIsQuote,
      accepted: true,
      acceptedPairCount: method === 'coordinar' ? undefined : cartCount,
    }));
    setShippingSettledOpen(false);
    setShippingOpen(false);
  };

  const triggerShippingNudge = () => {
    setShippingOpen(true);
    setShippingShake(false);
    if (shakeTimerRef.current !== null) {
      window.clearTimeout(shakeTimerRef.current);
    }
    if (scrollTimerRef.current !== null) {
      window.clearTimeout(scrollTimerRef.current);
    }
    window.requestAnimationFrame(() => {
      setShippingShake(true);
      shakeTimerRef.current = window.setTimeout(() => {
        setShippingShake(false);
        shakeTimerRef.current = null;
      }, 480);
    });
    scrollTimerRef.current = window.setTimeout(() => {
      shippingCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      scrollTimerRef.current = null;
    }, 90);
  };

  const shippingFormComplete = (() => {
    const method = shippingDetails.method;
    if (!selectedProvince || !method || !shippingDetails.fullName.trim()) {
      return false;
    }
    if (method !== 'coordinar') {
      const matched = carrierRates.find((r) => r.key === method);
      if (!matched) return false;
    }
    if (
      !shippingDetails.dni.trim() ||
      !shippingDetails.phone.trim() ||
      !hasValidCP ||
      !shippingDetails.city.trim()
    ) {
      return false;
    }
    return isBranchMethod(method)
      ? Boolean(shippingDetails.branch.trim())
      : Boolean(shippingDetails.address.trim());
  })();

  const shippingAccepted =
    shippingDetails.accepted &&
    shippingDetails.method !== null &&
    !pairCountChanged;
  const shippingIsQuote = shippingAccepted && shippingDetails.isQuote === true;
  const shippingCostForTotal =
    shippingAccepted &&
    shippingDetails.method !== 'coordinar' &&
    !shippingIsQuote
      ? shippingDetails.cost
      : 0;
  const hasValidCoupon =
    Boolean(appliedCoupon) &&
    couponEvaluation.valid &&
    couponEvaluation.discountAmount > 0;
  const couponDiscountAmount = hasValidCoupon ? couponEvaluation.discountAmount : 0;
  const discountedSubtotal = Math.max(0, cartTotal - couponDiscountAmount);
  const finalTotal = discountedSubtotal + shippingCostForTotal;
  const hasWhatsappNumber = whatsappNumber.replace(/\D/g, '').length > 0;
  const orderUrl = shippingAccepted ? buildOrderWhatsappUrl(whatsappNumber) : null;

  const triggerCouponAppliedFeedback = (code: string) => {
    setCouponError('');
    setCouponInput('');
    setCouponJustApplied(code);
    if (couponCloseTimerRef.current !== null) {
      window.clearTimeout(couponCloseTimerRef.current);
    }
    couponCloseTimerRef.current = window.setTimeout(() => {
      setCouponJustApplied(null);
      setCouponSheetOpen(false);
      couponCloseTimerRef.current = null;
    }, 680);
  };

  const handleApplyCouponCandidate = (coupon: Coupon) => {
    const evalResult = evaluateCoupon(coupon, cart);
    if (!evalResult.valid) {
      setCouponError(evalResult.reason ?? 'Este cupón no aplica a tu carrito.');
      return;
    }
    applyCoupon(coupon);
    triggerCouponAppliedFeedback(coupon.code);
  };

  const handleSubmitCouponCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeCouponCode(couponInput);
    if (!isValidCouponCode(normalized)) {
      setCouponError('Ingresá un código válido (3 a 20 letras o números).');
      return;
    }
    setCouponBusy(true);
    setCouponError('');
    try {
      const found = await getCouponByCode(normalized);
      if (!found) {
        setCouponError('Cupón no encontrado o inactivo.');
        return;
      }
      handleApplyCouponCandidate(found);
    } catch {
      setCouponError('No pudimos validar el cupón. Intentá de nuevo.');
    } finally {
      setCouponBusy(false);
    }
  };

  const handleRemoveCoupon = () => {
    removeCoupon();
    setCouponError('');
  };

  const couponStatusText = couponValidating
    ? 'Verificando cupón...'
    : couponVerifyError
    ? couponVerifyError
    : hasValidCoupon && appliedCoupon
    ? `-${formatARS(couponDiscountAmount)}`
    : appliedCouponCode
    ? couponEvaluation.reason ?? 'Cupón no aplicable'
    : couponNotice ?? '';

  const inputClassName =
    'w-full h-10 px-3 rounded-xl bg-[#F4F5EC] border border-[#161C17]/12 text-sm text-[#161C17] placeholder:text-[#566057]/70 focus:outline-none focus:border-[#161C17]/40 transition-colors';
  const inputErrorClassName =
    'w-full h-10 px-3 rounded-xl bg-[#F4F5EC] border-2 border-red-600 text-sm text-[#161C17] placeholder:text-[#566057]/70 focus:outline-none focus:border-red-600 transition-colors';
  const getInputClass = (
    field:
      | 'province'
      | 'fullName'
      | 'dni'
      | 'phone'
      | 'postalCodeRaw'
      | 'city'
      | 'branch'
      | 'address'
  ) => (shippingFieldError?.field === field ? inputErrorClassName : inputClassName);

  const isVerifiedSignedIn = Boolean(authUser && authUser.emailVerified);

  const handleGoogleSignIn = async () => {
    if (authBusy) return;
    setAuthBusy(true);
    setOrderError(null);
    try {
      await signInWithGoogle();
    } catch {
      setOrderError({
        code: 'auth-error',
        message: 'No pudimos iniciar sesión con Google. Intentá nuevamente.',
      });
    } finally {
      setAuthBusy(false);
    }
  };

  const handleConfirmAndSendWhatsapp = async () => {
    if (orderSubmitLockRef.current || orderSubmitting) return;
    if (!isVerifiedSignedIn) {
      setOrderError({
        code: 'unauthenticated',
        message: 'Iniciá sesión con Google antes de enviar tu pedido.',
      });
      return;
    }
    if (hasUnavailableItems || cart.length === 0) return;

    orderSubmitLockRef.current = true;
    setOrderSubmitting(true);
    setOrderError(null);
    try {
      const result = await submitOrder({ shipping: shippingDetails });
      if ('error' in result) {
        setOrderError({
          code: result.code,
          message: result.error,
        });
        return;
      }

      const summarySubtotal = cart.reduce(
        (acc, item) => acc + Math.round(item.price) * item.qty,
        0
      );
      const summaryDiscount =
        appliedCoupon && couponEvaluation.valid && couponEvaluation.discountAmount > 0
          ? Math.min(summarySubtotal, Math.round(couponEvaluation.discountAmount))
          : 0;
      const summaryCouponCode =
        summaryDiscount > 0 && appliedCoupon ? appliedCoupon.code : '';
      const summaryIsQuote = shippingDetails.isQuote === true;
      const summaryShippingCost = summaryIsQuote
        ? 0
        : Math.max(0, Math.round(shippingDetails.cost));
      const summaryTotal = Math.max(
        0,
        summarySubtotal - summaryDiscount + summaryShippingCost
      );
      const summaryItems = cart.map((item) => ({
        key: item.key,
        name: item.name,
        size: item.size,
        qty: item.qty,
        lineTotal: Math.round(item.price) * item.qty,
      }));

      const finalUrl = buildOrderWhatsappUrl(
        whatsappNumber,
        shippingDetails,
        result.orderId
      );
      setConfirmedOrder({
        orderId: result.orderId,
        whatsappUrl: finalUrl,
        items: summaryItems,
        subtotal: summarySubtotal,
        discountAmount: summaryDiscount,
        couponCode: summaryCouponCode,
        shippingMethod: shippingDetails.method,
        shippingCost: summaryShippingCost,
        isQuote: summaryIsQuote,
        total: summaryTotal,
      });
      clearCart();
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
          ? (err as { code: string }).code
          : 'unknown-error';
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Ocurrió un error al registrar tu pedido. Tu carrito se conservó.';
      setOrderError({ code, message });
    } finally {
      orderSubmitLockRef.current = false;
      setOrderSubmitting(false);
    }
  };

  return (
    <DrawerShell open={open} title="Tu carrito" onClose={onClose} side="right">
      {confirmedOrder ? (
        <div className="min-h-full flex flex-col justify-between px-5 py-7 space-y-5">
          <div className="space-y-4">
            <div className="text-center space-y-2.5">
              <div className="w-12 h-12 mx-auto rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-sm">
                <Check className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#566057] tabular-nums">
                  Pedido #{confirmedOrder.orderId.slice(0, 8).toUpperCase()}
                </p>
                <p className="font-display text-lg font-bold text-[#161C17] leading-snug">
                  Tu pedido está Pendiente de confirmación
                </p>
                <p className="text-xs text-[#566057] leading-relaxed">
                  Guardamos tu pedido en tu cuenta. Te avisaremos acá cuando sea confirmado o despachado.
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-[#FBFBF7] border border-[#161C17]/10 p-4 space-y-3 text-left">
              <p className="text-xs font-bold uppercase tracking-wider text-[#566057]">
                Resumen del pedido
              </p>
              <ul className="space-y-1.5 text-xs text-[#161C17] border-b border-[#161C17]/8 pb-2.5">
                {confirmedOrder.items.map((item) => (
                  <li key={item.key} className="flex items-start justify-between gap-2">
                    <span className="min-w-0">
                      <span className="font-medium">{item.qty}× {item.name}</span>
                      {item.size && item.size !== 'Único' && (
                        <span className="text-[#566057]"> ({item.size})</span>
                      )}
                    </span>
                    <span className="font-semibold tabular-nums shrink-0">
                      {formatARS(item.lineTotal)}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="space-y-1 text-xs text-[#566057]">
                <div className="flex justify-between gap-2">
                  <span>Subtotal</span>
                  <span className="tabular-nums text-[#161C17]">
                    {formatARS(confirmedOrder.subtotal)}
                  </span>
                </div>
                {confirmedOrder.discountAmount > 0 && (
                  <div className="flex justify-between gap-2 text-emerald-700 font-medium">
                    <span>Cupón {confirmedOrder.couponCode}</span>
                    <span className="tabular-nums">-{formatARS(confirmedOrder.discountAmount)}</span>
                  </div>
                )}
                {confirmedOrder.shippingMethod && (
                  <div className="flex justify-between gap-2">
                    <span className="truncate">
                      {SHIPPING_METHOD_LABELS[confirmedOrder.shippingMethod]}
                    </span>
                    <span className="tabular-nums shrink-0 text-[#161C17]">
                      {confirmedOrder.shippingMethod === 'coordinar'
                        ? 'A convenir'
                        : confirmedOrder.isQuote
                          ? 'A cotizar'
                          : formatARS(confirmedOrder.shippingCost)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2 pt-1.5 border-t border-[#161C17]/8 text-sm font-bold text-[#161C17]">
                  <span>Total</span>
                  <span className="tabular-nums">{formatARS(confirmedOrder.total)}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="w-full space-y-2.5">
            {confirmedOrder.whatsappUrl && (
              <a
                href={confirmedOrder.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-12 rounded-full bg-[#128C4A] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:brightness-95 transition-all"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Abrir WhatsApp</span>
              </a>
            )}
            <Link
              to={`/mis-pedidos?order=${encodeURIComponent(confirmedOrder.orderId)}`}
              onClick={onClose}
              className="w-full h-12 rounded-full bg-[#161C17]/8 text-[#161C17] text-sm font-semibold inline-flex items-center justify-center hover:bg-[#161C17]/14 transition-colors"
            >
              Ver mi pedido
            </Link>
          </div>
        </div>
      ) : cart.length === 0 ? (
        <div className="h-full flex flex-col items-center justify-center px-6 py-16 text-center space-y-3">
          <ShoppingBag className="w-9 h-9 text-[#566057]/55 stroke-[1.5]" />
          <p className="font-display text-lg font-bold text-[#161C17]">
            Tu carrito está vacío
          </p>
          <p className="text-sm text-[#566057]">
            Sumá productos para armar tu pedido.
          </p>
        </div>
      ) : (
        <div className="flex flex-col min-h-full">
          <div className="flex-1 p-4 space-y-3">
            {cart.map((item) => {
              const itemUnavailable = item.unavailable === true;
              return (
              <div
                key={item.key}
                className={`rounded-2xl bg-[#FBFBF7] border p-3 flex gap-3 items-center shadow-xs ${
                  itemUnavailable ? 'border-red-300/70' : 'border-[#161C17]/8'
                }`}
              >
                <Link
                  to={`/producto/${encodeURIComponent(item.slug)}`}
                  onClick={onClose}
                  className={`w-18 h-16 rounded-xl bg-[#F4F5EC] flex items-center justify-center p-1.5 shrink-0 ${
                    itemUnavailable ? 'opacity-50' : ''
                  }`}
                >
                  <ImageWithFallback
                    src={item.imageUrl}
                    alt={item.name}
                    themeColor={item.themeColor}
                    variant="transparent"
                    shadow="sm"
                    defaultWidth={240}
                    className="w-full h-full flex items-center justify-center"
                    imgClassName="w-full h-full object-contain"
                  />
                </Link>

                <div className="flex-1 min-w-0 space-y-1">
                  <div className={itemUnavailable ? 'opacity-50 space-y-1' : 'space-y-1'}>
                    <Link
                      to={`/producto/${encodeURIComponent(item.slug)}`}
                      onClick={onClose}
                      className="font-display text-sm font-bold text-[#161C17] leading-tight line-clamp-1 hover:underline"
                    >
                      {item.name}
                    </Link>
                    {item.size && item.size !== 'Único' && (
                      <span className="inline-block text-[11px] font-medium text-[#465449] bg-[#E8EFEA] px-2 py-0.5 rounded-md w-fit">
                        Color: {item.size}
                      </span>
                    )}
                    <p className="text-xs text-[#566057] tabular-nums flex items-center flex-wrap gap-x-1.5">
                      {(() => {
                        const itemHasDiscount = Boolean(
                          (item.originalPrice && item.originalPrice > item.price) ||
                            (item.discountPercent && item.discountPercent > 0)
                        );
                        return (
                          <span
                            className="font-semibold"
                            style={{
                              color: itemHasDiscount
                                ? resolvedCartOfferColor
                                : resolvedCartPriceColor,
                            }}
                          >
                            {formatARS(item.price)}
                          </span>
                        );
                      })()}
                      {item.originalPrice && item.originalPrice > item.price && (
                        <span className="line-through opacity-70">{formatARS(item.originalPrice)}</span>
                      )}
                      {item.discountPercent && item.discountPercent > 0 && (
                        <span
                          className="text-[10px] font-bold px-1.5 py-0.5 rounded-full"
                          style={{
                            backgroundColor: resolvedCartOfferColor,
                            color: resolvedCartOfferBadgeInk,
                          }}
                        >
                          -{item.discountPercent}%
                        </span>
                      )}
                    </p>
                  </div>
                  {itemUnavailable && (
                    <p className="text-[11px] font-semibold text-red-700 whitespace-nowrap">
                      No disponible · Quitalo para continuar
                    </p>
                  )}
                  <div className="flex items-center justify-between pt-1">
                    <div
                      className={`inline-flex items-center gap-1 rounded-full bg-[#F4F5EC] border border-[#161C17]/10 p-0.5 ${
                        itemUnavailable ? 'opacity-40' : ''
                      }`}
                    >
                      <button
                        type="button"
                        disabled={itemUnavailable}
                        onClick={() => updateCartQty(item.key, -1)}
                        aria-label="Quitar uno"
                        className="w-7 h-7 rounded-full flex items-center justify-center text-[#161C17] hover:bg-[#161C17]/10 disabled:cursor-not-allowed"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="min-w-[24px] text-center text-xs font-bold tabular-nums text-[#161C17]">
                        {item.qty}
                      </span>
                      <button
                        type="button"
                        disabled={
                          itemUnavailable ||
                          (item.maxStock !== null &&
                            (item.size && item.size !== 'Único'
                              ? item.qty
                              : (cartQtyByProduct.get(item.productId) ?? item.qty)) >= item.maxStock)
                        }
                        onClick={() => updateCartQty(item.key, 1)}
                        aria-label="Sumar uno"
                        className="w-7 h-7 rounded-full flex items-center justify-center text-[#161C17] hover:bg-[#161C17]/10 disabled:opacity-35 disabled:cursor-not-allowed"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => removeFromCart(item.key)}
                      aria-label="Eliminar del carrito"
                      className={`w-8 h-8 rounded-full flex items-center justify-center ${
                        itemUnavailable
                          ? 'text-red-700 bg-red-100 hover:bg-red-200'
                          : 'text-[#566057] hover:text-red-700 hover:bg-red-100'
                      }`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
              );
            })}
          </div>

          <div className="bg-[#F4F5EC] border-t border-[#161C17]/10 p-4 space-y-3">
            {/* Shipping accordion above Total */}
            <motion.div
              ref={shippingCardRef}
              animate={shippingShake ? { x: [0, -7, 7, -4, 4, 0] } : { x: 0 }}
              transition={{ duration: 0.42, ease: 'easeInOut' }}
              className={`rounded-2xl transition-colors ${
                shippingAccepted
                  ? 'bg-[#FBFBF7] border border-[#161C17]/10'
                  : 'bg-[#FFFBEB] border-2 border-[#D97706]'
              } ${
                shippingOpen && shippingSettledOpen ? 'overflow-visible' : 'overflow-hidden'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setShippingFieldError(null);
                  setShippingOpen((prev) => {
                    if (prev) setShippingSettledOpen(false);
                    return !prev;
                  });
                }}
                aria-expanded={shippingOpen}
                className={`w-full px-4 py-3 flex items-center justify-between gap-2 text-left transition-colors ${
                  shippingAccepted
                    ? 'hover:bg-[#161C17]/[0.03]'
                    : 'bg-[#FEF3C7]/70 hover:bg-[#FEF3C7]'
                } ${shippingOpen ? 'rounded-t-[14px]' : 'rounded-[14px]'}`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Truck
                    className={`w-4 h-4 shrink-0 ${
                      shippingAccepted ? 'text-[#161C17]' : 'text-[#B45309]'
                    }`}
                  />
                  <span className="text-sm font-bold text-[#161C17] truncate">
                    Detalles del envío
                  </span>
                </span>
                <span className="flex items-center gap-2 shrink-0">
                  {shippingAccepted && !shippingOpen ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                      <Check className="w-3.5 h-3.5" />
                      Listo
                    </span>
                  ) : !shippingAccepted ? (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#D97706] text-white text-[11px] font-bold whitespace-nowrap">
                      {pairCountChanged ? 'Revisá y aceptá' : 'Falta completar'}
                    </span>
                  ) : null}
                  <motion.span
                    animate={{ rotate: shippingOpen ? 180 : 0 }}
                    transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                    className={`inline-flex items-center justify-center ${
                      shippingAccepted ? 'text-[#566057]' : 'text-[#B45309]'
                    }`}
                  >
                    <ChevronDown className="w-4 h-4" />
                  </motion.span>
                </span>
              </button>

              {shippingAccepted && !shippingOpen && shippingDetails.method && (
                <div className="px-4 pb-3 pt-0.5 border-t border-[#161C17]/8 text-xs text-[#39423A] space-y-1">
                  {shippingDetails.method === 'coordinar' ? (
                    <div className="pt-2 space-y-0.5">
                      <p className="font-semibold text-[#161C17] truncate">
                        {SHIPPING_METHOD_LABELS.coordinar}
                      </p>
                      <p className="text-[#566057]">Acordás el envío por WhatsApp</p>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 pt-2">
                      <span className="font-semibold text-[#161C17] truncate">
                        {SHIPPING_METHOD_LABELS[shippingDetails.method]}
                      </span>
                      <span className="font-bold tabular-nums text-[#161C17] shrink-0">
                        {shippingIsQuote
                          ? 'a cotizar'
                          : formatARS(shippingDetails.cost)}
                      </span>
                    </div>
                  )}
                  <p className="text-[#566057] truncate">
                    {shippingDetails.fullName}
                    {shippingDetails.province ? ` · ${shippingDetails.province}` : ''}
                    {shippingDetails.postalCode
                      ? ` · CP ${shippingDetails.postalCode}`
                      : ''}
                  </p>
                  <p className="text-[#566057] truncate">
                    {isBranchMethod(shippingDetails.method)
                      ? `Sucursal: ${shippingDetails.branch}`
                      : shippingDetails.address}
                    {shippingDetails.city ? ` · ${shippingDetails.city}` : ''}
                  </p>
                  {(shippingDetails.dni || shippingDetails.phone) && (
                    <p className="text-[#566057] truncate">
                      {shippingDetails.dni ? `DNI ${shippingDetails.dni}` : ''}
                      {shippingDetails.dni && shippingDetails.phone ? ' · ' : ''}
                      {shippingDetails.phone ? `Tel ${shippingDetails.phone}` : ''}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => setShippingOpen(true)}
                    className="text-[11px] font-bold text-[#161C17] underline underline-offset-2 pt-0.5"
                  >
                    Editar envío
                  </button>
                </div>
              )}

              <AnimatePresence initial={false}>
                {shippingOpen && (
                  <motion.div
                    ref={shippingPanelRef}
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                    onAnimationStart={(definition) => {
                      const isExit =
                        typeof definition === 'object' &&
                        definition !== null &&
                        'height' in definition &&
                        (definition as { height?: unknown }).height === 0;
                      if (isExit) {
                        setShippingSettledOpen(false);
                      }
                    }}
                    onAnimationComplete={(definition) => {
                      const isEnter =
                        shippingOpen &&
                        typeof definition === 'object' &&
                        definition !== null &&
                        'height' in definition &&
                        (definition as { height?: unknown }).height === 'auto';
                      if (isEnter) {
                        setShippingSettledOpen(true);
                        if (shippingPanelRef.current) {
                          shippingPanelRef.current.style.height = 'auto';
                        }
                      }
                    }}
                    className={`border-t border-[#161C17]/8 ${
                      shippingOpen && shippingSettledOpen ? 'overflow-visible' : 'overflow-hidden'
                    }`}
                  >
                    <div className="p-4 space-y-3 bg-[#FBFBF7]">
                      <div className="space-y-1">
                        <span className="block text-xs font-semibold text-[#161C17]">
                          Provincia
                        </span>
                        <button
                          ref={provinceBtnRef}
                          id="cart-shipping-province"
                          type="button"
                          onClick={() => setProvinceSheetOpen(true)}
                          aria-haspopup="dialog"
                          aria-expanded={provinceSheetOpen}
                          className={`${getInputClass('province')} flex items-center justify-between gap-2 text-left`}
                        >
                          <span
                            className={
                              selectedProvince
                                ? 'text-[#161C17] truncate'
                                : 'text-[#566057]/75 truncate'
                            }
                          >
                            {selectedProvince || 'Elegí tu provincia'}
                          </span>
                          <ChevronDown className="w-4 h-4 text-[#566057] shrink-0" />
                        </button>
                        {shippingFieldError?.field === 'province' && (
                          <p className="text-[11px] font-medium text-red-700">
                            {shippingFieldError.message}
                          </p>
                        )}
                        {selectedProvince === 'Otra' && (correoEnabled || andreaniEnabled) && (
                          <p className="text-[11px] text-amber-700">
                            Para esta provincia solo está disponible envío a coordinar.
                          </p>
                        )}
                        {selectedProvince &&
                          selectedProvince !== 'Otra' &&
                          cartCount >= 3 &&
                          (correoEnabled || andreaniEnabled) && (
                            <p className="text-[11px] text-amber-700">
                              Para 3 unidades o más ({cartCount} en tu carrito) solo está disponible envío a coordinar.
                            </p>
                          )}
                        {pairCountChanged && (
                          <p className="text-[11px] text-amber-700">
                            Cambió la cantidad ({cartCount}). Revisá el costo y aceptá de nuevo.
                          </p>
                        )}
                      </div>

                      <div
                        ref={methodGroupRef}
                        tabIndex={-1}
                        className={`space-y-2 rounded-xl transition-colors focus:outline-none ${
                          shippingFieldError?.field === 'method'
                            ? 'p-2 -mx-2 border-2 border-red-600'
                            : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[#161C17]">
                            Opciones de envío
                          </p>
                          <span className="text-[11px] text-[#566057] tabular-nums">
                            {cartCount} {cartCount === 1 ? 'unidad' : 'unidades'}
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          {availableOptions.map((option) => {
                            const selected = shippingDetails.method === option.key;
                            return (
                              <button
                                key={option.key}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                onClick={() =>
                                  handleSelectMethod(option.key, option.cost, option.isQuote)
                                }
                                className={`w-full px-3 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2.5 transition-colors ${
                                  selected
                                    ? 'bg-[#161C17] border-[#161C17] text-[#FBFBF7]'
                                    : 'bg-[#F4F5EC] border-[#161C17]/12 text-[#161C17] hover:border-[#161C17]/30'
                                }`}
                              >
                                <span className="flex items-center gap-2.5 min-w-0">
                                  <span
                                    className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                                      selected
                                        ? 'border-[#FBFBF7]'
                                        : 'border-[#161C17]/35'
                                    }`}
                                  >
                                    {selected && (
                                      <span className="w-2 h-2 rounded-full bg-[#FBFBF7]" />
                                    )}
                                  </span>
                                  <span className="min-w-0">
                                    <span className="block text-xs font-semibold leading-tight">
                                      {option.label}
                                    </span>
                                    {option.sublabel && (
                                      <span
                                        className={`block text-[11px] ${
                                          selected ? 'text-[#FBFBF7]/75' : 'text-[#566057]'
                                        }`}
                                      >
                                        {option.sublabel}
                                      </span>
                                    )}
                                  </span>
                                </span>
                                {option.priceLabel && (
                                  <span className="text-xs font-bold tabular-nums shrink-0">
                                    {option.priceLabel}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                        {shippingFieldError?.field === 'method' && (
                          <p className="text-[11px] font-medium text-red-700">
                            {shippingFieldError.message}
                          </p>
                        )}
                        {shippingDetails.method !== 'coordinar' && carrierRates.length > 0 && (
                          <p className="text-[11px] text-[#566057]">
                            Costo de envío estimado, se confirma por WhatsApp
                          </p>
                        )}
                      </div>

                      {shippingDetails.method && (
                        <div className="space-y-2 pt-1">
                          <p className="text-xs font-semibold text-[#161C17]">
                            Datos de entrega
                          </p>
                          <div>
                            <input
                              ref={fullNameInputRef}
                              type="text"
                              value={shippingDetails.fullName}
                              onChange={(e) => handleFieldChange('fullName', e.target.value)}
                              placeholder="Nombre y apellido"
                              aria-invalid={shippingFieldError?.field === 'fullName'}
                              className={getInputClass('fullName')}
                            />
                            {shippingFieldError?.field === 'fullName' && (
                              <p className="text-[11px] font-medium text-red-700 mt-1">
                                {shippingFieldError.message}
                              </p>
                            )}
                          </div>

                          <div className="grid grid-cols-2 gap-2 items-start">
                            <div>
                              <input
                                ref={dniInputRef}
                                type="text"
                                inputMode="numeric"
                                value={shippingDetails.dni}
                                onChange={(e) => handleFieldChange('dni', e.target.value)}
                                placeholder="DNI"
                                aria-invalid={shippingFieldError?.field === 'dni'}
                                className={getInputClass('dni')}
                              />
                              {shippingFieldError?.field === 'dni' && (
                                <p className="text-[11px] font-medium text-red-700 mt-1">
                                  {shippingFieldError.message}
                                </p>
                              )}
                            </div>
                            <div>
                              <input
                                ref={phoneInputRef}
                                type="tel"
                                value={shippingDetails.phone}
                                onChange={(e) => handleFieldChange('phone', e.target.value)}
                                placeholder="Teléfono"
                                aria-invalid={shippingFieldError?.field === 'phone'}
                                className={getInputClass('phone')}
                              />
                              {shippingFieldError?.field === 'phone' && (
                                <p className="text-[11px] font-medium text-red-700 mt-1">
                                  {shippingFieldError.message}
                                </p>
                              )}
                            </div>
                          </div>
                          <div>
                            <input
                              ref={postalCodeInputRef}
                              type="text"
                              value={shippingDetails.postalCodeRaw}
                              onChange={(e) =>
                                handleFieldChange('postalCodeRaw', e.target.value)
                              }
                              placeholder="Código postal"
                              maxLength={12}
                              aria-invalid={shippingFieldError?.field === 'postalCodeRaw'}
                              className={getInputClass('postalCodeRaw')}
                            />
                            {shippingFieldError?.field === 'postalCodeRaw' ? (
                              <p className="text-[11px] font-medium text-red-700 mt-1">
                                {shippingFieldError.message}
                              </p>
                            ) : (
                              hasRawCP &&
                              !hasValidCP && (
                                <p className="text-[11px] text-[#566057] mt-1">
                                  Ingresá 4 dígitos (ej: 3300) o un CPA válido (ej: N3300ABC).
                                </p>
                              )
                            )}
                          </div>
                          <div>
                            <input
                              ref={cityInputRef}
                              type="text"
                              value={shippingDetails.city}
                              onChange={(e) => handleFieldChange('city', e.target.value)}
                              placeholder="Localidad"
                              aria-invalid={shippingFieldError?.field === 'city'}
                              className={getInputClass('city')}
                            />
                            {shippingFieldError?.field === 'city' && (
                              <p className="text-[11px] font-medium text-red-700 mt-1">
                                {shippingFieldError.message}
                              </p>
                            )}
                          </div>
                          {isBranchMethod(shippingDetails.method) ? (
                            <div>
                              <input
                                ref={branchInputRef}
                                type="text"
                                value={shippingDetails.branch}
                                onChange={(e) =>
                                  handleFieldChange('branch', e.target.value)
                                }
                                placeholder="Sucursal preferida"
                                aria-invalid={shippingFieldError?.field === 'branch'}
                                className={getInputClass('branch')}
                              />
                              {shippingFieldError?.field === 'branch' && (
                                <p className="text-[11px] font-medium text-red-700 mt-1">
                                  {shippingFieldError.message}
                                </p>
                              )}
                            </div>
                          ) : (
                            <div>
                              <input
                                ref={addressInputRef}
                                type="text"
                                value={shippingDetails.address}
                                onChange={(e) =>
                                  handleFieldChange('address', e.target.value)
                                }
                                placeholder="Dirección (calle, número, piso/depto)"
                                aria-invalid={shippingFieldError?.field === 'address'}
                                className={getInputClass('address')}
                              />
                              {shippingFieldError?.field === 'address' && (
                                <p className="text-[11px] font-medium text-red-700 mt-1">
                                  {shippingFieldError.message}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={handleAcceptShipping}
                        className="w-full h-10 rounded-full bg-[#161C17] text-[#FBFBF7] text-xs font-bold hover:opacity-92 transition-opacity"
                      >
                        Aceptar
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>

            {/* Coupon row */}
            <div className="rounded-2xl border border-[#161C17]/12 bg-[#FBFBF7] px-3.5 py-2.5 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setCouponSheetOpen(true)}
                className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left hover:opacity-85 transition-opacity"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <Ticket
                    className={`w-4 h-4 shrink-0 ${
                      hasValidCoupon ? 'text-emerald-700' : 'text-[#566057]'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs font-semibold text-[#161C17] shrink-0">
                        Cupón
                      </span>
                      {appliedCouponCode && (
                        <span
                          className={`text-[10px] font-mono font-bold uppercase px-1.5 py-0.5 rounded-md truncate ${
                            hasValidCoupon
                              ? 'bg-emerald-100 text-emerald-800'
                              : couponVerifyError
                              ? 'bg-red-100 text-red-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {appliedCouponCode}
                        </span>
                      )}
                    </div>
                    {(appliedCouponCode || couponNotice) && (
                      <p
                        className={`text-[11px] font-medium truncate inline-flex items-center gap-1 ${
                          hasValidCoupon
                            ? 'text-emerald-700'
                            : couponValidating
                            ? 'text-[#566057]'
                            : couponVerifyError
                            ? 'text-red-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {couponValidating && (
                          <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                        )}
                        <span className="truncate">{couponStatusText}</span>
                      </p>
                    )}
                  </div>
                </div>

                {!appliedCouponCode && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#566057] shrink-0">
                    <span>Ingresar</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                )}
              </button>

              {appliedCouponCode && couponVerifyError && !couponValidating && (
                <button
                  type="button"
                  onClick={() => void revalidateAppliedCoupon({ force: true })}
                  className="h-7 px-2.5 rounded-full bg-[#161C17] text-[#FBFBF7] text-[11px] font-semibold hover:opacity-90 shrink-0 transition-opacity"
                >
                  Reintentar
                </button>
              )}

              {appliedCouponCode ? (
                <button
                  type="button"
                  onClick={handleRemoveCoupon}
                  aria-label="Quitar cupón"
                  className="w-7 h-7 rounded-full border border-[#161C17]/12 flex items-center justify-center text-[#566057] hover:text-[#161C17] hover:bg-[#F4F5EC] shrink-0 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : null}
            </div>

            {/* Footer totals */}
            <div className="space-y-1.5 px-1">
              <div className="flex items-center justify-between text-xs text-[#566057]">
                <span>Subtotal</span>
                <span
                  className="font-semibold tabular-nums"
                  style={{ color: resolvedFooterPriceColor }}
                >
                  {formatARS(cartTotal)}
                </span>
              </div>
              {hasValidCoupon && appliedCoupon && (
                <div className="flex items-center justify-between text-xs font-semibold text-emerald-700">
                  <span className="truncate pr-2">Cupón {appliedCoupon.code}</span>
                  <span className="tabular-nums shrink-0">
                    -{formatARS(couponDiscountAmount)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2 text-xs text-[#566057]">
                <span className="shrink-0">Envío</span>
                <span className="font-semibold tabular-nums text-[#161C17] text-right">
                  {!shippingAccepted
                    ? 'Sin definir'
                    : shippingDetails.method === 'coordinar'
                    ? 'Acordás el envío por WhatsApp'
                    : shippingIsQuote
                    ? 'a cotizar'
                    : formatARS(shippingDetails.cost)}
                </span>
              </div>
              <div className="flex items-center justify-between pt-1.5 border-t border-[#161C17]/10">
                <span className="text-sm font-semibold text-[#161C17]">Total</span>
                <span
                  className="font-display text-2xl font-bold tabular-nums"
                  style={{ color: resolvedFooterPriceColor }}
                >
                  {formatARS(finalTotal)}
                </span>
              </div>
            </div>

            {!hasWhatsappNumber ? (
              <div className="w-full h-12 rounded-full border border-[#161C17]/15 bg-[#FBFBF7] text-xs font-medium text-[#566057] flex items-center justify-center">
                Número de WhatsApp no configurado
              </div>
            ) : (
              <div className="space-y-2.5">
                {couponValidating || hasUnavailableItems ? (
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      disabled
                      className="w-full h-13 rounded-full bg-[#161C17]/20 text-[#566057] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-not-allowed"
                    >
                      {couponValidating ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <MessageCircle className="w-4 h-4" />
                      )}
                      <span>
                        {couponValidating
                          ? 'Verificando cupón...'
                          : 'Enviar por WhatsApp'}
                      </span>
                    </button>
                    {!couponValidating && hasUnavailableItems && (
                      <p className="w-full text-center text-[11px] font-semibold text-red-700">
                        Quitá los productos no disponibles para enviar el pedido.
                      </p>
                    )}
                  </div>
                ) : !shippingAccepted ? (
                  <button
                    type="button"
                    onClick={triggerShippingNudge}
                    className="w-full h-13 rounded-full bg-[#161C17] text-[#FBFBF7] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-92 active:scale-[0.99] transition-all"
                  >
                    <Truck className="w-4 h-4" />
                    <span>
                      {shippingFormComplete ? 'Confirmar envío' : 'Completar envío'}
                    </span>
                  </button>
                ) : !isVerifiedSignedIn ? (
                  <div className="w-full space-y-2">
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={() => void handleGoogleSignIn()}
                      className="w-full h-13 rounded-full bg-[#161C17] text-[#FBFBF7] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-92 active:scale-[0.99] transition-all disabled:opacity-60"
                    >
                      {authBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-4 h-4" />
                      )}
                      <span>Ingresar con Google para enviar</span>
                    </button>
                    <p className="text-[11px] text-center text-[#566057]">
                      Necesitás iniciar sesión con Google para guardar el pedido y enviarlo por WhatsApp.
                    </p>
                    {orderError && (
                      <div
                        role="alert"
                        className="rounded-2xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-left space-y-1.5"
                      >
                        {orderError.code && (
                          <p className="text-[11px] font-mono font-bold text-red-900">
                            Código: {orderError.code}
                          </p>
                        )}
                        <p className="text-xs font-medium text-red-800 break-words">
                          {orderError.message}
                        </p>
                      </div>
                    )}
                  </div>
                ) : orderUrl ? (
                  <div className="w-full space-y-2">
                    <button
                      type="button"
                      disabled={orderSubmitting}
                      onClick={() => void handleConfirmAndSendWhatsapp()}
                      className="w-full h-13 rounded-full bg-[#128C4A] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:brightness-95 active:scale-[0.99] transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {orderSubmitting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <MessageCircle className="w-4 h-4" />
                      )}
                      <span>
                        {orderSubmitting
                          ? 'Registrando pedido...'
                          : 'Enviar por WhatsApp'}
                      </span>
                    </button>
                    {orderError && (
                      <div
                        role="alert"
                        className="rounded-2xl border border-red-300 bg-red-50 px-3.5 py-3 text-left space-y-2"
                      >
                        <div className="space-y-0.5">
                          {orderError.code && (
                            <p className="text-[11px] font-mono font-bold text-red-900">
                              Código: {orderError.code}
                            </p>
                          )}
                          <p className="text-xs font-medium text-red-800 break-words">
                            {orderError.message}
                          </p>
                        </div>
                        <a
                          href={orderUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full h-10 rounded-full border border-[#128C4A]/35 bg-white text-[#128C4A] text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:bg-emerald-50 transition-colors"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>Enviar igual por WhatsApp</span>
                        </a>
                      </div>
                    )}
                    <p className="text-[11px] text-center text-[#566057]">
                      Al tocar se registra en{' '}
                      <Link
                        to="/mis-pedidos"
                        onClick={onClose}
                        className="font-semibold underline text-[#161C17]"
                      >
                        Mis pedidos
                      </Link>{' '}
                      y se habilita el botón de WhatsApp con tu número de orden.
                    </p>
                  </div>
                ) : null}
              </div>
            )}

            <button
              type="button"
              onClick={clearCart}
              className="w-full text-xs font-semibold text-[#566057] hover:text-[#161C17] py-1"
            >
              Vaciar carrito
            </button>
          </div>
        </div>
      )}

      <ProvincePickerSheet
        open={provinceSheetOpen}
        selectedProvince={selectedProvince}
        onSelect={handleProvinceChange}
        onClose={() => setProvinceSheetOpen(false)}
      />

      <BottomSheet
        open={couponSheetOpen}
        onClose={() => {
          setCouponJustApplied(null);
          setCouponSheetOpen(false);
        }}
        title="Cupón de descuento"
        zIndexClass="z-[75]"
        bodyClassName="px-5 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] space-y-5"
      >
        <div className="relative space-y-5">
          <AnimatePresence>
            {couponJustApplied && (
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="absolute inset-0 z-10 rounded-2xl bg-[#F4F5EC]/95 flex flex-col items-center justify-center gap-2.5 text-center px-4"
              >
                <motion.div
                  initial={{ scale: 0.6, rotate: -10 }}
                  animate={{ scale: [0.6, 1.15, 1], rotate: [-10, 4, 0] }}
                  transition={{ duration: 0.42, times: [0, 0.6, 1], ease: 'easeOut' }}
                  className="relative w-14 h-14 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-lg"
                >
                  <Ticket className="w-7 h-7" />
                  <motion.span
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ delay: 0.16, duration: 0.2, type: 'spring', stiffness: 450, damping: 22 }}
                    className="absolute -bottom-1.5 -right-1.5 w-6 h-6 rounded-full bg-[#161C17] text-white flex items-center justify-center ring-2 ring-[#F4F5EC]"
                  >
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </motion.span>
                </motion.div>
                <p className="text-sm font-bold text-[#161C17]">
                  Cupón {couponJustApplied} aplicado
                </p>
              </motion.div>
            )}
          </AnimatePresence>

          <form onSubmit={handleSubmitCouponCode}>
            <label
              htmlFor="cart-coupon-input"
              className="block mb-2 text-xs font-semibold text-[#566057]"
            >
              Ingresá tu código
            </label>
            <div className="flex items-center gap-2.5">
              <input
                id="cart-coupon-input"
                type="text"
                value={couponInput}
                onChange={(e) => {
                  setCouponInput(normalizeCouponCode(e.target.value));
                  if (couponError) setCouponError('');
                }}
                placeholder="Ej: BIENVENIDA10"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={20}
                className="flex-1 min-w-0 h-12 px-4 rounded-xl bg-[#FBFBF7] border border-[#161C17]/15 text-sm font-mono font-semibold uppercase tracking-wide text-[#161C17] placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-[#566057]/60 focus:outline-none focus:border-[#161C17]/45 transition-colors"
              />
              <button
                type="submit"
                disabled={couponBusy || !couponInput.trim()}
                className="h-12 px-5 rounded-xl bg-[#161C17] text-[#FBFBF7] text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 hover:opacity-92 transition-opacity shrink-0"
              >
                {couponBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <span>Aplicar</span>
                )}
              </button>
            </div>
            {couponError && (
              <p className="mt-2 text-xs font-medium text-red-700">{couponError}</p>
            )}
          </form>

          {appliedCouponCode && (
            <div className="rounded-xl border border-[#161C17]/12 bg-[#FBFBF7] px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[#566057]">
                  Cupón actual
                </p>
                <p className="text-xs font-mono font-bold text-[#161C17] truncate">
                  {appliedCouponCode}
                  {hasValidCoupon ? ` · -${formatARS(couponDiscountAmount)}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={handleRemoveCoupon}
                className="text-xs font-semibold text-red-700 hover:underline shrink-0"
              >
                Quitar
              </button>
            </div>
          )}

          <div className="space-y-3">
            <p className="text-xs font-semibold text-[#566057]">
              Cupones disponibles
            </p>

            {loadingPublicCoupons && !publicCouponsLoaded ? (
              <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#566057]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Buscando cupones...</span>
              </div>
            ) : publicCoupons.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#161C17]/15 bg-[#FBFBF7] px-4 py-5 text-center">
                <p className="text-xs text-[#566057]">
                  No hay cupones públicos activos por el momento. Si tenés un código,
                  ingresalo arriba.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {publicCoupons.map((coupon) => {
                  const evalResult = evaluateCoupon(coupon, cart);
                  const isApplied = appliedCouponCode === coupon.code && hasValidCoupon;
                  const metaParts: string[] = [];
                  if (coupon.minSubtotal > 0) {
                    metaParts.push(`Mín. ${formatARS(coupon.minSubtotal)}`);
                  }
                  if (coupon.maxDiscount > 0) {
                    metaParts.push(`Tope ${formatARS(coupon.maxDiscount)}`);
                  }
                  if (coupon.excludeDiscounted) {
                    metaParts.push('Solo productos sin oferta');
                  }

                  return (
                    <div
                      key={coupon.code}
                      className={`relative rounded-2xl border border-dashed bg-[#FBFBF7] p-4 space-y-2.5 transition-colors ${
                        isApplied
                          ? 'border-emerald-600/50 bg-emerald-50/60'
                          : evalResult.valid
                          ? 'border-[#161C17]/25'
                          : 'border-[#161C17]/15 opacity-80'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0 flex items-center gap-2 flex-wrap">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#161C17] text-[#FBFBF7] text-[11px] font-bold tabular-nums shrink-0">
                            <Ticket className="w-3 h-3" />
                            <span>{formatCouponDiscountLabel(coupon)}</span>
                          </span>
                          <span className="text-xs font-mono font-bold tracking-wide text-[#161C17] truncate">
                            {coupon.code}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            isApplied
                              ? handleRemoveCoupon()
                              : handleApplyCouponCandidate(coupon)
                          }
                          disabled={!isApplied && !evalResult.valid}
                          className={`h-9 px-3.5 rounded-full text-xs font-bold shrink-0 inline-flex items-center gap-1 transition-opacity ${
                            isApplied
                              ? 'bg-emerald-600 text-white'
                              : evalResult.valid
                              ? 'bg-[#161C17] text-[#FBFBF7] hover:opacity-90'
                              : 'bg-[#161C17]/10 text-[#566057] cursor-not-allowed'
                          }`}
                        >
                          {isApplied ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Aplicado</span>
                            </>
                          ) : (
                            <span>Aplicar</span>
                          )}
                        </button>
                      </div>

                      {(coupon.title || metaParts.length > 0 || (!evalResult.valid && evalResult.reason)) && (
                        <div className="space-y-1.5">
                          {coupon.title && (
                            <p className="text-xs font-medium text-[#39423A]">
                              {coupon.title}
                            </p>
                          )}
                          {metaParts.length > 0 && (
                            <p className="text-[11px] text-[#566057]">
                              {metaParts.join(' · ')}
                            </p>
                          )}
                          {!evalResult.valid && evalResult.reason && (
                            <p className="text-[11px] font-semibold text-amber-700">
                              {evalResult.reason}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </BottomSheet>
    </DrawerShell>
  );
}

/* ==================== FAVORITES DRAWER ==================== */
export function FavoritesDrawer({
  open,
  onClose,
  products,
  priceColor,
  offerPriceColor,
}: {
  open: boolean;
  onClose: () => void;
  products: Product[];
  priceColor?: string;
  offerPriceColor?: string;
}) {
  const { favorites, toggleFavorite } = useShop();
  const favProducts = products.filter((p) => favorites.includes(p.id));

  return (
    <DrawerShell open={open} title="Favoritos" onClose={onClose} side="right">
      {favProducts.length === 0 ? (
        <div className="h-full flex flex-col items-center justify-center px-6 py-16 text-center space-y-3">
          <Heart className="w-9 h-9 text-[#566057]/55 stroke-[1.5]" />
          <p className="font-display text-lg font-bold text-[#161C17]">
            Sin favoritos guardados
          </p>
          <p className="text-sm text-[#566057]">
            Tocá el corazón en un producto para guardarlo acá.
          </p>
        </div>
      ) : (
        <div className="p-4 space-y-3">
          {favProducts.map((product) => (
            <div
              key={product.id}
              className="rounded-2xl bg-[#FBFBF7] border border-[#161C17]/8 p-3 flex gap-3 items-center shadow-xs"
            >
              <Link
                to={`/producto/${encodeURIComponent(product.slug)}`}
                onClick={onClose}
                className="w-18 h-16 rounded-xl bg-[#F4F5EC] flex items-center justify-center p-1.5 shrink-0"
              >
                <ImageWithFallback
                  src={product.images[0]?.secureUrl}
                  alt={product.name}
                  themeColor={product.themeColor}
                  variant="transparent"
                  shadow="sm"
                  defaultWidth={240}
                  className="w-full h-full flex items-center justify-center"
                  imgClassName="w-full h-full object-contain"
                />
              </Link>

              <div className="flex-1 min-w-0">
                <Link
                  to={`/producto/${encodeURIComponent(product.slug)}`}
                  onClick={onClose}
                  className="font-display text-sm font-bold text-[#161C17] line-clamp-1 hover:underline"
                >
                  {product.name}
                </Link>
                <PriceTag
                  product={product}
                  priceColor={priceColor}
                  offerPriceColor={offerPriceColor}
                  backgroundColor="#FBFBF7"
                  size="sm"
                  className="pt-1"
                />
              </div>

              <button
                type="button"
                onClick={() => toggleFavorite(product.id)}
                aria-label="Quitar de favoritos"
                className="w-9 h-9 rounded-full bg-[#161C17] text-[#FBFBF7] flex items-center justify-center shrink-0"
              >
                <Heart className="w-4 h-4 fill-current" />
              </button>
            </div>
          ))}
        </div>
      )}
    </DrawerShell>
  );
}

/* ==================== SOCIAL SVG ICONS ==================== */
function InstagramIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.75" y="2.75" width="18.5" height="18.5" rx="5.25" />
      <circle cx="12" cy="12" r="4.1" />
      <circle cx="17.25" cy="6.75" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  );
}

function FacebookIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="currentColor" aria-hidden="true">
      <path d="M13.5 21.5v-8.4h2.85l.43-3.3H13.5V7.7c0-.96.27-1.6 1.63-1.6h1.74V3.14c-.3-.04-1.33-.14-2.53-.14-2.5 0-4.22 1.53-4.22 4.33v2.47H7.28v3.3h2.84v8.4h3.38Z" />
    </svg>
  );
}

function TikTokIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="currentColor" aria-hidden="true">
      <path d="M16.58 3c.26 2.13 1.44 3.55 3.42 3.84v2.66a6.45 6.45 0 0 1-3.34-1.06v6.28c0 3.46-2.53 5.78-5.73 5.78-3.04 0-5.43-2.34-5.43-5.32 0-3.16 2.55-5.5 5.95-5.28v2.79c-1.74-.22-3.22 1.01-3.22 2.53 0 1.38 1.11 2.48 2.61 2.48 1.55 0 2.75-1.17 2.75-3.03V3h2.99Z" />
    </svg>
  );
}

/* ==================== PROFILE DRAWER ==================== */
export function ProfileDrawer({
  open,
  onClose,
  instagramUrl = '',
  facebookUrl = '',
  tiktokUrl = '',
  termsText = '',
}: {
  open: boolean;
  onClose: () => void;
  instagramUrl?: string;
  facebookUrl?: string;
  tiktokUrl?: string;
  termsText?: string;
}) {
  const {
    user,
    isAdmin,
    authBusy,
    authError,
    signInWithGoogle,
    signOutUser,
  } = useAuth();
  const [termsOpen, setTermsOpen] = useState(false);

  useEffect(() => {
    if (!open) {
      setTermsOpen(false);
    }
  }, [open]);

  const socialLinks = [
    {
      label: 'Instagram',
      url: instagramUrl.trim(),
      icon: <InstagramIcon />,
    },
    {
      label: 'Facebook',
      url: facebookUrl.trim(),
      icon: <FacebookIcon />,
    },
    {
      label: 'TikTok',
      url: tiktokUrl.trim(),
      icon: <TikTokIcon />,
    },
  ].filter((item) => isValidHttpsUrl(item.url));

  const cleanTerms = termsText.trim();

  return (
    <DrawerShell
      open={open}
      title="Perfil"
      onClose={onClose}
      side="right"
    >
      <div className="p-5 space-y-6">
        <div className="rounded-3xl bg-[#FBFBF7] border border-[#161C17]/8 p-5 space-y-4">
          <div className="space-y-1">
            <p className="font-display text-lg font-bold text-[#161C17]">
              JU LU HOGAR
            </p>
            <p className="text-sm text-[#566057]">Electrónica y accesorios para la casa</p>
          </div>

          {user ? (
            <div className="border-t border-[#161C17]/10 pt-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#161C17] truncate">
                    {user.displayName || 'Cliente'}
                  </p>
                  <p className="text-xs text-[#566057] truncate">{user.email}</p>
                </div>
                <span className="shrink-0 px-2.5 py-0.5 rounded-full text-[10px] font-semibold border border-[#2C3E2E]/25 bg-[#2C3E2E]/8 text-[#161C17]">
                  {isAdmin ? 'Admin' : 'Cliente'}
                </span>
              </div>
              <div className="flex flex-col gap-2">
                <Link
                  to="/mis-pedidos"
                  onClick={onClose}
                  className="w-full h-11 px-4 rounded-2xl bg-[#2C3E2E] text-[#FBFBF7] text-xs font-semibold flex items-center justify-between hover:opacity-92 transition-opacity"
                >
                  <span className="inline-flex items-center gap-2">
                    <ShoppingBag className="w-4 h-4" />
                    <span>Mis pedidos</span>
                  </span>
                  <ChevronRight className="w-4 h-4" />
                </Link>
                {isAdmin && (
                  <Link
                    to={ADMIN_PATH}
                    onClick={onClose}
                    className="w-full h-11 px-4 rounded-2xl border border-[#161C17]/15 bg-[#F4F5EC] text-[#161C17] text-xs font-semibold flex items-center justify-between hover:bg-[#161C17]/6 transition-colors"
                  >
                    <span className="inline-flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4" />
                      <span>Panel de administración</span>
                    </span>
                    <ChevronRight className="w-4 h-4" />
                  </Link>
                )}
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void signOutUser()}
                  className="w-full h-10 px-4 rounded-2xl border border-[#161C17]/12 text-[#566057] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:text-[#161C17] hover:bg-[#161C17]/5"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Cerrar sesión</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="border-t border-[#161C17]/10 pt-3.5 space-y-2.5">
              <p className="text-xs text-[#566057]">
                Iniciá sesión con Google para guardar tu carrito y consultar tus pedidos.
              </p>
              {authError && <p className="text-xs text-red-700">{authError}</p>}
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void signInWithGoogle()}
                className="w-full h-11 rounded-full bg-[#2C3E2E] text-[#FBFBF7] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:opacity-92 disabled:opacity-60"
              >
                {authBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Continuar con Google</span>
              </button>
              <Link
                to="/mis-pedidos"
                onClick={onClose}
                className="w-full h-10 rounded-full border border-[#161C17]/15 text-[#161C17] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#161C17]/5"
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                <span>Mis pedidos</span>
              </Link>
            </div>
          )}
        </div>

        {socialLinks.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center gap-1.5 px-2 text-[#161C17]">
              <AtSign className="w-3.5 h-3.5" />
              <p className="text-xs font-bold uppercase tracking-wider">
                Seguinos
              </p>
            </div>
            <div className="flex flex-col gap-2.5">
              {socialLinks.map((social) => (
                <a
                  key={social.label}
                  href={social.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full h-13 px-4 rounded-2xl bg-[#FBFBF7] border border-[#161C17]/12 text-[#161C17] text-sm font-semibold flex items-center justify-between gap-3 hover:border-[#161C17]/30 hover:bg-[#161C17]/[0.03] transition-colors"
                >
                  <span className="inline-flex items-center gap-3">
                    <span className="w-8 h-8 rounded-full bg-[#F4F5EC] flex items-center justify-center shrink-0">
                      {social.icon}
                    </span>
                    <span>{social.label}</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#566057]" />
                </a>
              ))}
            </div>
          </div>
        )}

        <div className="border-t border-[#161C17]/10 pt-5 space-y-3">
          <div className="flex items-center gap-1.5 px-2 text-[#161C17]">
            <Info className="w-3.5 h-3.5" />
            <p className="text-xs font-bold uppercase tracking-wider">
              Información
            </p>
          </div>
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => setTermsOpen(true)}
              className="w-full h-13 px-4 rounded-2xl bg-[#FBFBF7] border border-[#161C17]/12 text-[#161C17] text-sm font-semibold flex items-center justify-between gap-3 hover:border-[#161C17]/30 hover:bg-[#161C17]/[0.03] transition-colors"
            >
              <span className="inline-flex items-center gap-3">
                <span className="w-8 h-8 rounded-full bg-[#F4F5EC] flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </span>
                <span>Términos y condiciones</span>
              </span>
              <ChevronRight className="w-4 h-4 text-[#566057]" />
            </button>
          </div>
        </div>
      </div>

      <BottomSheet
        open={termsOpen}
        onClose={() => setTermsOpen(false)}
        title="Términos y condiciones"
        variant="light"
        zIndexClass="z-[75]"
        maxWidthClass="max-w-lg"
        maxHeightClass="max-h-[85svh]"
        sheetClassName="pb-safe"
        bodyClassName="px-5 py-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
      >
        {cleanTerms ? (
          <p className="text-sm leading-relaxed text-[#39423A] whitespace-pre-line break-words">
            {cleanTerms}
          </p>
        ) : (
          <p className="text-sm text-[#566057]">
            Todavía no se cargaron los términos y condiciones.
          </p>
        )}
      </BottomSheet>
    </DrawerShell>
  );
}
