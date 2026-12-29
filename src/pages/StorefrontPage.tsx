import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useAnimationControls } from 'framer-motion';
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  Heart,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { ChasingSquaresLoader } from '../components/ChasingSquaresLoader';
import {
  BrokenHeartIcon,
  FlyingHeartContent,
  useFlyArrival,
  useFlyTo,
} from '../components/FlyToTarget';
import { ImageWithFallback, markImageUrlLoaded } from '../components/ImageWithFallback';
import { useIntroState } from '../components/IntroGate';
import { SMOOTH_EASE } from '../components/IntroReveal';
import { buildCloudinarySrcSet, buildCloudinaryUrl } from '../lib/cloudinary';
import {
  buildHeroProducts,
  clearLastHero,
  readLastHero,
  saveLastHero,
} from '../lib/heroStorage';
import { readIntroCache, saveIntroCache } from '../lib/introCache';
import {
  clearPendingStorefrontRestore,
  getStorefrontCache,
  readPendingStorefrontRestore,
  saveStorefrontViewState,
  setStorefrontCache,
} from '../lib/storefrontCache';
import { StoreBottomNav, type BottomNavKey } from '../components/store/StoreBottomNav';
import {
  CATALOG_SORT_LABELS,
  CatalogFilterSheet,
  type CatalogSortOrder,
} from '../components/store/CatalogFilterSheet';
import {
  CartDrawer,
  FavoritesDrawer,
  MenuDrawer,
  ProfileDrawer,
} from '../components/store/StoreDrawers';
import { PriceTag } from '../components/store/PriceTag';
import { StoreHeader } from '../components/store/StoreHeader';
import { StoreProductCard } from '../components/store/StoreProductCard';
import { StoreProtection } from '../components/store/StoreProtection';
import { SwipeGallery } from '../components/store/SwipeGallery';
import { useOrderNotifications } from '../context/OrderNotificationsContext';
import { useShop } from '../context/ShopContext';
import {
  extractUniqueBrands,
  getBrandsForCategory,
  matchesBrandFilter,
  matchesProductSearch,
  normalizeBrandKey,
  pruneSelectedBrands,
} from '../lib/brands';
import {
  buildCategoryTree,
  getCategoryDisplayInfo,
  matchesCategoryFilter,
} from '../lib/categories';
import {
  applyPromosToProduct,
  computeStorefrontThemeVars,
  formatARS,
  getEffectiveDiscountDetails,
  getEffectiveDiscountPercent,
  getFinalPrice,
  isPromoActiveNow,
  normalizeHex,
} from '../lib/format';
import {
  getPublicCategories,
  getPublicProducts,
  getPublicPromos,
  getPublicSettings,
  subscribePublicProducts,
  subscribePublicPromos,
  subscribePublicSettings,
} from '../services/storeService';
import {
  DEFAULT_CUSTOM_COLOR_HEX,
  isPresetColorName,
  resolveProductColorHex,
  sanitizeColorName,
} from '../lib/colorVariants';
import {
  DEFAULT_STORE_SETTINGS,
  type Category,
  type Product,
  type Promo,
  type StoreSettings,
} from '../types/store';

const preloadedCatalogUrls = new Set<string>();
const CATALOG_CARD_IMG_WIDTH = 600;
const CATALOG_CARD_IMG_SIZES = '(max-width: 640px) 48vw, (max-width: 1280px) 30vw, 280px';

function parsePriceFilterInput(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

export function StorefrontPage() {
  const { favorites, isFavorite, toggleFavorite, cartCount, syncCartWithProducts } = useShop();
  const {
    isSignedIn: isNotifSignedIn,
    unreadCount: notifUnreadCount,
    openNotifications,
  } = useOrderNotifications();
  const { flyTo, breakFavorite } = useFlyTo();
  const favArrival = useFlyArrival('favorites');
  const visibleFavCount = Math.max(0, favorites.length - favArrival.pending);
  const desktopHeroHeartControls = useAnimationControls();
  const mobileHeroHeartControls = useAnimationControls();
  const desktopFavBounceControls = useAnimationControls();
  const desktopFavIconControls = useAnimationControls();
  const desktopFavCountControls = useAnimationControls();
  const prevFavArrivalRef = useRef(favArrival.arrivalCount);
  const prevFavBreakCompletionRef = useRef(favArrival.breakCompletionCount);

  useEffect(() => {
    if (favArrival.arrivalCount <= prevFavArrivalRef.current) {
      prevFavArrivalRef.current = favArrival.arrivalCount;
      return;
    }
    prevFavArrivalRef.current = favArrival.arrivalCount;
    void desktopFavBounceControls.start({
      scale: [1, 1.14, 0.94, 1.05, 1],
      transition: { duration: 0.44, ease: 'easeOut' },
    });
    void desktopFavCountControls.start({
      scale: [1, 1.45, 0.9, 1],
      transition: { duration: 0.36, ease: 'easeOut' },
    });
  }, [desktopFavBounceControls, desktopFavCountControls, favArrival.arrivalCount]);

  useLayoutEffect(() => {
    if (favArrival.breakCompletionCount <= prevFavBreakCompletionRef.current) {
      prevFavBreakCompletionRef.current = favArrival.breakCompletionCount;
      return;
    }
    prevFavBreakCompletionRef.current = favArrival.breakCompletionCount;
    if (favArrival.breaking) return;
    desktopFavIconControls.set({ scale: 0.4, opacity: 0 });
    void desktopFavIconControls.start({
      scale: [0.4, 1.15, 1],
      opacity: [0, 1, 1],
      transition: { duration: 0.35, times: [0, 0.65, 1], ease: 'easeOut' },
    });
  }, [desktopFavIconControls, favArrival.breakCompletionCount, favArrival.breaking]);

  const [initialCache] = useState(() => getStorefrontCache());
  const [restoreState] = useState(() => readPendingStorefrontRestore());

  const [settings, setSettings] = useState<StoreSettings>(
    () => initialCache.settings ?? DEFAULT_STORE_SETTINGS
  );
  const [categories, setCategories] = useState<Category[]>(
    () => initialCache.categories ?? []
  );
  const [rawProducts, setRawProducts] = useState<Product[]>(
    () => initialCache.products ?? []
  );
  const [promos, setPromos] = useState<Promo[]>(() => initialCache.promos ?? []);
  const [loading, setLoading] = useState<boolean>(() => !initialCache.hasLoaded);
  const [loadError, setLoadError] = useState(false);

  const [initialLastHero] = useState(() => readLastHero());
  const [heroProductId, setHeroProductId] = useState<string | null>(() => initialLastHero.id);
  const [promoHeroProductId, setPromoHeroProductId] = useState<string | null>(null);
  const [heroImageIndex, setHeroImageIndex] = useState(0);

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(
    () => restoreState?.selectedCategoryId ?? 'all'
  );
  const [selectedPromoId, setSelectedPromoId] = useState<string | null>(
    () => restoreState?.selectedPromoId ?? null
  );
  const [searchQuery, setSearchQuery] = useState(() => restoreState?.searchQuery ?? '');
  const [searchOpen, setSearchOpen] = useState(() => restoreState?.searchOpen ?? false);

  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [selectedColors, setSelectedColors] = useState<string[]>(
    () => restoreState?.selectedColors ?? []
  );
  const [selectedBrands, setSelectedBrands] = useState<string[]>(
    () => restoreState?.selectedBrands ?? []
  );
  const [minPriceText, setMinPriceText] = useState(() => restoreState?.minPriceText ?? '');
  const [maxPriceText, setMaxPriceText] = useState(() => restoreState?.maxPriceText ?? '');
  const [sortOrder, setSortOrder] = useState<CatalogSortOrder>(
    () => restoreState?.sortOrder ?? 'default'
  );

  const [menuOpen, setMenuOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [favoritesOpen, setFavoritesOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [bottomTab, setBottomTab] = useState<BottomNavKey>('home');

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const mobileHeaderRef = useRef<HTMLElement | null>(null);
  const categoryBarSentinelRef = useRef<HTMLDivElement | null>(null);
  const creamSheetRef = useRef<HTMLDivElement | null>(null);
  const catalogSectionRef = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const [mobileHeaderHeight, setMobileHeaderHeight] = useState(60);
  const [mobileScrollHeight, setMobileScrollHeight] = useState(0);
  const [categoryBarStuck, setCategoryBarStuck] = useState(false);
  const desktopTitleBoxRef = useRef<HTMLDivElement | null>(null);
  const desktopStageBoxRef = useRef<HTMLDivElement | null>(null);
  const mobileTitleBoxRef = useRef<HTMLDivElement | null>(null);
  const mobileStageBoxRef = useRef<HTMLDivElement | null>(null);
  const [desktopImageTopPull, setDesktopImageTopPull] = useState(0);
  const [mobileImageTopPull, setMobileImageTopPull] = useState(0);

  const intro = useIntroState();
  const [initialCachedTheme] = useState(
    () => initialLastHero.themeColor ?? readIntroCache().themeColor
  );
  const [creamRiseOffset, setCreamRiseOffset] = useState<number>(() =>
    typeof window === 'undefined' ? 600 : window.innerHeight
  );
  const [hasHeroChanged, setHasHeroChanged] = useState(false);
  const [heroImageGateOpen, setHeroImageGateOpen] = useState<boolean>(
    () => !(intro.active && intro.integratedStorefront)
  );

  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      const hasCachedData = getStorefrontCache().hasLoaded;
      if (!hasCachedData) {
        setLoading(true);
      }
      setLoadError(false);
      try {
        const [loadedSettings, loadedCategories, loadedProducts, loadedPromos] =
          await Promise.all([
            getPublicSettings(),
            getPublicCategories(),
            getPublicProducts(),
            getPublicPromos(),
          ]);
        if (!active) return;
        setSettings(loadedSettings);
        setCategories(loadedCategories);
        setRawProducts(loadedProducts);
        setPromos(loadedPromos);
        setStorefrontCache({
          settings: loadedSettings,
          categories: loadedCategories,
          products: loadedProducts,
          promos: loadedPromos,
          hasLoaded: true,
        });

        const initialHeroProducts = buildHeroProducts(loadedProducts, loadedCategories);
        const initial = initialHeroProducts[0] ?? null;
        const savedHeroId = initialLastHero.id;
        const savedHero = savedHeroId
          ? initialHeroProducts.find((p) => p.id === savedHeroId) ?? null
          : null;
        const resolvedHero = savedHero ?? initial;
        if (resolvedHero) {
          setHeroProductId(resolvedHero.id);
          if (savedHero) {
            saveLastHero(savedHero.id, savedHero.themeColor);
          } else if (savedHeroId) {
            clearLastHero();
          }
        } else {
          setHeroProductId(null);
          if (savedHeroId) {
            clearLastHero();
          }
        }
        const trimmedIntroUrl = loadedSettings.introImageUrl?.trim();
        const introImg = trimmedIntroUrl || initial?.images[0]?.secureUrl;
        const spinFrameUrls = (loadedSettings.introSpinFrames ?? []).map((f) => f.secureUrl);
        const viewUrls = (initial?.images ?? []).map((img) => img.secureUrl);
        saveIntroCache({
          themeColor: initial?.themeColor || loadedSettings.defaultThemeColor,
          imageUrl: introImg,
          viewUrls,
          spinFrameUrls,
          alt: trimmedIntroUrl ? 'JU LU HOGAR' : initial?.name,
        });
      } catch {
        if (!active) return;
        if (!getStorefrontCache().hasLoaded) {
          setLoadError(true);
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [initialLastHero.id, reloadNonce]);

  useEffect(() => {
    const unsubProducts = subscribePublicProducts((nextProducts) => {
      setRawProducts(nextProducts);
      setStorefrontCache({ products: nextProducts });
    });
    const unsubPromos = subscribePublicPromos((nextPromos) => {
      setPromos(nextPromos);
      setStorefrontCache({ promos: nextPromos });
    });
    const unsubSettings = subscribePublicSettings((nextSettings) => {
      setSettings(nextSettings);
      setStorefrontCache({ settings: nextSettings });
    });
    return () => {
      unsubProducts();
      unsubPromos();
      unsubSettings();
    };
  }, []);

  useEffect(() => {
    if (!loadError) return;
    const handleOnline = () => setReloadNonce((n) => n + 1);
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [loadError]);

  const activePromos = useMemo(
    () => promos.filter((pr) => isPromoActiveNow(pr)),
    [promos]
  );

  const products = useMemo(
    () => rawProducts.map((p) => applyPromosToProduct(p, activePromos)),
    [activePromos, rawProducts]
  );

  useEffect(() => {
    if (products.length > 0) {
      syncCartWithProducts(products);
    }
  }, [products, syncCartWithProducts]);

  const selectedPromo = useMemo(
    () => (selectedPromoId ? activePromos.find((pr) => pr.id === selectedPromoId) ?? null : null),
    [activePromos, selectedPromoId]
  );

  useEffect(() => {
    if (selectedPromoId && !loading && !selectedPromo) {
      setSelectedPromoId(null);
      setPromoHeroProductId(null);
    }
  }, [loading, selectedPromo, selectedPromoId]);

  const promoProducts = useMemo(() => {
    if (!selectedPromo) return [];
    const byId = new Map<string, Product>();
    for (const p of products) byId.set(p.id, p);
    const seen = new Set<string>();
    const ordered: Product[] = [];
    for (const id of selectedPromo.productIds) {
      if (seen.has(id)) continue;
      const match = byId.get(id);
      if (match) {
        seen.add(id);
        ordered.push(match);
      }
    }
    return ordered;
  }, [products, selectedPromo]);

  const isPromoHero = Boolean(selectedPromo && promoProducts.length > 0);

  const categoryMap = useMemo(() => {
    const map = new Map<string, Category>();
    for (const c of categories) map.set(c.id, c);
    return map;
  }, [categories]);

  const categoryTree = useMemo(
    () => buildCategoryTree(categories, { includeOrphansAsRoot: true }),
    [categories]
  );

  const activeCategoryParentNode = useMemo(() => {
    if (selectedCategoryId === 'all') return null;
    const selected = categoryMap.get(selectedCategoryId);
    const parentId = selected?.parentId ?? selectedCategoryId;
    return categoryTree.find((node) => node.parent.id === parentId) ?? null;
  }, [categoryMap, categoryTree, selectedCategoryId]);

  const heroProducts = useMemo(
    () => buildHeroProducts(products, categories),
    [categories, products]
  );

  const heroProduct = useMemo(() => {
    if (isPromoHero) {
      return promoProducts.find((p) => p.id === promoHeroProductId) ?? promoProducts[0];
    }
    if (heroProducts.length === 0) return null;
    return heroProducts.find((p) => p.id === heroProductId) ?? heroProducts[0];
  }, [heroProductId, heroProducts, isPromoHero, promoHeroProductId, promoProducts]);


  // Keep hero gallery index in sync when switching hero products
  useEffect(() => {
    setHeroImageIndex(0);
  }, [heroProduct]);

  const HERO_PRICE_REFERENCE_BG = '#1E293B';
  const activeThemeColor = normalizeHex(
    heroProduct?.themeColor || (loading ? initialCachedTheme : settings.defaultThemeColor),
    '#2C3E2E'
  );
  const themeVars = useMemo(
    () => computeStorefrontThemeVars(activeThemeColor),
    [activeThemeColor]
  );

  const introSync = intro.active && intro.integratedStorefront;
  const isContainerHidden = introSync && intro.step < 3;
  const isHeroStageHidden = introSync && intro.step < 4;
  const showHeroLoader = !introSync || intro.step >= 4;
  const revealHeroImage = !introSync || heroImageGateOpen;
  const riseDurationSec = 1.1; // 2700 -> 3800ms exactos

  const PRICE_SLIDE_EASE: [number, number, number, number] = [0.25, 0.1, 0.25, 1];
  const HERO_STAGGER_DELAYS = {
    title: 0.08,
    nav: 0.2,
    price: 0.32,
    sizes: 0.44,
    button: 0.56,
  } as const;

  const heroPriceAnimate = {
    x: isHeroStageHidden ? '-100vw' : 0,
  };

  const heroPriceTransition =
    introSync && intro.step === 4
      ? {
          duration: 1.35,
          delay: HERO_STAGGER_DELAYS.price,
          ease: PRICE_SLIDE_EASE,
        }
      : { duration: 0 };

  const heroPriceStyle = introSync ? { willChange: 'transform' as const } : undefined;

  const heroPopAnimate = {
    opacity: isHeroStageHidden ? 0 : 1,
    scale: isHeroStageHidden ? 0.6 : 1,
  };

  const heroPopTransition = (key: keyof typeof HERO_STAGGER_DELAYS) => {
    if (!introSync || intro.step !== 4) return { duration: 0 };
    return {
      type: 'spring' as const,
      stiffness: 420,
      damping: 22,
      delay: HERO_STAGGER_DELAYS[key],
    };
  };

  const heroPopStyle = introSync ? { willChange: 'transform, opacity' as const } : undefined;

  useEffect(() => {
    if (!introSync) {
      setHeroImageGateOpen(true);
      return;
    }
    if (intro.step < 4) {
      setHeroImageGateOpen(false);
      return;
    }
    // Último barrido/pop-up + 1s extra de loader = 2110 ms
    const timer = window.setTimeout(() => {
      setHeroImageGateOpen(true);
    }, 2110);
    return () => window.clearTimeout(timer);
  }, [intro.step, introSync]);

  useEffect(() => {
    const heroImg = heroProduct?.images[0]?.secureUrl;
    if (heroImg) {
      intro.preloadImage(heroImg);
    }
  }, [heroProduct, intro]);

  useLayoutEffect(() => {
    if (!introSync) return;
    const measure = () => {
      if (window.innerWidth >= 1024) {
        setCreamRiseOffset(window.innerHeight);
        return;
      }
      const top = creamSheetRef.current?.offsetTop ?? 540;
      setCreamRiseOffset(Math.max(160, window.innerHeight - top + 32));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [introSync, intro.step, loading, heroProduct?.id]);

  const priceBounds = useMemo(() => {
    if (products.length === 0) return { min: 0, max: 0 };
    let min = Number.POSITIVE_INFINITY;
    let max = 0;
    for (const p of products) {
      const fp = getFinalPrice(p);
      if (fp < min) min = fp;
      if (fp > max) max = fp;
    }
    return {
      min: Number.isFinite(min) ? min : 0,
      max,
    };
  }, [products]);

  const minPrice = useMemo(() => parsePriceFilterInput(minPriceText), [minPriceText]);
  const maxPrice = useMemo(() => parsePriceFilterInput(maxPriceText), [maxPriceText]);

  const similarProducts = useMemo(() => {
    if (!selectedPromo) return [];
    const promoIdSet = new Set(selectedPromo.productIds);
    const promoCategorySet = new Set<string>();
    let priceSum = 0;
    let priceCount = 0;

    for (const p of promoProducts) {
      if (p.categoryId) promoCategorySet.add(p.categoryId);
      const fp = getFinalPrice(p);
      if (Number.isFinite(fp)) {
        priceSum += fp;
        priceCount += 1;
      }
    }

    const promoAvgPrice = priceCount > 0 ? priceSum / priceCount : null;

    const candidates = products
      .map((product, index) => ({ product, index }))
      .filter(({ product }) => {
        if (product.unavailable === true) return false;
        if (promoIdSet.has(product.id)) return false;
        const discount = getEffectiveDiscountDetails(product, activePromos);
        return discount.percent === 0;
      });

    candidates.sort((a, b) => {
      const aSameCat = promoCategorySet.has(a.product.categoryId) ? 1 : 0;
      const bSameCat = promoCategorySet.has(b.product.categoryId) ? 1 : 0;
      if (bSameCat !== aSameCat) return bSameCat - aSameCat;

      if (promoAvgPrice !== null) {
        const aDiff = Math.abs(getFinalPrice(a.product) - promoAvgPrice);
        const bDiff = Math.abs(getFinalPrice(b.product) - promoAvgPrice);
        if (aDiff !== bDiff) return aDiff - bDiff;
      }

      return a.index - b.index;
    });

    return candidates.map(({ product }) => product);
  }, [activePromos, products, promoProducts, selectedPromo]);

  const hasAnyBrands = useMemo(
    () => extractUniqueBrands(products).length > 0,
    [products]
  );

  const availableBrandsForCategory = useMemo(
    () => getBrandsForCategory(products, selectedCategoryId, categoryMap),
    [categoryMap, products, selectedCategoryId]
  );

  useEffect(() => {
    if (loading || products.length === 0) return;
    setSelectedBrands((prev) => {
      if (prev.length === 0) return prev;
      const pruned = pruneSelectedBrands(prev, availableBrandsForCategory);
      if (
        pruned.length === prev.length &&
        pruned.every((b, idx) => b === prev[idx])
      ) {
        return prev;
      }
      return pruned;
    });
  }, [availableBrandsForCategory, loading, products.length]);

  const { customColorOptions, customColorHexMap } = useMemo(() => {
    const map = new Map<string, { name: string; hex?: string }>();
    for (const p of products) {
      for (const v of p.colorVariants ?? []) {
        const cleanName = sanitizeColorName(v.color);
        if (!cleanName || isPresetColorName(cleanName)) continue;
        const key = cleanName.toLowerCase();
        const existing = map.get(key);
        const resolvedHex = resolveProductColorHex(cleanName, v.hex);
        if (!existing) {
          map.set(key, { name: cleanName, hex: resolvedHex });
        } else if (!existing.hex && resolvedHex) {
          map.set(key, { name: existing.name, hex: resolvedHex });
        }
      }
      for (const c of p.colors ?? []) {
        const cleanName = sanitizeColorName(c);
        if (!cleanName || isPresetColorName(cleanName)) continue;
        const key = cleanName.toLowerCase();
        if (!map.has(key)) {
          map.set(key, { name: cleanName });
        }
      }
    }
    const list = Array.from(map.values())
      .map((entry) => ({
        name: entry.name,
        hex: entry.hex ?? DEFAULT_CUSTOM_COLOR_HEX,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
    const hexLookup = new Map<string, string>();
    for (const entry of list) {
      hexLookup.set(entry.name.toLowerCase(), entry.hex);
    }
    return { customColorOptions: list, customColorHexMap: hexLookup };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const baseProducts = selectedPromo ? similarProducts : products;
    const selectedColorKeys = selectedColors.map((c) => c.trim().toLowerCase());
    const filtered = baseProducts.filter((p) => {
      if (!matchesCategoryFilter(p.categoryId, selectedCategoryId, categoryMap)) {
        return false;
      }
      if (!matchesBrandFilter(p.brand, selectedBrands)) {
        return false;
      }
      if (selectedColorKeys.length > 0) {
        const productColorKeys = new Set<string>([
          ...(p.colors ?? []).map((c) => c.trim().toLowerCase()),
          ...(p.colorVariants ?? []).map((v) => v.color.trim().toLowerCase()),
        ]);
        if (!selectedColorKeys.some((c) => productColorKeys.has(c))) {
          return false;
        }
      }
      if (minPrice !== null || maxPrice !== null) {
        const finalPrice = getFinalPrice(p);
        if (minPrice !== null && finalPrice < minPrice) return false;
        if (maxPrice !== null && finalPrice > maxPrice) return false;
      }
      return matchesProductSearch(p, searchQuery, categoryMap);
    });

    if (sortOrder === 'default') return filtered;

    return [...filtered].sort((a, b) => {
      if (sortOrder === 'price_asc') {
        return getFinalPrice(a) - getFinalPrice(b);
      }
      if (sortOrder === 'price_desc') {
        return getFinalPrice(b) - getFinalPrice(a);
      }
      if (sortOrder === 'discount_desc') {
        const discA = getEffectiveDiscountPercent(a, activePromos);
        const discB = getEffectiveDiscountPercent(b, activePromos);
        if (discB !== discA) return discB - discA;
        return getFinalPrice(a) - getFinalPrice(b);
      }
      return a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
    });
  }, [
    activePromos,
    categoryMap,
    maxPrice,
    minPrice,
    products,
    searchQuery,
    selectedBrands,
    selectedCategoryId,
    selectedColors,
    selectedPromo,
    similarProducts,
    sortOrder,
  ]);

  const toggleFilterColor = (color: string) => {
    setSelectedColors((prev) =>
      prev.includes(color) ? prev.filter((c) => c !== color) : [...prev, color]
    );
  };

  const toggleFilterBrand = (brand: string) => {
    const targetKey = normalizeBrandKey(brand);
    if (!targetKey) return;
    setSelectedBrands((prev) => {
      const exists = prev.some((item) => normalizeBrandKey(item) === targetKey);
      return exists
        ? prev.filter((item) => normalizeBrandKey(item) !== targetKey)
        : [...prev, brand];
    });
  };

  const clearAllFilters = () => {
    setSelectedCategoryId('all');
    setSelectedBrands([]);
    setSelectedColors([]);
    setMinPriceText('');
    setMaxPriceText('');
    setSortOrder('default');
  };

  const activeFilterChips = useMemo(() => {
    const chips: {
      key: string;
      label: string;
      colorHex?: string;
      onRemove: () => void;
    }[] = [];

    if (selectedCategoryId !== 'all') {
      const catName =
        getCategoryDisplayInfo(selectedCategoryId, categoryMap).fullLabel || 'Categoría';
      chips.push({
        key: `cat-${selectedCategoryId}`,
        label: catName,
        onRemove: () => setSelectedCategoryId('all'),
      });
    }

    for (const brand of selectedBrands) {
      const targetKey = normalizeBrandKey(brand);
      chips.push({
        key: `brand-${targetKey}`,
        label: brand,
        onRemove: () =>
          setSelectedBrands((prev) =>
            prev.filter((item) => normalizeBrandKey(item) !== targetKey)
          ),
      });
    }

    for (const color of selectedColors) {
      chips.push({
        key: `color-${color}`,
        label: color,
        colorHex: resolveProductColorHex(
          color,
          customColorHexMap.get(color.trim().toLowerCase())
        ),
        onRemove: () => setSelectedColors((prev) => prev.filter((c) => c !== color)),
      });
    }

    if (minPrice !== null || maxPrice !== null) {
      let priceLabel = '';
      if (minPrice !== null && maxPrice !== null) {
        priceLabel = `${formatARS(minPrice)} – ${formatARS(maxPrice)}`;
      } else if (minPrice !== null) {
        priceLabel = `Desde ${formatARS(minPrice)}`;
      } else if (maxPrice !== null) {
        priceLabel = `Hasta ${formatARS(maxPrice)}`;
      }
      chips.push({
        key: 'price-range',
        label: priceLabel,
        onRemove: () => {
          setMinPriceText('');
          setMaxPriceText('');
        },
      });
    }

    if (sortOrder !== 'default') {
      chips.push({
        key: `sort-${sortOrder}`,
        label: CATALOG_SORT_LABELS[sortOrder],
        onRemove: () => setSortOrder('default'),
      });
    }

    return chips;
  }, [
    categoryMap,
    customColorHexMap,
    maxPrice,
    minPrice,
    selectedBrands,
    selectedCategoryId,
    selectedColors,
    sortOrder,
  ]);

  const activeFilterCount = activeFilterChips.length;

  const heroIndex = heroProduct ? heroProducts.findIndex((p) => p.id === heroProduct.id) : -1;

  const selectHeroProduct = (id: string) => {
    if (isPromoHero) {
      const chosen = promoProducts.find((p) => p.id === id);
      if (!chosen) return;
      setHasHeroChanged(true);
      setPromoHeroProductId(chosen.id);
      return;
    }
    const chosen = heroProducts.find((p) => p.id === id);
    if (!chosen) return;
    setHasHeroChanged(true);
    setHeroProductId(chosen.id);
    saveLastHero(chosen.id, chosen.themeColor);
  };

  const handleExitPromo = () => {
    setHasHeroChanged(true);
    setSelectedPromoId(null);
    setPromoHeroProductId(null);
  };

  const handleCycleHero = (dir: -1 | 1) => {
    if (isPromoHero || heroProducts.length <= 1) return;
    const nextIdx =
      heroIndex >= 0
        ? (heroIndex + dir + heroProducts.length) % heroProducts.length
        : dir > 0
          ? 0
          : heroProducts.length - 1;
    selectHeroProduct(heroProducts[nextIdx].id);
  };

  // Collapse expandable search when tapping outside while input is empty
  useEffect(() => {
    if (!searchOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const container = searchContainerRef.current;
      if (container && container.contains(event.target as Node)) return;
      if (searchQuery.trim() === '') {
        setSearchOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && searchQuery.trim() === '') {
        setSearchOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [searchOpen, searchQuery]);

  // Focus input smoothly whenever the search expands
  useEffect(() => {
    if (!searchOpen) return;
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus({ preventScroll: true });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [searchOpen]);

  // Measure real mobile header height so the sticky categories bar sits flush underneath it
  useEffect(() => {
    const headerEl = mobileHeaderRef.current;
    if (!headerEl) return;

    const measure = () => {
      const nextHeight = Math.round(headerEl.getBoundingClientRect().height);
      if (nextHeight > 0) {
        setMobileHeaderHeight(nextHeight);
      }
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(headerEl);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  // Measure visible scroll container height (already excluding StoreBottomNav) for full-height mobile hero
  useLayoutEffect(() => {
    const scrollEl = scrollContainerRef.current;
    if (!scrollEl) return;

    const measure = () => {
      const nextHeight = Math.round(scrollEl.clientHeight);
      if (nextHeight > 0) {
        setMobileScrollHeight(nextHeight);
      }
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(scrollEl);
    window.addEventListener('resize', measure, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  // Expand hero carousel image top edge right up to 8px below actual rendered title text
  // without moving the outer title container, arrows, dots, price, or CTA button.
  useLayoutEffect(() => {
    const computePull = (
      titleBoxEl: HTMLDivElement | null,
      stageBoxEl: HTMLDivElement | null
    ): number => {
      if (!titleBoxEl || !stageBoxEl) return 0;
      const stageRect = stageBoxEl.getBoundingClientRect();
      if (stageRect.height <= 0 || stageRect.width <= 0) return 0;
      const titleBoxRect = titleBoxEl.getBoundingClientRect();
      const innerTitleEl = titleBoxEl.querySelector('h2, a') as HTMLElement | null;
      const innerHeight = innerTitleEl ? innerTitleEl.offsetHeight : titleBoxRect.height;
      const titleTextBottom = titleBoxRect.top + innerHeight;
      return Math.max(0, Math.round(stageRect.top - (titleTextBottom + 8)));
    };

    const measure = () => {
      const nextDesktop = computePull(desktopTitleBoxRef.current, desktopStageBoxRef.current);
      const nextMobile = computePull(mobileTitleBoxRef.current, mobileStageBoxRef.current);
      setDesktopImageTopPull((prev) => (prev === nextDesktop ? prev : nextDesktop));
      setMobileImageTopPull((prev) => (prev === nextMobile ? prev : nextMobile));
    };

    measure();

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (desktopStageBoxRef.current) ro?.observe(desktopStageBoxRef.current);
    if (mobileStageBoxRef.current) ro?.observe(mobileStageBoxRef.current);
    if (desktopTitleBoxRef.current) ro?.observe(desktopTitleBoxRef.current);
    if (mobileTitleBoxRef.current) ro?.observe(mobileTitleBoxRef.current);

    const mo = typeof MutationObserver !== 'undefined' ? new MutationObserver(measure) : null;
    if (desktopTitleBoxRef.current) {
      mo?.observe(desktopTitleBoxRef.current, { childList: true, subtree: true });
    }
    if (mobileTitleBoxRef.current) {
      mo?.observe(mobileTitleBoxRef.current, { childList: true, subtree: true });
    }

    window.addEventListener('resize', measure, { passive: true });
    let active = true;
    document.fonts?.ready.then(() => {
      if (active) measure();
    });

    return () => {
      active = false;
      ro?.disconnect();
      mo?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [heroProduct?.id, isPromoHero, loading, selectedPromo?.id]);

  // Track when the mobile categories bar is stuck right below the header without layout thrash on scroll
  useEffect(() => {
    const scrollEl = scrollContainerRef.current;
    const sentinelEl = categoryBarSentinelRef.current;
    if (!scrollEl || !sentinelEl) return;

    let lastStuck: boolean | null = null;
    const applyStuck = (next: boolean) => {
      if (lastStuck === next) return;
      lastStuck = next;
      setCategoryBarStuck(next);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        if (window.innerWidth >= 1024) {
          applyStuck(false);
          return;
        }
        const entry = entries[0];
        if (!entry) return;
        const rootTop = entry.rootBounds?.top ?? mobileHeaderHeight;
        applyStuck(entry.boundingClientRect.top <= rootTop + 0.5);
      },
      {
        root: scrollEl,
        rootMargin: `-${mobileHeaderHeight}px 0px 0px 0px`,
        threshold: [0],
      }
    );

    observer.observe(sentinelEl);
    const onResize = () => {
      if (window.innerWidth >= 1024) {
        applyStuck(false);
      }
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [mobileHeaderHeight]);

  const latestViewStateRef = useRef({
    scrollTop: restoreState?.scrollTop ?? 0,
    selectedCategoryId,
    selectedPromoId,
    searchQuery,
    searchOpen,
    selectedColors,
    selectedBrands,
    minPriceText,
    maxPriceText,
    sortOrder,
  });
  const capturedOnClickAtRef = useRef(0);
  const hasRestoredScrollRef = useRef(false);

  latestViewStateRef.current.selectedCategoryId = selectedCategoryId;
  latestViewStateRef.current.selectedPromoId = selectedPromoId;
  latestViewStateRef.current.searchQuery = searchQuery;
  latestViewStateRef.current.searchOpen = searchOpen;
  latestViewStateRef.current.selectedColors = selectedColors;
  latestViewStateRef.current.selectedBrands = selectedBrands;
  latestViewStateRef.current.minPriceText = minPriceText;
  latestViewStateRef.current.maxPriceText = maxPriceText;
  latestViewStateRef.current.sortOrder = sortOrder;

  // Keep latest scrollTop passively without triggering re-renders
  useEffect(() => {
    const scrollEl = scrollContainerRef.current;
    if (!scrollEl) return;
    const onScroll = () => {
      latestViewStateRef.current.scrollTop = scrollEl.scrollTop;
    };
    scrollEl.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scrollEl.removeEventListener('scroll', onScroll);
    };
  }, []);

  // Capture exact scroll & filters right before navigating to /producto/:slug
  useEffect(() => {
    const onDocumentClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest('a[href]');
      if (!anchor) return;
      const href = anchor.getAttribute('href') ?? '';
      if (!href.startsWith('/producto/')) return;
      const scrollEl = scrollContainerRef.current;
      const currentScrollTop = scrollEl ? scrollEl.scrollTop : latestViewStateRef.current.scrollTop;
      latestViewStateRef.current.scrollTop = currentScrollTop;
      capturedOnClickAtRef.current = Date.now();
      saveStorefrontViewState(
        {
          ...latestViewStateRef.current,
          scrollTop: currentScrollTop,
        },
        true
      );
    };
    document.addEventListener('click', onDocumentClick, true);
    return () => {
      document.removeEventListener('click', onDocumentClick, true);
    };
  }, []);

  // Fallback capture on unmount when navigating to /producto/:slug programmatically
  useLayoutEffect(() => {
    return () => {
      if (typeof window === 'undefined') return;
      if (!window.location.pathname.startsWith('/producto/')) return;
      if (Date.now() - capturedOnClickAtRef.current < 1000) return;
      saveStorefrontViewState(
        {
          ...latestViewStateRef.current,
          scrollTop: latestViewStateRef.current.scrollTop,
        },
        true
      );
    };
  }, []);

  // Restore scrollTop synchronously before paint once products are rendered
  useLayoutEffect(() => {
    if (!restoreState || hasRestoredScrollRef.current) return;
    if (loading || isHeroStageHidden) return;
    if (products.length === 0) return;
    const scrollEl = scrollContainerRef.current;
    if (!scrollEl) return;
    scrollEl.scrollTop = restoreState.scrollTop;
    latestViewStateRef.current.scrollTop = restoreState.scrollTop;
    hasRestoredScrollRef.current = true;
    clearPendingStorefrontRestore();
  }, [isHeroStageHidden, loading, products.length, restoreState]);

  // Preload catalog cover images during idle slices (no setState, async decode)
  useEffect(() => {
    if (loading || isHeroStageHidden || products.length === 0) return;
    if (typeof window === 'undefined') return;

    const pendingUrls: string[] = [];
    for (const product of products) {
      const url = product.images[0]?.secureUrl;
      if (!url || !url.startsWith('https://') || preloadedCatalogUrls.has(url)) continue;
      if (!pendingUrls.includes(url)) pendingUrls.push(url);
    }
    if (pendingUrls.length === 0) return;

    let cancelled = false;
    let index = 0;
    let idleId: number | null = null;
    let timeoutId: number | null = null;

    const win = window as Window & {
      requestIdleCallback?: (cb: (deadline: { timeRemaining: () => number }) => void, opts?: { timeout?: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    const scheduleNext = () => {
      if (cancelled || index >= pendingUrls.length) return;
      if (typeof win.requestIdleCallback === 'function') {
        idleId = win.requestIdleCallback(runBatch, { timeout: 1500 });
      } else {
        timeoutId = window.setTimeout(() => runBatch({ timeRemaining: () => 12 }), 120);
      }
    };

    const runBatch = (deadline: { timeRemaining: () => number }) => {
      if (cancelled) return;
      const start = performance.now();
      while (
        index < pendingUrls.length &&
        (deadline.timeRemaining() > 4 || performance.now() - start < 8)
      ) {
        const rawUrl = pendingUrls[index++];
        if (preloadedCatalogUrls.has(rawUrl)) continue;
        preloadedCatalogUrls.add(rawUrl);
        const img = new window.Image();
        img.decoding = 'async';
        img.referrerPolicy = 'no-referrer';
        img.sizes = CATALOG_CARD_IMG_SIZES;
        const srcSet = buildCloudinarySrcSet(rawUrl, undefined, { trim: true });
        if (srcSet) img.srcset = srcSet;
        img.src = buildCloudinaryUrl(rawUrl, CATALOG_CARD_IMG_WIDTH, { trim: true });

        const markReady = () => {
          markImageUrlLoaded(rawUrl, CATALOG_CARD_IMG_WIDTH, true);
          if (typeof img.decode === 'function') {
            img.decode().catch(() => {});
          }
        };

        if (img.complete && img.naturalWidth > 0) {
          markReady();
        } else {
          img.addEventListener('load', markReady, { once: true });
        }
      }
      scheduleNext();
    };

    scheduleNext();

    return () => {
      cancelled = true;
      if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [isHeroStageHidden, loading, products]);

  const handleFocusSearch = () => {
    setBottomTab('search');
    setSearchOpen(true);
    if (!categoryBarStuck) {
      catalogSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.setTimeout(() => searchInputRef.current?.focus({ preventScroll: true }), 260);
    } else {
      window.setTimeout(() => searchInputRef.current?.focus({ preventScroll: true }), 80);
    }
  };

  const handleScrollTop = () => {
    setBottomTab('home');
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBottomNav = (key: BottomNavKey) => {
    if (key === 'home') {
      handleScrollTop();
    } else if (key === 'search') {
      handleFocusSearch();
    } else if (key === 'favorites') {
      setBottomTab('favorites');
      setFavoritesOpen(true);
    } else if (key === 'profile') {
      setBottomTab('profile');
      setProfileOpen(true);
    }
  };

  const heroFavored = heroProduct ? isFavorite(heroProduct.id) : false;

  const handleHeroFavoriteClick = (
    event: ReactMouseEvent<HTMLButtonElement>,
    controls: ReturnType<typeof useAnimationControls>
  ) => {
    if (!heroProduct) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const willSave = !heroFavored;
    const itemKey = `fav:${heroProduct.id}`;
    toggleFavorite(heroProduct.id);
    if (willSave) {
      void controls.start({
        scale: [1, 0.8, 1.25, 1],
        transition: { duration: 0.36, times: [0, 0.25, 0.65, 1], ease: 'easeOut' },
      });
      flyTo({
        from: rect,
        target: 'favorites',
        itemKey,
        delta: 1,
        content: <FlyingHeartContent />,
      });
    } else {
      breakFavorite({ itemKey });
    }
  };

  const renderPromoThumbnails = (positionClassName: string) => {
    if (!isPromoHero || !heroProduct) return null;
    return (
      <div
        className={`absolute top-1/2 -translate-y-1/2 z-20 max-h-full flex flex-col gap-2 overflow-y-auto overscroll-contain no-scrollbar py-1 px-0.5 ${positionClassName}`}
        style={{ touchAction: 'pan-y', WebkitOverflowScrolling: 'touch' }}
        role="listbox"
        aria-label="Productos de la promo"
      >
        {promoProducts.map((item) => {
          const isSelected = item.id === heroProduct.id;
          return (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={isSelected}
              aria-label={`Ver ${item.name}`}
              onClick={() => selectHeroProduct(item.id)}
              className="relative w-14 h-14 shrink-0 rounded-2xl p-1 transition-[border-color,opacity,transform] duration-200 active:scale-95 focus-visible:outline-2"
              style={{
                backgroundColor: 'var(--theme-chip)',
                borderStyle: 'solid',
                borderWidth: isSelected ? '2px' : '1px',
                borderColor: isSelected ? 'var(--theme-on)' : 'var(--theme-border)',
                opacity: isSelected ? 1 : 0.82,
                WebkitTapHighlightColor: 'transparent',
              }}
            >
              <ImageWithFallback
                src={item.images[0]?.secureUrl}
                alt={item.name}
                themeColor={item.themeColor}
                variant="transparent"
                shadow="none"
                loaderTone="theme"
                loaderSize="xs"
                defaultWidth={160}
                responsiveSizes="56px"
                showLoader={showHeroLoader}
                revealImage={revealHeroImage}
                className="w-full h-full flex items-center justify-center"
                imgClassName="w-full h-full object-contain select-none"
              />
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <StoreProtection className="h-[100dvh] w-full overflow-hidden flex flex-col bg-[#F4F5EC] text-[#161C17]">
      <div
        className="h-full w-full flex flex-col lg:flex-row overflow-hidden theme-transition"
        style={{
          ...(themeVars as CSSProperties),
          ...(introSync ? { backgroundColor: 'var(--theme)' } : {}),
        }}
      >

        {/* ==================== DESKTOP LEFT COLUMN (DYNAMIC THEME HERO) ==================== */}
        <aside
          className="hidden lg:flex lg:w-[45%] xl:w-[43%] h-full shrink-0 flex-col relative theme-transition overflow-visible z-30"
          style={{
            backgroundColor: 'var(--theme)',
            color: 'var(--theme-on)',
          }}
        >
          {/* Decorative organic curve (clipped to aside bounds even while intro brand is overflow-visible) */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <motion.svg
              aria-hidden="true"
              viewBox="0 0 600 600"
              initial={false}
              animate={{
                opacity: isContainerHidden ? 0 : 0.2,
                y: isContainerHidden ? 48 : 0,
              }}
              transition={
                introSync && !isContainerHidden
                  ? { duration: riseDurationSec, ease: SMOOTH_EASE }
                  : { duration: 0 }
              }
              className="pointer-events-none absolute -right-28 top-1/2 -translate-y-1/2 w-[560px] h-[560px]"
              fill="none"
            >
              <path
                d="M110 490C190 420 220 280 340 240C460 200 510 110 560 40"
                stroke="currentColor"
                strokeWidth="62"
                strokeLinecap="round"
              />
            </motion.svg>
          </div>

          <StoreHeader
            tone="theme"
            onOpenMenu={() => setMenuOpen(true)}
            onOpenCart={() => setCartOpen(true)}
            onBrandClick={handleScrollTop}
          />

          <div
            className={`flex-1 min-h-0 flex flex-col justify-between px-8 xl:px-10 pb-8 pt-2 relative z-10 ${
              isHeroStageHidden ? 'pointer-events-none' : ''
            }`}
          >
            {loading ? (
              <>
                <motion.div
                  initial={false}
                  animate={heroPopAnimate}
                  transition={heroPopTransition('title')}
                  style={heroPopStyle}
                  className="space-y-2"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="h-4 w-28 rounded-full bg-white/15" />
                    <div className="w-10 h-10 rounded-full bg-white/12 shrink-0" />
                  </div>
                  <div className="h-9 xl:h-10 w-3/4 rounded-xl bg-white/15" />
                </motion.div>

                <div className="relative flex-1 min-h-[220px] -mx-8 xl:-mx-10 flex flex-col items-center justify-center my-1 overflow-visible">
                  <div className="relative w-full h-[calc(min(45vw_-_6rem,440px,48dvh)*0.75)] xl:h-[calc(min(43vw_-_6rem,440px,48dvh)*0.75)] flex items-center justify-center overflow-visible">
                    <div
                      className={`absolute inset-0 flex items-center justify-center transition-opacity duration-200 ${
                        showHeroLoader ? 'opacity-100' : 'opacity-0 pointer-events-none'
                      }`}
                    >
                      <ChasingSquaresLoader tone="theme" size="lg" label="Cargando destacado" />
                    </div>
                  </div>
                  <div className="h-4 pt-1 shrink-0" aria-hidden="true" />
                </div>

                <div className="space-y-4">
                  <div className="h-12 flex items-end justify-between gap-3">
                    <motion.div
                      initial={introSync ? { x: '-100vw' } : false}
                      animate={heroPriceAnimate}
                      transition={heroPriceTransition}
                      style={heroPriceStyle}
                      className="h-9 w-36 rounded-xl bg-white/15"
                    />
                  </div>
                  <motion.div
                    initial={false}
                    animate={heroPopAnimate}
                    transition={heroPopTransition('button')}
                    style={heroPopStyle}
                    className="w-full h-13 rounded-full bg-white/15"
                  />
                  <div className="h-2.5 pt-1" aria-hidden="true" />
                </div>
              </>
            ) : heroProduct ? (
              <>
                <motion.div
                  initial={false}
                  animate={heroPopAnimate}
                  transition={heroPopTransition('title')}
                  style={heroPopStyle}
                  className="space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div
                      className="min-w-0 truncate text-xs font-semibold tracking-wide flex items-center gap-2"
                      style={{ color: 'var(--theme-muted)' }}
                    >
                      {isPromoHero ? (
                        <span>De la promo</span>
                      ) : (
                        <>
                          {heroProduct.badge && <span>{heroProduct.badge}</span>}
                          {heroProduct.badge && categoryMap.get(heroProduct.categoryId) && (
                            <span aria-hidden="true">·</span>
                          )}
                          {categoryMap.get(heroProduct.categoryId) && (
                            <span>
                              {getCategoryDisplayInfo(heroProduct.categoryId, categoryMap).fullLabel}
                            </span>
                          )}
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {isPromoHero && (
                        <button
                          type="button"
                          onClick={handleExitPromo}
                          aria-label="Salir de la promo"
                          title="Salir de la promo"
                          className="w-8 h-8 rounded-full flex items-center justify-center border shrink-0 transition-transform active:scale-95 hover:opacity-90"
                          style={{
                            borderColor: 'var(--theme-border)',
                            backgroundColor: 'var(--theme-chip)',
                            color: 'var(--theme-on)',
                          }}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <motion.button
                        type="button"
                        animate={desktopHeroHeartControls}
                        onClick={(e) => handleHeroFavoriteClick(e, desktopHeroHeartControls)}
                        aria-label={heroFavored ? 'Quitar de favoritos' : 'Agregar a favoritos'}
                        className="w-10 h-10 rounded-full flex items-center justify-center border shrink-0"
                        style={{
                          borderColor: 'var(--theme-border)',
                          backgroundColor: heroFavored ? 'var(--theme-soft)' : 'var(--theme-chip)',
                          color: heroFavored ? 'var(--theme-soft-on)' : 'var(--theme-on)',
                        }}
                      >
                        <Heart className={`w-4 h-4 ${heroFavored ? 'fill-current' : ''}`} />
                      </motion.button>
                    </div>
                  </div>

                  <div
                    ref={desktopTitleBoxRef}
                    className="text-3xl xl:text-4xl leading-[1.06] min-h-[2.12em]"
                  >
                    <AnimatePresence initial={false} mode="wait">
                      <motion.div
                        key={
                          isPromoHero && selectedPromo
                            ? `promo-title-${selectedPromo.id}`
                            : `title-${heroProduct.id}`
                        }
                        initial={hasHeroChanged ? { opacity: 0, y: -12 } : false}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 12 }}
                        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                      >
                        {isPromoHero && selectedPromo ? (
                          <h2
                            className="font-display text-3xl xl:text-4xl font-extrabold tracking-tight leading-[1.06] line-clamp-2 break-words"
                            style={{ color: 'var(--theme-on)' }}
                          >
                            {selectedPromo.name}
                          </h2>
                        ) : (
                          <Link
                            to={`/producto/${encodeURIComponent(heroProduct.slug)}`}
                            className="font-display text-3xl xl:text-4xl font-extrabold tracking-tight leading-[1.06] line-clamp-2 hover:opacity-90 transition-opacity break-words"
                            style={{ color: 'var(--theme-on)' }}
                          >
                            {heroProduct.name}
                          </Link>
                        )}
                      </motion.div>
                    </AnimatePresence>
                  </div>
                </motion.div>

                {/* Animated Floating Product Stage (image expands from 8px below title to below dots behind arrows & dots) */}
                <div className="relative flex-1 min-h-[220px] -mx-8 xl:-mx-10 flex flex-col items-center my-1 overflow-visible">
                  <div
                    ref={desktopStageBoxRef}
                    className="relative w-full flex-auto flex flex-col justify-end overflow-visible"
                  >
                    <div
                      className="absolute inset-x-0 bottom-0 z-10 flex items-center justify-center overflow-hidden"
                      style={{ top: desktopImageTopPull > 0 ? `-${desktopImageTopPull}px` : 0 }}
                    >
                      <AnimatePresence initial={false} mode="wait">
                        <motion.div
                          key={`shoe-${heroProduct.id}`}
                          initial={hasHeroChanged ? { opacity: 0, y: -44, scale: 0.94 } : false}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 44, scale: 0.92 }}
                          transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
                          className="w-full h-full flex items-center justify-center overflow-visible"
                        >
                          <SwipeGallery
                            images={heroProduct.images}
                            alt={heroProduct.name}
                            themeColor={heroProduct.themeColor}
                            activeIndex={heroImageIndex}
                            onIndexChange={setHeroImageIndex}
                            shadow="none"
                            trim
                            imagePosition="top"
                            defaultWidth={960}
                            responsiveSizes="42vw"
                            linkTo={`/producto/${encodeURIComponent(heroProduct.slug)}`}
                            dotTone="theme"
                            showDots={false}
                            slidePaddingClassName={
                              isPromoHero
                                ? 'py-0 pl-4 pr-[5.5rem] xl:pl-6 xl:pr-[6rem]'
                                : 'px-3 py-0'
                            }
                            resetKey={heroProduct.id}
                            showLoader={showHeroLoader}
                            revealImage={revealHeroImage}
                            imageCrossfadeMs={500}
                          />
                        </motion.div>
                      </AnimatePresence>
                    </div>

                    <div className="relative z-20 pointer-events-none w-full flex items-center justify-center overflow-visible">
                      {!isPromoHero && heroProducts.length > 1 && (
                        <motion.button
                          type="button"
                          initial={false}
                          animate={heroPopAnimate}
                          whileHover={{ scale: 1.05 }}
                          transition={heroPopTransition('nav')}
                          onClick={() => handleCycleHero(-1)}
                          aria-label="Producto anterior"
                          className="pointer-events-auto absolute left-3 xl:left-4 z-20 w-10 h-10 rounded-full flex items-center justify-center border"
                          style={{
                            borderColor: 'var(--theme-border)',
                            backgroundColor: 'var(--theme-chip)',
                            color: 'var(--theme-on)',
                            ...heroPopStyle,
                          }}
                        >
                          <ChevronLeft className="w-5 h-5" />
                        </motion.button>
                      )}

                      <div
                        aria-hidden="true"
                        className="w-full h-[calc(min(45vw_-_6rem,440px,48dvh)*0.75)] xl:h-[calc(min(43vw_-_6rem,440px,48dvh)*0.75)]"
                      />

                      {isPromoHero
                        ? renderPromoThumbnails('pointer-events-auto right-3 xl:right-4')
                        : heroProducts.length > 1 && (
                            <motion.button
                              type="button"
                              initial={false}
                              animate={heroPopAnimate}
                              whileHover={{ scale: 1.05 }}
                              transition={heroPopTransition('nav')}
                              onClick={() => handleCycleHero(1)}
                              aria-label="Producto siguiente"
                              className="pointer-events-auto absolute right-3 xl:right-4 z-20 w-10 h-10 rounded-full flex items-center justify-center border"
                              style={{
                                borderColor: 'var(--theme-border)',
                                backgroundColor: 'var(--theme-chip)',
                                color: 'var(--theme-on)',
                                ...heroPopStyle,
                              }}
                            >
                              <ChevronRight className="w-5 h-5" />
                            </motion.button>
                          )}
                    </div>

                    {/* Photo Dots Row */}
                    <motion.div
                      initial={false}
                      animate={heroPopAnimate}
                      transition={heroPopTransition('nav')}
                      style={heroPopStyle}
                      className="relative z-20 pointer-events-none h-4 pt-1 flex items-center justify-center gap-1.5 shrink-0"
                    >
                      {heroProduct.images.length > 1 &&
                        heroProduct.images.map((img, idx) => {
                          const isCurrent = idx === heroImageIndex;
                          return (
                            <button
                              key={`d-dot-${img.secureUrl}-${idx}`}
                              type="button"
                              onClick={() => setHeroImageIndex(idx)}
                              aria-label={`Ver foto ${idx + 1} de ${heroProduct.images.length}`}
                              className="pointer-events-auto h-1.5 rounded-full transition-all duration-300 ease-out"
                              style={{
                                width: isCurrent ? '24px' : '7px',
                                backgroundColor: isCurrent
                                  ? 'var(--theme-on)'
                                  : 'var(--theme-border)',
                              }}
                            />
                          );
                        })}
                    </motion.div>
                  </div>

                  <div aria-hidden="true" className="w-full flex-auto min-h-0 pointer-events-none" />
                </div>

                {/* Purchase Controls */}
                <div className="space-y-4">
                  <div className="relative z-30 flex items-end justify-between gap-3 min-w-0 h-12">
                    <motion.div
                      initial={introSync ? { x: '-100vw' } : false}
                      animate={heroPriceAnimate}
                      transition={heroPriceTransition}
                      style={heroPriceStyle}
                      className="shrink-0 flex flex-col justify-end"
                    >
                      <PriceTag
                        product={heroProduct}
                        priceColor={settings.priceColor}
                        offerPriceColor={settings.offerPriceColor}
                        heroPriceColor={settings.heroPriceColor}
                        backgroundColor={HERO_PRICE_REFERENCE_BG}
                        size="xl"
                        hero
                      />
                    </motion.div>
                  </div>

                  <motion.div
                    initial={false}
                    animate={heroPopAnimate}
                    transition={heroPopTransition('button')}
                    style={heroPopStyle}
                  >
                    <Link
                      to={`/producto/${encodeURIComponent(heroProduct.slug)}`}
                      className="w-full h-13 rounded-full text-sm font-bold inline-flex items-center justify-center gap-2 transition-transform active:scale-[0.99] shadow-[0_12px_24px_rgba(0,0,0,0.16)]"
                      style={{
                        backgroundColor: 'var(--theme-soft)',
                        color: 'var(--theme-soft-on)',
                      }}
                    >
                      <ShoppingBag className="w-4 h-4" />
                      <span>Ver producto</span>
                    </Link>
                  </motion.div>

                  {isPromoHero ? (
                    <div className="h-2.5 pt-1" aria-hidden="true" />
                  ) : (
                    heroProducts.length > 1 && (
                      <motion.div
                        initial={false}
                        animate={heroPopAnimate}
                        transition={heroPopTransition('nav')}
                        style={heroPopStyle}
                        className="flex items-center justify-center gap-1.5 pt-1"
                      >
                        {heroProducts.slice(0, 8).map((p) => {
                          const isCurrent = p.id === heroProduct.id;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => selectHeroProduct(p.id)}
                              aria-label={`Ver ${p.name}`}
                              className="h-1.5 rounded-full transition-all duration-300"
                              style={{
                                width: isCurrent ? '24px' : '7px',
                                backgroundColor: isCurrent
                                  ? 'var(--theme-on)'
                                  : 'var(--theme-border)',
                              }}
                            />
                          );
                        })}
                      </motion.div>
                    )
                  )}
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center space-y-3">
                <h1
                  className="font-display text-5xl font-extrabold tracking-tight"
                  style={{ color: 'var(--theme-on)' }}
                >
                  JU LU HOGAR
                </h1>
                <p
                  className="text-base font-medium"
                  style={{ color: 'var(--theme-muted)' }}
                >
                  Electrónica y accesorios para la casa
                </p>
              </div>
            )}
          </div>
        </aside>

        {/* ==================== MAIN SINGLE SCROLL CONTAINER ==================== */}
        <div
          ref={scrollContainerRef}
          className={`flex-1 min-w-0 min-h-0 h-full overflow-x-hidden overscroll-contain text-[#161C17] flex flex-col ${
            isHeroStageHidden ? 'overflow-hidden' : 'overflow-y-auto'
          }`}
          style={{ backgroundColor: isHeroStageHidden ? 'var(--theme)' : '#F4F5EC' }}
        >
          {/* STICKY MOBILE HEADER (direct child of scroll container so it stays pinned with var(--theme)) */}
          <StoreHeader
            headerRef={mobileHeaderRef}
            tone="theme"
            sticky
            className="lg:hidden"
            onOpenMenu={() => setMenuOpen(true)}
            onOpenCart={() => setCartOpen(true)}
            onBrandClick={handleScrollTop}
          />

          {/* MOBILE HERO (single scroll, seamless organic arch into cream) */}
          <div
            className="lg:hidden relative theme-transition flex flex-col"
            style={{
              backgroundColor: 'var(--theme)',
              color: 'var(--theme-on)',
              minHeight:
                mobileScrollHeight > 0
                  ? `${Math.max(0, mobileScrollHeight - mobileHeaderHeight + 24)}px`
                  : undefined,
            }}
          >
            <div
              className={`flex-1 flex flex-col px-4 pt-2 pb-10 space-y-4 ${
                isHeroStageHidden ? 'pointer-events-none' : ''
              }`}
            >
              {loading ? (
                <>
                  <motion.div
                    initial={false}
                    animate={heroPopAnimate}
                    transition={heroPopTransition('title')}
                    style={heroPopStyle}
                    className="flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="h-3.5 w-24 rounded-full bg-white/15" />
                      <div className="h-8 sm:h-9 w-3/4 rounded-xl bg-white/15" />
                    </div>
                    <div className="w-10 h-10 rounded-full bg-white/12 shrink-0" />
                  </motion.div>

                  <div className="relative -mx-4 flex-1 flex flex-col items-center justify-center overflow-visible">
                    <div className="relative w-full h-[calc(min(100vw_-_6rem,340px)*0.75)] sm:h-[calc(min(100vw_-_8rem,384px)*0.75)] flex items-center justify-center overflow-visible">
                      <div
                        className={`absolute inset-0 flex items-center justify-center transition-opacity duration-200 ${
                          showHeroLoader ? 'opacity-100' : 'opacity-0 pointer-events-none'
                        }`}
                      >
                        <ChasingSquaresLoader tone="theme" size="lg" label="Cargando destacado" />
                      </div>
                    </div>
                    <div className="h-4 pt-1 shrink-0" aria-hidden="true" />
                  </div>

                  <div className="h-10 flex items-end justify-between gap-3">
                    <motion.div
                      initial={introSync ? { x: '-100vw' } : false}
                      animate={heroPriceAnimate}
                      transition={heroPriceTransition}
                      style={heroPriceStyle}
                      className="h-8 w-28 rounded-xl bg-white/15"
                    />
                  </div>

                  <motion.div
                    initial={false}
                    animate={heroPopAnimate}
                    transition={heroPopTransition('button')}
                    style={heroPopStyle}
                    className="w-full h-12 rounded-full bg-white/15"
                  />
                </>
              ) : heroProduct ? (
                <>
                  <motion.div
                    initial={false}
                    animate={heroPopAnimate}
                    transition={heroPopTransition('title')}
                    style={heroPopStyle}
                    className="flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <p
                        className="text-[11px] font-semibold tracking-wide truncate h-4"
                        style={{ color: 'var(--theme-muted)' }}
                      >
                        {isPromoHero ? (
                          'De la promo'
                        ) : heroProduct.badge || categoryMap.get(heroProduct.categoryId) ? (
                          <>
                            {heroProduct.badge}
                            {heroProduct.badge && categoryMap.get(heroProduct.categoryId)
                              ? ' · '
                              : ''}
                            {getCategoryDisplayInfo(heroProduct.categoryId, categoryMap).fullLabel}
                          </>
                        ) : (
                          '\u00A0'
                        )}
                      </p>
                      <div
                        ref={mobileTitleBoxRef}
                        className="text-2xl sm:text-3xl leading-tight min-h-[2.5em]"
                      >
                        <AnimatePresence initial={false} mode="wait">
                          <motion.div
                            key={
                              isPromoHero && selectedPromo
                                ? `m-promo-title-${selectedPromo.id}`
                                : `m-title-${heroProduct.id}`
                            }
                            initial={hasHeroChanged ? { opacity: 0, y: -10 } : false}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: 10 }}
                            transition={{ duration: 0.3 }}
                          >
                            {isPromoHero && selectedPromo ? (
                              <h2
                                className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight line-clamp-2 break-words"
                                style={{ color: 'var(--theme-on)' }}
                              >
                                {selectedPromo.name}
                              </h2>
                            ) : (
                              <Link
                                to={`/producto/${encodeURIComponent(heroProduct.slug)}`}
                                className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight line-clamp-2 break-words"
                                style={{ color: 'var(--theme-on)' }}
                              >
                                {heroProduct.name}
                              </Link>
                            )}
                          </motion.div>
                        </AnimatePresence>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {isPromoHero && (
                        <button
                          type="button"
                          onClick={handleExitPromo}
                          aria-label="Salir de la promo"
                          title="Salir de la promo"
                          className="w-8 h-8 rounded-full flex items-center justify-center border shrink-0 transition-transform active:scale-95 hover:opacity-90"
                          style={{
                            borderColor: 'var(--theme-border)',
                            backgroundColor: 'var(--theme-chip)',
                            color: 'var(--theme-on)',
                          }}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <motion.button
                        type="button"
                        animate={mobileHeroHeartControls}
                        onClick={(e) => handleHeroFavoriteClick(e, mobileHeroHeartControls)}
                        aria-label={heroFavored ? 'Quitar de favoritos' : 'Agregar a favoritos'}
                        className="w-10 h-10 rounded-full flex items-center justify-center border shrink-0"
                        style={{
                          borderColor: 'var(--theme-border)',
                          backgroundColor: heroFavored ? 'var(--theme-soft)' : 'var(--theme-chip)',
                          color: heroFavored ? 'var(--theme-soft-on)' : 'var(--theme-on)',
                        }}
                      >
                        <Heart className={`w-4 h-4 ${heroFavored ? 'fill-current' : ''}`} />
                      </motion.button>
                    </div>
                  </motion.div>

                  {/* Mobile Floating Product Stage (image expands from 8px below title to below dots behind arrows & dots) */}
                  <div className="relative -mx-4 flex-1 flex flex-col items-center overflow-visible">
                    <div
                      ref={mobileStageBoxRef}
                      className="relative w-full flex-auto flex flex-col justify-end overflow-visible"
                    >
                      <div
                        className="absolute inset-x-0 bottom-0 z-10 flex items-center justify-center overflow-hidden"
                        style={{ top: mobileImageTopPull > 0 ? `-${mobileImageTopPull}px` : 0 }}
                      >
                        <AnimatePresence initial={false} mode="wait">
                          <motion.div
                            key={`m-shoe-${heroProduct.id}`}
                            initial={hasHeroChanged ? { opacity: 0, y: -36, scale: 0.94 } : false}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: 36, scale: 0.92 }}
                            transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                            className="w-full h-full flex items-center justify-center overflow-visible"
                          >
                            <SwipeGallery
                              images={heroProduct.images}
                              alt={heroProduct.name}
                              themeColor={heroProduct.themeColor}
                              activeIndex={heroImageIndex}
                              onIndexChange={setHeroImageIndex}
                              shadow="none"
                              trim
                              imagePosition="top"
                              defaultWidth={760}
                              responsiveSizes="90vw"
                              linkTo={`/producto/${encodeURIComponent(heroProduct.slug)}`}
                              dotTone="theme"
                              showDots={false}
                              slidePaddingClassName={
                                isPromoHero
                                  ? 'py-0 pl-3 pr-[5.25rem] sm:pl-6 sm:pr-[5.75rem]'
                                  : 'px-2.5 py-0'
                              }
                              resetKey={heroProduct.id}
                              showLoader={showHeroLoader}
                              revealImage={revealHeroImage}
                              imageCrossfadeMs={500}
                            />
                          </motion.div>
                        </AnimatePresence>
                      </div>

                      <div className="relative z-20 pointer-events-none w-full flex items-center justify-center overflow-visible">
                        {!isPromoHero && heroProducts.length > 1 && (
                          <motion.button
                            type="button"
                            initial={false}
                            animate={heroPopAnimate}
                            transition={heroPopTransition('nav')}
                            onClick={() => handleCycleHero(-1)}
                            aria-label="Producto anterior"
                            className="pointer-events-auto absolute left-2.5 z-20 w-9 h-9 rounded-full flex items-center justify-center border"
                            style={{
                              borderColor: 'var(--theme-border)',
                              backgroundColor: 'var(--theme-chip)',
                              color: 'var(--theme-on)',
                              ...heroPopStyle,
                            }}
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </motion.button>
                        )}

                        <div
                          aria-hidden="true"
                          className="w-full h-[calc(min(100vw_-_6rem,340px)*0.75)] sm:h-[calc(min(100vw_-_8rem,384px)*0.75)]"
                        />

                        {isPromoHero
                          ? renderPromoThumbnails('pointer-events-auto right-3 sm:right-4')
                          : heroProducts.length > 1 && (
                              <motion.button
                                type="button"
                                initial={false}
                                animate={heroPopAnimate}
                                transition={heroPopTransition('nav')}
                                onClick={() => handleCycleHero(1)}
                                aria-label="Producto siguiente"
                                className="pointer-events-auto absolute right-2.5 z-20 w-9 h-9 rounded-full flex items-center justify-center border"
                                style={{
                                  borderColor: 'var(--theme-border)',
                                  backgroundColor: 'var(--theme-chip)',
                                  color: 'var(--theme-on)',
                                  ...heroPopStyle,
                                }}
                              >
                                <ChevronRight className="w-4 h-4" />
                              </motion.button>
                            )}
                      </div>

                      {/* Mobile Photo Dots Row */}
                      <motion.div
                        initial={false}
                        animate={heroPopAnimate}
                        transition={heroPopTransition('nav')}
                        style={heroPopStyle}
                        className="relative z-20 pointer-events-none h-4 pt-1 flex items-center justify-center gap-1.5 shrink-0"
                      >
                        {heroProduct.images.length > 1 &&
                          heroProduct.images.map((img, idx) => {
                            const isCurrent = idx === heroImageIndex;
                            return (
                              <button
                                key={`m-dot-${img.secureUrl}-${idx}`}
                                type="button"
                                onClick={() => setHeroImageIndex(idx)}
                                aria-label={`Ver foto ${idx + 1} de ${heroProduct.images.length}`}
                                className="pointer-events-auto h-1.5 rounded-full transition-all duration-300 ease-out"
                                style={{
                                  width: isCurrent ? '24px' : '7px',
                                  backgroundColor: isCurrent
                                    ? 'var(--theme-on)'
                                    : 'var(--theme-border)',
                                }}
                              />
                            );
                          })}
                      </motion.div>
                    </div>

                    <div aria-hidden="true" className="w-full flex-auto min-h-0 pointer-events-none" />
                  </div>

                  {/* Single row: large Price on left, minimal Orders block on right */}
                  <div className="relative z-30 flex items-end justify-between gap-3 min-w-0 h-12 mb-2!">
                    <motion.div
                      initial={introSync ? { x: '-100vw' } : false}
                      animate={heroPriceAnimate}
                      transition={heroPriceTransition}
                      style={heroPriceStyle}
                      className="shrink-0 flex flex-col justify-end"
                    >
                      <PriceTag
                        product={heroProduct}
                        priceColor={settings.priceColor}
                        offerPriceColor={settings.offerPriceColor}
                        heroPriceColor={settings.heroPriceColor}
                        backgroundColor={HERO_PRICE_REFERENCE_BG}
                        size="lg"
                        hero
                      />
                    </motion.div>
                  </div>

                  <motion.div
                    initial={false}
                    animate={heroPopAnimate}
                    transition={heroPopTransition('button')}
                    style={heroPopStyle}
                  >
                    <Link
                      to={`/producto/${encodeURIComponent(heroProduct.slug)}`}
                      className="w-full h-12 rounded-full text-sm font-bold inline-flex items-center justify-center gap-2 active:scale-[0.99] transition-transform shadow-[0_10px_20px_rgba(0,0,0,0.16)]"
                      style={{
                        backgroundColor: 'var(--theme-soft)',
                        color: 'var(--theme-soft-on)',
                      }}
                    >
                      <ShoppingBag className="w-4 h-4" />
                      <span>Ver producto</span>
                    </Link>
                  </motion.div>
                </>
              ) : (
                <div className="py-12 text-center space-y-2">
                  <h1 className="font-display text-3xl font-extrabold tracking-tight">
                    JU LU HOGAR
                  </h1>
                  <p className="text-sm" style={{ color: 'var(--theme-muted)' }}>
                    Electrónica y accesorios para la casa
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* RISING CREAM SHEET (Arch + Desktop Top Bar + Categorías + Productos) */}
          <motion.div
            ref={creamSheetRef}
            initial={false}
            animate={introSync ? { y: isContainerHidden ? creamRiseOffset : 0 } : { y: 0 }}
            transition={
              introSync && !isContainerHidden && intro.step === 3
                ? { duration: riseDurationSec, ease: SMOOTH_EASE }
                : { duration: 0 }
            }
            onAnimationComplete={(definition) => {
              const settled =
                !isContainerHidden &&
                typeof definition === 'object' &&
                definition !== null &&
                'y' in definition &&
                (definition as { y?: unknown }).y === 0;
              if (settled && creamSheetRef.current) {
                creamSheetRef.current.style.removeProperty('transform');
                creamSheetRef.current.style.removeProperty('will-change');
              }
            }}
            style={isHeroStageHidden ? { willChange: 'transform' } : undefined}
            className="flex-1 flex flex-col"
          >
            {/* Organic curved transition into cream sheet */}
            <div className="lg:hidden h-7 w-full bg-[#F4F5EC] rounded-t-[28px] -mt-4 shrink-0" />

            {/* DESKTOP RIGHT-COLUMN TOP BAR */}
            <div className="hidden lg:flex sticky top-0 z-20 h-16 px-8 items-center justify-between gap-4 bg-[#F4F5EC]/92 backdrop-blur-md border-b border-[#161C17]/6 shrink-0">
              <h2 className="font-display text-xl font-bold text-[#161C17]">
                Catálogo
              </h2>
              <div className="flex items-center gap-3">
                <div className="relative">
                  <motion.button
                    type="button"
                    animate={desktopFavBounceControls}
                    onClick={() => setFavoritesOpen(true)}
                    className={`h-10 px-4 rounded-full border text-xs font-semibold inline-flex items-center gap-2 transition-colors duration-200 ${
                      favArrival.highlighted
                        ? 'bg-[#E11D48]/10 border-[#E11D48] text-[#E11D48]'
                        : 'bg-[#FBFBF7] border-[#161C17]/10 text-[#161C17] hover:bg-[#161C17]/5'
                    }`}
                  >
                    <span data-fly-target="favorites" className="relative block w-4 h-4 shrink-0">
                      {favArrival.breaking ? (
                        <span className="absolute inset-0">
                          <BrokenHeartIcon key={favArrival.breakingId} className="w-4 h-4" />
                        </span>
                      ) : (
                        <motion.span
                          animate={desktopFavIconControls}
                          className="absolute inset-0 flex items-center justify-center will-change-[transform,opacity]"
                        >
                          <Heart
                            className={`w-4 h-4 transition-colors duration-200 ${
                              favArrival.highlighted ? 'fill-[#E11D48] text-[#E11D48]' : ''
                            }`}
                          />
                        </motion.span>
                      )}
                    </span>
                    <span>Favoritos</span>
                    {visibleFavCount > 0 && (
                      <motion.span
                        animate={desktopFavCountControls}
                        className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold tabular-nums transition-colors duration-200 ${
                          favArrival.highlighted
                            ? 'bg-[#E11D48] text-white'
                            : 'bg-[#161C17] text-[#FBFBF7]'
                        }`}
                      >
                        {visibleFavCount}
                      </motion.span>
                    )}
                  </motion.button>

                  <AnimatePresence>
                    {favArrival.highlighted && (
                      <motion.span
                        key={`desktop-guardado-${favArrival.arrivalCount}`}
                        initial={{ opacity: 0, y: -4, scale: 0.92 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 4, scale: 0.92 }}
                        transition={{ duration: 0.22, ease: 'easeOut' }}
                        className="pointer-events-none absolute top-full left-1/2 -translate-x-1/2 mt-1.5 px-2.5 py-0.5 rounded-full bg-[#E11D48] text-white text-[10px] font-bold leading-tight whitespace-nowrap shadow-md"
                      >
                        Guardado
                      </motion.span>
                    )}
                  </AnimatePresence>
                </div>
                <button
                  type="button"
                  onClick={() => setProfileOpen(true)}
                  className="h-10 px-4 rounded-full bg-[#FBFBF7] border border-[#161C17]/10 text-xs font-semibold text-[#161C17] hover:bg-[#161C17]/5 transition-colors"
                >
                  Perfil
                </button>
                {isNotifSignedIn && (
                  <button
                    type="button"
                    onClick={openNotifications}
                    aria-label={`Notificaciones (${notifUnreadCount} sin leer)`}
                    className="relative w-10 h-10 rounded-full bg-[#FBFBF7] border border-[#161C17]/10 text-[#161C17] flex items-center justify-center hover:bg-[#161C17]/5 transition-colors"
                  >
                    <Bell className="w-4 h-4" />
                    {notifUnreadCount > 0 && (
                      <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#161C17] text-[#FBFBF7] text-[10px] font-bold tabular-nums flex items-center justify-center leading-none">
                        {notifUnreadCount > 99 ? '99+' : notifUnreadCount}
                      </span>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCartOpen(true)}
                  className="h-10 px-4 rounded-full bg-[#161C17] text-[#FBFBF7] text-xs font-semibold inline-flex items-center gap-2 hover:opacity-92 transition-opacity"
                >
                  <ShoppingBag className="w-4 h-4" />
                  <span className="tabular-nums">Carrito ({cartCount})</span>
                </button>
              </div>
            </div>

            {/* ==================== CREAM CATALOG SHEET ==================== */}
            <section
              ref={catalogSectionRef}
              id="catalogo"
              className="flex-1 bg-[#F4F5EC] -mt-px lg:mt-0 px-4 sm:px-6 lg:px-8 pt-2 lg:pt-6 pb-8"
              style={
                {
                  '--mobile-header-h': `${mobileHeaderHeight}px`,
                } as CSSProperties
              }
            >
            {/* Title & Count Row (scrolls naturally under header when sticky bar pins) */}
            <div className="flex items-center justify-between">
              <h2
                className={
                  selectedPromo
                    ? 'font-display text-lg font-bold text-[#161C17]'
                    : 'lg:hidden font-display text-lg font-bold text-[#161C17]'
                }
              >
                {selectedPromo ? 'Similares' : 'Categorías'}
              </h2>
              <span className="text-xs font-medium text-[#566057] tabular-nums ml-auto">
                {selectedPromo ? similarProducts.length : filteredProducts.length}{' '}
                {(selectedPromo ? similarProducts.length : filteredProducts.length) === 1
                  ? 'producto'
                  : 'productos'}
              </span>
            </div>

            {/* 0px sentinel to detect when the compact bar reaches the bottom of the mobile header */}
            <div ref={categoryBarSentinelRef} aria-hidden="true" className="h-0 lg:hidden" />

            {/* Sticky Compact Bar (chips + search + filters + active filter chips) */}
            <div
              className={`sticky top-[var(--mobile-header-h,60px)] lg:static z-20 -mx-4 sm:-mx-6 lg:mx-0 px-4 sm:px-6 lg:px-0 py-2.5 lg:py-0 lg:mt-2.5 space-y-2.5 bg-[#F4F5EC] transition-shadow duration-200 ${
                categoryBarStuck
                  ? 'shadow-[0_6px_18px_-12px_rgba(22,28,23,0.34)] lg:shadow-none'
                  : ''
              }`}
            >
              <div className="relative flex items-center gap-2 min-h-[42px]">
                {/* Category Pills Row */}
                <motion.div
                  animate={{
                    opacity: searchOpen ? 0.18 : 1,
                  }}
                  transition={{ duration: 0.2 }}
                  className={`flex-1 min-w-0 flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 ${
                    searchOpen ? 'pointer-events-none' : ''
                  }`}
                  role="tablist"
                  aria-label="Filtrar por categoría"
                >
                  {categoryTree.length > 0 && (
                    <>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={selectedCategoryId === 'all'}
                        onClick={() => {
                          setSelectedCategoryId('all');
                        }}
                        className={`px-4 h-10 rounded-full text-xs font-bold whitespace-nowrap shrink-0 border transition-colors ${
                          selectedCategoryId === 'all'
                            ? 'bg-[#161C17] text-[#FBFBF7] border-[#161C17]'
                            : 'bg-[#FBFBF7] text-[#161C17] border-[#161C17]/12 hover:border-[#161C17]/30'
                        }`}
                      >
                        Todos
                      </button>
                      {categoryTree.map(({ parent, subcategories }) => {
                        const isDirectActive = selectedCategoryId === parent.id;
                        const isChildActive = subcategories.some(
                          (sub) => sub.id === selectedCategoryId
                        );
                        const active = isDirectActive || isChildActive;
                        return (
                          <button
                            key={parent.id}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => {
                              setSelectedCategoryId(parent.id);
                            }}
                            className={`px-4 h-10 rounded-full text-xs font-bold whitespace-nowrap shrink-0 border transition-colors ${
                              active
                                ? 'bg-[#161C17] text-[#FBFBF7] border-[#161C17]'
                                : 'bg-[#FBFBF7] text-[#161C17] border-[#161C17]/12 hover:border-[#161C17]/30'
                            }`}
                          >
                            {parent.name}
                          </button>
                        );
                      })}
                    </>
                  )}
                </motion.div>

                {/* Spacer reserving space for search & filter triggers */}
                <div className="w-[88px] h-10 shrink-0 pb-0.5" aria-hidden="true" />

                {/* Animated Expandable Search + Filters Controls */}
                <div className="absolute inset-y-0 right-0 z-10 flex items-center justify-end gap-2 w-full pointer-events-none pb-0.5">
                  <div
                    ref={searchContainerRef}
                    className="flex-1 min-w-0 flex items-center justify-end pointer-events-none"
                  >
                    <AnimatePresence initial={false} mode="wait">
                      {searchOpen ? (
                        <motion.div
                          key="search-expanded"
                          initial={{ width: 42, opacity: 0 }}
                          animate={{ width: '100%', opacity: 1 }}
                          exit={{ width: 42, opacity: 0 }}
                          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                          className="pointer-events-auto relative h-10.5 flex items-center rounded-full bg-[#FBFBF7] border border-[#161C17]/20 shadow-sm overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setSearchQuery('');
                              setSearchOpen(false);
                            }}
                            aria-label="Cerrar búsqueda"
                            aria-expanded={true}
                            className="w-10 h-full pl-1 flex items-center justify-center text-[#566057] hover:text-[#161C17] active:scale-95 transition-all shrink-0"
                          >
                            <Search className="w-4 h-4" />
                          </button>
                          <input
                            ref={searchInputRef}
                            type="text"
                            inputMode="search"
                            enterKeyHint="search"
                            autoComplete="off"
                            autoCorrect="off"
                            spellCheck={false}
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Buscar por nombre, marca o modelo..."
                            aria-label="Buscar productos"
                            className="flex-1 min-w-0 h-full pl-0.5 pr-10 bg-transparent text-[#161C17] placeholder:text-[#566057]/80 outline-none focus:outline-none border-0"
                          />
                          {searchQuery.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setSearchQuery('');
                                searchInputRef.current?.focus({ preventScroll: true });
                              }}
                              aria-label="Borrar búsqueda"
                              className="w-8 h-8 rounded-full absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center justify-center text-[#566057] hover:bg-[#161C17]/8 active:scale-95 transition-transform"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                        </motion.div>
                      ) : (
                        <motion.button
                          key="search-collapsed"
                          type="button"
                          initial={{ scale: 0.9, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          exit={{ scale: 0.9, opacity: 0 }}
                          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSearchOpen(true);
                          }}
                          aria-label="Buscar productos"
                          aria-expanded={false}
                          className="pointer-events-auto w-10 h-10 rounded-full bg-[#FBFBF7] border border-[#161C17]/15 text-[#161C17] shadow-xs flex items-center justify-center hover:border-[#161C17]/35 active:scale-95 transition-all shrink-0"
                        >
                          <Search className="w-4 h-4" />
                        </motion.button>
                      )}
                    </AnimatePresence>
                  </div>

                  <button
                    type="button"
                    onClick={() => setFilterSheetOpen(true)}
                    aria-label={
                      activeFilterCount > 0
                        ? `Abrir filtros (${activeFilterCount} activos)`
                        : 'Abrir filtros'
                    }
                    className={`pointer-events-auto relative w-10 h-10 rounded-full border shadow-xs flex items-center justify-center active:scale-95 transition-all shrink-0 ${
                      activeFilterCount > 0
                        ? 'bg-[#161C17] text-[#FBFBF7] border-[#161C17]'
                        : 'bg-[#FBFBF7] text-[#161C17] border-[#161C17]/15 hover:border-[#161C17]/35'
                    }`}
                  >
                    <SlidersHorizontal className="w-4 h-4" />
                    {activeFilterCount > 0 && (
                      <span
                        className="absolute -top-1.5 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#FBFBF7] text-[#161C17] border border-[#161C17]/20 text-[10px] font-extrabold leading-none flex items-center justify-center shadow-xs tabular-nums"
                        aria-hidden="true"
                      >
                        {activeFilterCount}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {searchOpen && searchQuery.trim().length > 0 && (() => {
                const q = searchQuery.trim().toLowerCase();
                const matchedNodes = categoryTree
                  .map(({ parent, subcategories }) => {
                    const parentMatch = parent.name.toLowerCase().includes(q);
                    const matchedSubs = parentMatch
                      ? subcategories
                      : subcategories.filter((sub) => sub.name.toLowerCase().includes(q));
                    if (!parentMatch && matchedSubs.length === 0) return null;
                    return { parent, subcategories: matchedSubs };
                  })
                  .filter((node): node is { parent: Category; subcategories: Category[] } => Boolean(node));

                if (matchedNodes.length === 0) return null;
                return (
                  <div className="rounded-2xl bg-[#FBFBF7] border border-[#161C17]/10 p-2.5 space-y-2">
                    <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-[#566057]">
                      Categorías coincidentes
                    </p>
                    <div className="space-y-2">
                      {matchedNodes.map(({ parent, subcategories }) => (
                        <div key={`search-cat-${parent.id}`} className="space-y-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCategoryId(parent.id);
                              setSearchQuery('');
                              setSearchOpen(false);
                            }}
                            className={`px-3 h-8 rounded-full text-xs font-semibold border transition-colors ${
                              selectedCategoryId === parent.id
                                ? 'bg-[#161C17] text-[#FBFBF7] border-[#161C17]'
                                : 'bg-[#F4F5EC] text-[#161C17] border-[#161C17]/12 hover:border-[#161C17]/30'
                            }`}
                          >
                            {parent.name}
                          </button>
                          {subcategories.length > 0 && (
                            <div className="ml-2 pl-2.5 border-l-2 border-[#161C17]/15 flex flex-wrap gap-1.5">
                              {subcategories.map((sub) => (
                                <button
                                  key={`search-sub-${sub.id}`}
                                  type="button"
                                  onClick={() => {
                                    setSelectedCategoryId(sub.id);
                                    setSearchQuery('');
                                    setSearchOpen(false);
                                  }}
                                  className={`px-3 h-7 rounded-full text-xs font-semibold border transition-colors ${
                                    selectedCategoryId === sub.id
                                      ? 'bg-[#161C17] text-[#FBFBF7] border-[#161C17]'
                                      : 'bg-[#FBFBF7] text-[#566057] border-[#161C17]/12 hover:text-[#161C17]'
                                  }`}
                                >
                                  {sub.name}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {!searchOpen &&
                activeCategoryParentNode &&
                activeCategoryParentNode.subcategories.length > 0 && (
                  <div className="rounded-2xl bg-[#FBFBF7] border border-[#161C17]/10 px-3 py-2 flex items-center gap-2 overflow-x-auto no-scrollbar">
                    <span className="text-[11px] font-bold text-[#566057] whitespace-nowrap shrink-0">
                      {activeCategoryParentNode.parent.name}:
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedCategoryId(activeCategoryParentNode.parent.id)}
                      className={`px-3 h-7 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors ${
                        selectedCategoryId === activeCategoryParentNode.parent.id
                          ? 'bg-[#161C17] text-[#FBFBF7] border-[#161C17]'
                          : 'bg-[#F4F5EC] text-[#161C17] border-[#161C17]/12 hover:border-[#161C17]/30'
                      }`}
                    >
                      Todas
                    </button>
                    {activeCategoryParentNode.subcategories.map((sub) => {
                      const active = selectedCategoryId === sub.id;
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => setSelectedCategoryId(sub.id)}
                          className={`px-3 h-7 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors ${
                            active
                              ? 'bg-[#161C17] text-[#FBFBF7] border-[#161C17]'
                              : 'bg-[#FBFBF7] text-[#566057] border-[#161C17]/12 hover:text-[#161C17] hover:border-[#161C17]/30'
                          }`}
                        >
                          {sub.name}
                        </button>
                      );
                    })}
                  </div>
                )}

              {activeFilterChips.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {activeFilterChips.map((chip) => (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={chip.onRemove}
                      aria-label={`Quitar filtro ${chip.label}`}
                      className="h-7 pl-2.5 pr-2 rounded-full bg-[#FBFBF7] border border-[#161C17]/15 hover:border-[#161C17]/35 text-[11px] font-semibold text-[#161C17] inline-flex items-center gap-1.5 transition-colors"
                    >
                      {chip.colorHex && (
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-[#161C17]/20 shrink-0"
                          style={{ backgroundColor: chip.colorHex }}
                          aria-hidden="true"
                        />
                      )}
                      <span>{chip.label}</span>
                      <X className="w-3 h-3 text-[#566057]" />
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="h-7 px-2.5 rounded-full text-[11px] font-bold text-[#161C17]/80 hover:text-[#161C17] hover:bg-[#161C17]/6 transition-colors"
                  >
                    Limpiar todo
                  </button>
                </div>
              )}

            </div>

            {/* Product Grid */}
            <div className="mt-2.5 lg:mt-5">
            {loading ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 gap-3.5 sm:gap-5">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="rounded-3xl bg-[#FBFBF7] border border-[#161C17]/8 aspect-[4/5] flex flex-col overflow-hidden"
                  >
                    <div className="aspect-[4/3] w-full bg-[#F4F5EC] flex items-center justify-center">
                      <ChasingSquaresLoader tone="cream" size="md" label="Cargando producto" />
                    </div>
                    <div className="p-4 flex-1 flex flex-col justify-between">
                      <div className="space-y-2">
                        <div className="h-2.5 w-14 rounded-full bg-[#161C17]/8" />
                        <div className="h-3.5 w-4/5 rounded-full bg-[#161C17]/10" />
                      </div>
                      <div className="h-4 w-20 rounded-full bg-[#161C17]/10" />
                    </div>
                  </div>
                ))}
              </div>
            ) : loadError ? (
              <div className="rounded-3xl bg-[#FBFBF7] border border-[#161C17]/10 py-14 px-6 text-center space-y-3">
                <p className="text-sm text-[#566057]">
                  No se pudo cargar el catálogo.
                </p>
                <button
                  type="button"
                  onClick={() => setReloadNonce((n) => n + 1)}
                  className="px-5 h-10 rounded-full bg-[#161C17] text-[#FBFBF7] text-xs font-semibold"
                >
                  Reintentar
                </button>
              </div>
            ) : products.length === 0 ? (
              <div className="rounded-3xl bg-[#FBFBF7] border border-[#161C17]/10 py-16 px-6 text-center space-y-2.5">
                <ShoppingBag className="w-8 h-8 mx-auto text-[#566057]/55 stroke-[1.5]" />
                <p className="font-display text-lg font-bold text-[#161C17]">
                  Sin productos publicados
                </p>
                <p className="text-sm text-[#566057]">
                  Próximamente nuevos ingresos.
                </p>
              </div>
            ) : selectedPromo && similarProducts.length === 0 ? (
              <div className="rounded-3xl bg-[#FBFBF7] border border-[#161C17]/10 py-14 px-6 text-center space-y-3">
                <p className="text-sm text-[#566057]">
                  Por ahora no hay similares
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPromoId(null);
                    setPromoHeroProductId(null);
                  }}
                  className="px-5 h-10 rounded-full bg-[#161C17] text-[#FBFBF7] text-xs font-semibold"
                >
                  Ver todo el catálogo
                </button>
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="rounded-3xl bg-[#FBFBF7] border border-[#161C17]/10 py-14 px-6 text-center space-y-3">
                <p className="text-sm text-[#566057]">
                  No encontramos resultados para tu búsqueda.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    clearAllFilters();
                    setSearchQuery('');
                    setSearchOpen(false);
                  }}
                  className="px-5 h-10 rounded-full bg-[#161C17] text-[#FBFBF7] text-xs font-semibold"
                >
                  Limpiar filtros
                </button>
              </div>
            ) : (
              <div
                className={`grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 gap-3.5 sm:gap-5 ${
                  filteredProducts.length > 1
                    ? 'pb-7 sm:pb-0 max-sm:[&>*:nth-child(even)]:relative max-sm:[&>*:nth-child(even)]:top-[28px]'
                    : ''
                }`}
              >
                {filteredProducts.map((product, idx) => (
                  <StoreProductCard
                    key={product.id}
                    product={product}
                    categoryName={
                      getCategoryDisplayInfo(product.categoryId, categoryMap).fullLabel ||
                      undefined
                    }
                    priceColor={settings.priceColor}
                    offerPriceColor={settings.offerPriceColor}
                    defaultThemeColor={settings.defaultThemeColor}
                    index={idx}
                    onQuickPreview={(p) => {
                      selectHeroProduct(p.id);
                      if (window.innerWidth < 1024) {
                        scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                      }
                    }}
                  />
                ))}
              </div>
            )}
            </div>
            </section>
          </motion.div>
        </div>

        {/* MOBILE BOTTOM NAVIGATION */}
        <motion.div
          initial={false}
          animate={{
            y: isContainerHidden ? '100%' : '0%',
            opacity: isContainerHidden ? 0 : 1,
          }}
          transition={
            introSync && !isContainerHidden && intro.step === 3
              ? { duration: riseDurationSec, ease: SMOOTH_EASE }
              : { duration: 0 }
          }
          className={`lg:hidden shrink-0 ${isContainerHidden ? 'pointer-events-none' : ''}`}
          style={isHeroStageHidden ? { willChange: 'transform, opacity' } : undefined}
        >
          <StoreBottomNav active={bottomTab} onSelect={handleBottomNav} />
        </motion.div>
      </div>

      {/* DRAWERS */}
      <MenuDrawer
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        categories={categories}
        selectedCategoryId={selectedCategoryId}
        onSelectCategory={(id) => {
          setSelectedPromoId(null);
          setSelectedCategoryId(id);
          catalogSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }}
      />

      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        whatsappNumber={settings.whatsappNumber}
        shippingRates={settings.shippingRates}
        correoEnabled={settings.correoEnabled}
        andreaniEnabled={settings.andreaniEnabled}
        priceColor={settings.priceColor}
        offerPriceColor={settings.offerPriceColor}
      />

      <FavoritesDrawer
        open={favoritesOpen}
        onClose={() => {
          setFavoritesOpen(false);
          setBottomTab('home');
        }}
        products={products}
        priceColor={settings.priceColor}
        offerPriceColor={settings.offerPriceColor}
      />

      <CatalogFilterSheet
        open={filterSheetOpen}
        onClose={() => setFilterSheetOpen(false)}
        categories={categories}
        selectedCategoryId={selectedCategoryId}
        onSelectCategory={(id) => {
          setSelectedPromoId(null);
          setSelectedCategoryId(id);
        }}
        selectedColors={selectedColors}
        onToggleColor={toggleFilterColor}
        customColorOptions={customColorOptions}
        availableBrands={availableBrandsForCategory}
        selectedBrands={selectedBrands}
        onToggleBrand={toggleFilterBrand}
        hasAnyBrands={hasAnyBrands}
        minPriceText={minPriceText}
        maxPriceText={maxPriceText}
        onMinPriceChange={setMinPriceText}
        onMaxPriceChange={setMaxPriceText}
        priceBounds={priceBounds}
        sortOrder={sortOrder}
        onSortOrderChange={setSortOrder}
        activeFilterCount={activeFilterCount}
        resultCount={filteredProducts.length}
        onClearAll={clearAllFilters}
      />

      <ProfileDrawer
        open={profileOpen}
        onClose={() => {
          setProfileOpen(false);
          setBottomTab('home');
        }}
        instagramUrl={settings.instagramUrl}
        facebookUrl={settings.facebookUrl}
        tiktokUrl={settings.tiktokUrl}
        termsText={settings.termsText}
      />
    </StoreProtection>
  );
}
