import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AnimatePresence, motion, useAnimationControls } from 'framer-motion';
import {
  ArrowLeft,
  Bell,
  Check,
  ChevronDown,
  Heart,
  MessageCircle,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { BottomSheet } from '../components/BottomSheet';
import { ChasingSquaresLoader } from '../components/ChasingSquaresLoader';
import {
  BrokenCartIcon,
  BrokenHeartIcon,
  FlyingCartContent,
  FlyingHeartContent,
  useFlyArrival,
  useFlyTo,
} from '../components/FlyToTarget';
import { ImageWithFallback, markImageUrlLoaded } from '../components/ImageWithFallback';
import { PriceTag } from '../components/store/PriceTag';
import { CartDrawer } from '../components/store/StoreDrawers';
import { StoreProductCard } from '../components/store/StoreProductCard';
import { StoreProtection } from '../components/store/StoreProtection';
import { SwipeGallery } from '../components/store/SwipeGallery';
import { useOrderNotifications } from '../context/OrderNotificationsContext';
import { useShop } from '../context/ShopContext';
import {
  applyPromosToProduct,
  buildWhatsappUrl,
  computeDynamicThemeVars,
  formatARS,
  getColorDistance,
  getFinalPrice,
  getRelativeLuminance,
  isPromoActiveNow,
  normalizeHex,
} from '../lib/format';
import { cleanBrandValue, cleanModelValue, filterCatalogSpecs } from '../lib/brands';
import { getCategoryDisplayInfo } from '../lib/categories';
import { buildCloudinarySrcSet, buildCloudinaryUrl } from '../lib/cloudinary';
import {
  clampImageIndex,
  isTransparentColorName,
  partitionColorVariants,
  resolveProductColorHex,
  resolveVariantCircleColor,
} from '../lib/colorVariants';
import { buildHeroProducts, saveLastHero } from '../lib/heroStorage';
import { getProductAvailableStock } from '../lib/rbac';
import { getStorefrontCache, setStorefrontCache } from '../lib/storefrontCache';
import {
  getPublicCategories,
  getPublicProductBySlug,
  getPublicProducts,
  getPublicPromos,
  getPublicSettings,
  subscribePublicProducts,
  subscribePublicPromos,
  subscribePublicSettings,
} from '../services/storeService';
import {
  DEFAULT_STORE_SETTINGS,
  type Category,
  type Product,
  type Promo,
  type StoreSettings,
} from '../types/store';

function findCachedProductBySlug(slugValue: string): Product | null {
  const clean = slugValue.trim().toLowerCase();
  if (!clean) return null;
  const cached = getStorefrontCache();
  return cached.products?.find((p) => p.slug.trim().toLowerCase() === clean) ?? null;
}

export function ProductDetailPage() {
  const { slug = '' } = useParams();

  const {
    cart,
    favorites,
    addToCart,
    syncCartWithProducts,
    removeFromCart,
    isFavorite,
    toggleFavorite,
    cartCount,
  } = useShop();
  const {
    isSignedIn: isNotifSignedIn,
    unreadCount: notifUnreadCount,
    openNotifications,
  } = useOrderNotifications();

  const { flyTo, breakFavorite, breakCart, registerTargetActivator } = useFlyTo();
  const favArrival = useFlyArrival('favorites');
  const cartArrival = useFlyArrival('cart');
  const visibleFavCount = Math.max(0, favorites.length - favArrival.pending);
  const visibleCartCount = Math.max(0, cartCount - cartArrival.pending);
  const headerHeartControls = useAnimationControls();
  const favPillIconControls = useAnimationControls();
  const cartIconControls = useAnimationControls();

  const [favPillVisible, setFavPillVisible] = useState(false);
  const favPillTimerRef = useRef<number | null>(null);
  const prevFavArrivalRef = useRef(favArrival.arrivalCount);
  const prevFavBreakCompletionRef = useRef(favArrival.breakCompletionCount);
  const prevCartBreakCompletionRef = useRef(cartArrival.breakCompletionCount);

  const scheduleFavPillHide = useCallback((delayMs: number) => {
    if (favPillTimerRef.current !== null) {
      window.clearTimeout(favPillTimerRef.current);
    }
    favPillTimerRef.current = window.setTimeout(() => {
      favPillTimerRef.current = null;
      setFavPillVisible(false);
    }, delayMs);
  }, []);

  const activateFavPill = useCallback(() => {
    setFavPillVisible(true);
    scheduleFavPillHide(2200);
  }, [scheduleFavPillHide]);

  useEffect(() => {
    const unregister = registerTargetActivator('favorites', activateFavPill);
    return () => {
      unregister();
      if (favPillTimerRef.current !== null) {
        window.clearTimeout(favPillTimerRef.current);
        favPillTimerRef.current = null;
      }
    };
  }, [activateFavPill, registerTargetActivator]);

  useEffect(() => {
    if (favArrival.arrivalCount <= prevFavArrivalRef.current) {
      prevFavArrivalRef.current = favArrival.arrivalCount;
      return;
    }
    prevFavArrivalRef.current = favArrival.arrivalCount;
    setFavPillVisible(true);
    scheduleFavPillHide(1500);
    void favPillIconControls.start({
      scale: [1, 1.3, 0.9, 1.1, 1],
      transition: { duration: 0.42, ease: 'easeOut' },
    });
  }, [favArrival.arrivalCount, favPillIconControls, scheduleFavPillHide]);

  useLayoutEffect(() => {
    if (favArrival.breakCompletionCount <= prevFavBreakCompletionRef.current) {
      prevFavBreakCompletionRef.current = favArrival.breakCompletionCount;
      return;
    }
    prevFavBreakCompletionRef.current = favArrival.breakCompletionCount;
    scheduleFavPillHide(900);
    if (favArrival.breaking) return;
    favPillIconControls.set({ scale: 0.4, opacity: 0 });
    void favPillIconControls.start({
      scale: [0.4, 1.15, 1],
      opacity: [0, 1, 1],
      transition: { duration: 0.35, times: [0, 0.65, 1], ease: 'easeOut' },
    });
  }, [favArrival.breakCompletionCount, favArrival.breaking, favPillIconControls, scheduleFavPillHide]);

  useLayoutEffect(() => {
    if (cartArrival.breakCompletionCount <= prevCartBreakCompletionRef.current) {
      prevCartBreakCompletionRef.current = cartArrival.breakCompletionCount;
      return;
    }
    prevCartBreakCompletionRef.current = cartArrival.breakCompletionCount;
    if (cartArrival.breaking) return;
    cartIconControls.set({ scale: 0.4, opacity: 0, x: 0, rotate: 0 });
    void cartIconControls.start({
      scale: [0.4, 1.15, 1],
      opacity: [0, 1, 1],
      transition: { duration: 0.35, times: [0, 0.65, 1], ease: 'easeOut' },
    });
  }, [cartArrival.breakCompletionCount, cartArrival.breaking, cartIconControls]);

  const [initialCache] = useState(() => getStorefrontCache());
  const [initialCachedProduct] = useState<Product | null>(() => findCachedProductBySlug(slug));
  const [transitionsReady, setTransitionsReady] = useState(false);

  const [rawProduct, setRawProduct] = useState<Product | null>(() => initialCachedProduct);
  const [rawAllProducts, setRawAllProducts] = useState<Product[]>(
    () => initialCache.products ?? []
  );
  const [categories, setCategories] = useState<Category[]>(
    () => initialCache.categories ?? []
  );
  const [promos, setPromos] = useState<Promo[]>(() => initialCache.promos ?? []);
  const [settings, setSettings] = useState<StoreSettings>(
    () => initialCache.settings ?? DEFAULT_STORE_SETTINGS
  );
  const [loading, setLoading] = useState<boolean>(
    () => !(initialCache.hasLoaded && initialCachedProduct)
  );
  const [loadError, setLoadError] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [descriptionOpen, setDescriptionOpen] = useState(false);
  const [descriptionSettledOpen, setDescriptionSettledOpen] = useState(false);
  const [showStickyTitle, setShowStickyTitle] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [isTwoLineTitle, setIsTwoLineTitle] = useState(false);
  const [specsExpanded, setSpecsExpanded] = useState(false);

  const mainScrollRef = useRef<HTMLElement | null>(null);
  const titleHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const descriptionPanelRef = useRef<HTMLDivElement | null>(null);
  const loadedSlugRef = useRef<string>(slug);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      setTransitionsReady(true);
    });
    return () => window.cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (!descriptionOpen) {
      setDescriptionSettledOpen(false);
    }
  }, [descriptionOpen]);

  useEffect(() => {
    let active = true;
    const slugChanged = loadedSlugRef.current !== slug;
    loadedSlugRef.current = slug;

    // Scroll back to top immediately when navigating to another product
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }
    setActiveImageIndex(0);
    setDescriptionOpen(false);
    setShowStickyTitle(false);
    setSpecsExpanded(false);

    const cacheNow = getStorefrontCache();
    const cachedMatch = findCachedProductBySlug(slug);
    const hasWarmCache = Boolean(cacheNow.hasLoaded && cachedMatch);

    if (hasWarmCache && cachedMatch) {
      setRawProduct(cachedMatch);
      setCategories(cacheNow.categories ?? []);
      setSettings(cacheNow.settings ?? DEFAULT_STORE_SETTINGS);
      setRawAllProducts(cacheNow.products ?? []);
      setPromos(cacheNow.promos ?? []);
      setLoading(false);
      setLoadError(false);
    } else if (slugChanged) {
      setRawProduct(null);
      setLoading(true);
    }

    async function load() {
      if (!hasWarmCache) {
        setLoading(true);
      }
      setLoadError(false);
      try {
        const [
          loadedProduct,
          loadedCategories,
          loadedSettings,
          loadedCatalog,
          loadedPromos,
        ] = await Promise.all([
          getPublicProductBySlug(slug),
          getPublicCategories(),
          getPublicSettings(),
          getPublicProducts(),
          getPublicPromos(),
        ]);
        if (!active) return;
        setRawProduct(loadedProduct);
        setCategories(loadedCategories);
        setSettings(loadedSettings);
        setRawAllProducts(loadedCatalog);
        setPromos(loadedPromos);
        setStorefrontCache({
          settings: loadedSettings,
          categories: loadedCategories,
          products: loadedCatalog,
          promos: loadedPromos,
          hasLoaded: true,
        });

        if (loadedProduct) {
          const heroProducts = buildHeroProducts(loadedCatalog, loadedCategories);
          if (heroProducts.some((p) => p.id === loadedProduct.id)) {
            saveLastHero(loadedProduct.id, loadedProduct.themeColor);
          }
        }
      } catch {
        if (!active) return;
        if (!hasWarmCache) {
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
  }, [reloadNonce, slug]);

  useEffect(() => {
    const cleanSlug = slug.trim().toLowerCase();
    let seenInLiveSnapshot = false;
    const unsubProducts = subscribePublicProducts((nextProducts) => {
      setRawAllProducts(nextProducts);
      setStorefrontCache({ products: nextProducts });
      if (cleanSlug) {
        const liveMatch =
          nextProducts.find((p) => p.slug.trim().toLowerCase() === cleanSlug) ?? null;
        if (liveMatch) {
          seenInLiveSnapshot = true;
          setRawProduct(liveMatch);
        } else if (seenInLiveSnapshot) {
          setRawProduct(null);
        }
      }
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
  }, [slug]);

  const activePromos = useMemo(
    () => promos.filter((pr) => isPromoActiveNow(pr)),
    [promos]
  );

  const product = useMemo(
    () => (rawProduct ? applyPromosToProduct(rawProduct, activePromos) : null),
    [activePromos, rawProduct]
  );

  const allProducts = useMemo(
    () => rawAllProducts.map((p) => applyPromosToProduct(p, activePromos)),
    [activePromos, rawAllProducts]
  );

  useEffect(() => {
    const syncList = allProducts.length > 0 ? allProducts : product ? [product] : [];
    if (syncList.length > 0) {
      syncCartWithProducts(syncList);
    }
  }, [allProducts, product, syncCartWithProducts]);

  useEffect(() => {
    if (!loadError) return;
    const handleOnline = () => setReloadNonce((n) => n + 1);
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [loadError]);

  // Show product name in the sticky top bar once main heading scrolls past header
  useEffect(() => {
    const headingEl = titleHeadingRef.current;
    const rootEl = mainScrollRef.current;
    if (!product || !headingEl || !rootEl) {
      setShowStickyTitle(false);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const rootTop = entry.rootBounds?.top ?? 0;
        setShowStickyTitle(!entry.isIntersecting && entry.boundingClientRect.bottom <= rootTop + 40);
      },
      {
        root: rootEl,
        threshold: 0,
      }
    );

    observer.observe(headingEl);
    return () => observer.disconnect();
  }, [product, loading]);

  // Measure whether the product title wraps to 2+ lines at its base mobile size
  useLayoutEffect(() => {
    const el = titleHeadingRef.current;
    if (!product || !el) {
      setIsTwoLineTitle(false);
      return;
    }

    const measure = () => {
      if (window.innerWidth >= 1024) {
        setIsTwoLineTitle((prev) => (prev ? false : prev));
        return;
      }

      const remPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const baseFontPx = window.innerWidth >= 640 ? 2.25 * remPx : 1.875 * remPx;

      const prevFontSize = el.style.fontSize;
      const prevLineHeight = el.style.lineHeight;
      const prevDisplay = el.style.display;
      const prevLineClamp = el.style.webkitLineClamp;

      el.style.fontSize = `${baseFontPx}px`;
      el.style.lineHeight = '1';
      el.style.display = 'block';
      el.style.webkitLineClamp = 'unset';

      const wraps = el.getBoundingClientRect().height > baseFontPx * 1.45;

      el.style.fontSize = prevFontSize;
      el.style.lineHeight = prevLineHeight;
      el.style.display = prevDisplay;
      el.style.webkitLineClamp = prevLineClamp;

      setIsTwoLineTitle((prev) => (prev === wraps ? prev : wraps));
    };

    measure();

    const resizeTarget = el.parentElement ?? el;
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    resizeObserver?.observe(resizeTarget);
    window.addEventListener('resize', measure);

    let active = true;
    document.fonts?.ready.then(() => {
      if (active) measure();
    });

    return () => {
      active = false;
      resizeObserver?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [product, loading]);

  const categoryMap = useMemo(() => {
    const map = new Map<string, Category>();
    for (const c of categories) {
      map.set(c.id, c);
    }
    return map;
  }, [categories]);

  const categoryName = useMemo(() => {
    if (!product) return '';
    return getCategoryDisplayInfo(product.categoryId, categoryMap).fullLabel;
  }, [categoryMap, product]);

  // Related products: "Más de {marca}" (same category), fallback "Similares" by closest themeColor tone
  const relatedSection = useMemo(() => {
    if (!product) return { title: '', items: [] as Product[] };
    const others = allProducts.filter((p) => p.id !== product.id);
    if (others.length === 0) return { title: '', items: [] as Product[] };

    const sameCategory = others.filter((p) => p.categoryId === product.categoryId);
    if (sameCategory.length > 0) {
      return {
        title: categoryName ? `Más de ${categoryName}` : 'Más de esta categoría',
        items: sameCategory.slice(0, 8),
      };
    }

    const baseColor = normalizeHex(product.themeColor, '#2C3E2E');
    const byColor = [...others].sort(
      (a, b) =>
        getColorDistance(baseColor, normalizeHex(a.themeColor, '#2C3E2E')) -
        getColorDistance(baseColor, normalizeHex(b.themeColor, '#2C3E2E'))
    );
    return {
      title: 'Similares',
      items: byColor.slice(0, 8),
    };
  }, [allProducts, categoryName, product]);

  const themeColor = normalizeHex(
    product?.themeColor || settings.defaultThemeColor,
    '#2C3E2E'
  );
  const themeVars = useMemo(
    () => computeDynamicThemeVars(themeColor),
    [themeColor]
  );

  const [selectedColorIndex, setSelectedColorIndex] = useState(0);
  const [moreColorsOpen, setMoreColorsOpen] = useState(false);

  useEffect(() => {
    setSelectedColorIndex(0);
    setActiveImageIndex(0);
    setMoreColorsOpen(false);
  }, [product?.id]);

  const colorVariants = useMemo(
    () => product?.colorVariants ?? [],
    [product?.colorVariants]
  );

  const { visible: visibleColorVariants, overflow: overflowColorVariants } = useMemo(
    () => partitionColorVariants(colorVariants),
    [colorVariants]
  );

  const selectedOverflowVariant = useMemo(
    () => overflowColorVariants.find((entry) => entry.index === selectedColorIndex) ?? null,
    [overflowColorVariants, selectedColorIndex]
  );

  const activeColorVariant =
    colorVariants.length > 0
      ? colorVariants[selectedColorIndex] ?? colorVariants[0]
      : null;

  const stageCircleColor = resolveVariantCircleColor(
    themeColor,
    activeColorVariant?.color,
    selectedColorIndex,
    activeColorVariant?.hex
  );

  const effectiveImages =
    activeColorVariant && activeColorVariant.images.length > 0
      ? activeColorVariant.images
      : product?.images ?? [];

  const preloadVariantPhoto = useCallback((url: string | undefined) => {
    if (!url || !url.startsWith('https://')) return;
    const loader = new Image();
    loader.decoding = 'async';
    loader.referrerPolicy = 'no-referrer';
    const srcSet = buildCloudinarySrcSet(url);
    if (srcSet) {
      loader.sizes = '(max-width: 1024px) 100vw, 520px';
      loader.srcset = srcSet;
    }
    loader.onload = () => {
      if (typeof loader.decode === 'function') {
        loader.decode().then(
          () => markImageUrlLoaded(url, 1080),
          () => markImageUrlLoaded(url, 1080)
        );
      } else {
        markImageUrlLoaded(url, 1080);
      }
    };
    loader.src = buildCloudinaryUrl(url, 1080);
  }, []);

  useEffect(() => {
    if (colorVariants.length <= 1) return;
    for (let i = 0; i < colorVariants.length; i++) {
      if (i === selectedColorIndex) continue;
      const variantImages = colorVariants[i]?.images ?? [];
      if (variantImages.length === 0) continue;
      const targetIdx = clampImageIndex(activeImageIndex, variantImages.length);
      preloadVariantPhoto(variantImages[targetIdx]?.secureUrl);
    }
  }, [activeImageIndex, colorVariants, preloadVariantPhoto, selectedColorIndex]);

  const handleSelectColor = useCallback(
    (vIdx: number) => {
      const nextVariant = colorVariants[vIdx];
      const nextImages =
        nextVariant && nextVariant.images.length > 0
          ? nextVariant.images
          : product?.images ?? [];
      const nextIdx = clampImageIndex(activeImageIndex, nextImages.length);
      preloadVariantPhoto(nextImages[nextIdx]?.secureUrl);
      setSelectedColorIndex(vIdx);
      setActiveImageIndex(nextIdx);
    },
    [activeImageIndex, colorVariants, preloadVariantPhoto, product?.images]
  );

  useEffect(() => {
    if (effectiveImages.length > 0) {
      setActiveImageIndex((prev) => clampImageIndex(prev, effectiveImages.length));
    }
  }, [effectiveImages.length]);

  const effectiveAvailableStock = activeColorVariant
    ? activeColorVariant.stock
    : (product ? getProductAvailableStock(product) : null);

  const selectedColorName = activeColorVariant ? activeColorVariant.color : '';
  const effectiveSize = selectedColorName ? selectedColorName : 'Único';
  const activeCartKey = product ? `${product.id}__${effectiveSize}` : '';
  const productQtyInCart = product
    ? activeColorVariant
      ? cart.reduce((sum, item) => (item.key === activeCartKey ? sum + item.qty : sum), 0)
      : cart.reduce((sum, item) => (item.productId === product.id ? sum + item.qty : sum), 0)
    : 0;
  const isColorOutOfStock = effectiveAvailableStock !== null && effectiveAvailableStock <= 0;
  const isOutOfStock = isColorOutOfStock;
  const isStockLimitReached =
    effectiveAvailableStock !== null && effectiveAvailableStock > 0 && productQtyInCart >= effectiveAvailableStock;
  const isUnavailable = product?.unavailable === true || isColorOutOfStock;
  const brandLabel = cleanBrandValue(product?.brand);
  const modelLabel = cleanModelValue(product?.model);
  const productSpecs = useMemo(
    () => filterCatalogSpecs(product?.specs),
    [product?.specs]
  );
  const visibleSpecs = specsExpanded ? productSpecs : productSpecs.slice(0, 6);
  const isInCart = Boolean(activeCartKey && cart.some((item) => item.key === activeCartKey));
  const favored = product ? isFavorite(product.id) : false;

  const whatsappUrl = useMemo(() => {
    if (!product) return null;
    const colorText = selectedColorName ? ` (Color: ${selectedColorName})` : '';
    const message = `Hola, quiero consultar por "${product.name}"${colorText} (${formatARS(getFinalPrice(product))}). ${window.location.href}`;
    return buildWhatsappUrl(settings.whatsappNumber, message);
  }, [product, selectedColorName, settings.whatsappNumber]);

  const handleToggleCart = (event: ReactMouseEvent<HTMLButtonElement>) => {
    if (!product || product.unavailable || isColorOutOfStock) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const itemKey = `cart:${activeCartKey}`;
    if (isInCart) {
      removeFromCart(activeCartKey);
      breakCart({ itemKey });
      return;
    }
    if (isStockLimitReached) return;
    addToCart(product, effectiveSize, effectiveAvailableStock);
    flyTo({
      from: rect,
      target: 'cart',
      itemKey,
      delta: 1,
      content: <FlyingCartContent color={themeColor} />,
      onArrive: () => {
        void cartIconControls.start({
          x: [0, -3, 3, -2, 2, 0],
          rotate: [0, -10, 10, -6, 6, 0],
          transition: { duration: 0.42, ease: 'easeOut' },
        });
      },
    });
  };

  const handleHeaderFavoriteClick = (event: ReactMouseEvent<HTMLButtonElement>) => {
    if (!product) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const willSave = !favored;
    const itemKey = `fav:${product.id}`;
    toggleFavorite(product.id);
    if (willSave) {
      void headerHeartControls.start({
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

  const colorTransitionClass = transitionsReady
    ? 'transition-[background-color,color,border-color] duration-200'
    : 'transition-none';
  const ctaStateKey = isUnavailable ? 'unavailable' : isInCart ? 'in-cart' : 'add';

  return (
    <StoreProtection className="h-[100dvh] w-full overflow-hidden flex flex-col bg-[#FBFBF7] text-[#161C17]">
      <div
        className={`relative h-full w-full flex flex-col overflow-hidden ${
          transitionsReady ? 'theme-transition' : ''
        }`}
        style={product ? (themeVars as CSSProperties) : undefined}
      >
        {/* Transparent overlaid header respecting safe-area */}
        <header
          className={`absolute top-0 inset-x-0 z-20 pt-safe transition-colors ${
            showStickyTitle
              ? 'bg-[#FBFBF7]/94 backdrop-blur-md border-b border-[#161C17]/8 pointer-events-auto'
              : 'bg-transparent border-b border-transparent pointer-events-none'
          }`}
        >
          <div className="max-w-6xl mx-auto h-15 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3">
            <Link
              to="/"
              aria-label="Volver al catálogo"
              className="pointer-events-auto inline-flex items-center justify-center gap-2 min-w-10 h-10 px-2.5 sm:px-3 rounded-full bg-[#FBFBF7]/85 border border-[#161C17]/12 text-sm font-semibold text-[#161C17] hover:bg-[#FBFBF7] transition-colors shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
              <span className="hidden sm:inline">Catálogo</span>
            </Link>

            <div className="flex-1 min-w-0 flex justify-center px-1">
              <AnimatePresence>
                {product && showStickyTitle && (
                  <motion.span
                    key="sticky-title"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 6 }}
                    transition={{ duration: 0.22, ease: 'easeOut' }}
                    className="font-display text-sm sm:text-base font-bold text-[#161C17] truncate max-w-full"
                  >
                    {product.name}
                  </motion.span>
                )}
              </AnimatePresence>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 pointer-events-auto">
              {product && (
                <motion.button
                  type="button"
                  animate={headerHeartControls}
                  onClick={handleHeaderFavoriteClick}
                  aria-label={favored ? 'Quitar de favoritos' : 'Agregar a favoritos'}
                  className={`w-10 h-10 rounded-full flex items-center justify-center border ${colorTransitionClass} ${
                    favored
                      ? 'bg-[#161C17] border-[#161C17] text-[#FBFBF7]'
                      : 'bg-[#FBFBF7]/85 border-[#161C17]/12 text-[#161C17] hover:bg-[#FBFBF7]'
                  }`}
                >
                  <span className="relative w-4 h-4 inline-flex items-center justify-center">
                    <AnimatePresence mode="popLayout" initial={false}>
                      <motion.span
                        key={favored ? 'fav' : 'unfav'}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.2, ease: 'easeOut' }}
                        className="inline-flex items-center justify-center"
                      >
                        <Heart className={`w-4 h-4 ${favored ? 'fill-current' : ''}`} />
                      </motion.span>
                    </AnimatePresence>
                  </span>
                </motion.button>
              )}

              {isNotifSignedIn && (
                <button
                  type="button"
                  onClick={openNotifications}
                  aria-label={`Notificaciones (${notifUnreadCount} sin leer)`}
                  className="relative w-10 h-10 rounded-full flex items-center justify-center bg-[#FBFBF7]/85 border border-[#161C17]/12 text-[#161C17] hover:bg-[#FBFBF7] transition-colors"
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
                aria-label={`Abrir carrito (${visibleCartCount})`}
                className="relative w-10 h-10 rounded-full flex items-center justify-center bg-[#FBFBF7]/85 border border-[#161C17]/12 text-[#161C17] hover:bg-[#FBFBF7] transition-colors"
              >
                <span data-fly-target="cart" className="relative block w-4 h-4 shrink-0">
                  {cartArrival.breaking ? (
                    <span className="absolute inset-0">
                      <BrokenCartIcon key={cartArrival.breakingId} className="w-4 h-4" />
                    </span>
                  ) : (
                    <motion.span
                      animate={cartIconControls}
                      className="absolute inset-0 flex items-center justify-center will-change-[transform,opacity]"
                    >
                      <ShoppingBag className="w-4 h-4" />
                    </motion.span>
                  )}
                </span>
                {visibleCartCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#161C17] text-[#FBFBF7] text-[10px] font-bold tabular-nums flex items-center justify-center leading-none">
                    {visibleCartCount}
                  </span>
                )}
              </button>
            </div>
          </div>
        </header>

        {/* Floating Favorites pill (receives flying hearts without shifting layout) */}
        <AnimatePresence>
          {favPillVisible && (
            <div
              aria-live="polite"
              className="fixed top-[calc(60px+env(safe-area-inset-top,0px)+12px)] right-3 sm:right-6 z-[90] pointer-events-none"
            >
              <motion.div
                initial={{ opacity: 0, y: -14, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.94 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="relative flex flex-col items-end"
              >
                <div
                  className={`h-10 px-3.5 rounded-full border shadow-lg inline-flex items-center gap-1.5 text-xs font-bold whitespace-nowrap transition-colors duration-200 ${
                    favArrival.highlighted
                      ? 'bg-[#E11D48] border-[#E11D48] text-white'
                      : 'bg-[#FBFBF7] border-[#161C17]/15 text-[#161C17]'
                  }`}
                >
                  <span data-fly-target="favorites" className="relative block w-3.5 h-3.5 shrink-0">
                    {favArrival.breaking ? (
                      <span className="absolute inset-0">
                        <BrokenHeartIcon key={favArrival.breakingId} className="w-3.5 h-3.5" />
                      </span>
                    ) : (
                      <motion.span
                        animate={favPillIconControls}
                        className="absolute inset-0 flex items-center justify-center will-change-[transform,opacity]"
                      >
                        <Heart
                          className={`w-3.5 h-3.5 fill-current ${
                            favArrival.highlighted ? 'text-white' : 'text-[#E11D48]'
                          }`}
                        />
                      </motion.span>
                    )}
                  </span>
                  <span>Favoritos</span>
                  <span className="inline-flex items-center tabular-nums">
                    ({visibleFavCount})
                  </span>
                </div>

                <AnimatePresence>
                  {favArrival.highlighted && (
                    <motion.span
                      key={`detail-guardado-${favArrival.arrivalCount}`}
                      initial={{ opacity: 0, y: -4, scale: 0.92 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.92 }}
                      transition={{ duration: 0.22, ease: 'easeOut' }}
                      className="mt-1.5 px-2.5 py-0.5 rounded-full bg-[#E11D48] text-white text-[10px] font-bold leading-tight whitespace-nowrap shadow-md"
                    >
                      Guardado
                    </motion.span>
                  )}
                </AnimatePresence>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Single scroll container */}
        <main
          ref={mainScrollRef}
          className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain"
        >
          {loading ? (
            <div className="max-w-5xl mx-auto p-6 pt-[calc(60px+env(safe-area-inset-top,0px)+24px)] lg:pt-20 grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-6 aspect-[4/3] rounded-3xl bg-[#F4F5EC] flex items-center justify-center">
                <ChasingSquaresLoader tone="cream" size="lg" label="Cargando producto" />
              </div>
              <div className="lg:col-span-6 h-80 rounded-3xl bg-[#F4F5EC]/70 flex flex-col justify-center gap-4 p-6">
                <div className="h-5 w-24 rounded-full bg-[#161C17]/8" />
                <div className="h-9 w-4/5 rounded-2xl bg-[#161C17]/10" />
                <div className="h-11 w-full rounded-2xl bg-[#161C17]/8" />
              </div>
            </div>
          ) : loadError ? (
            <div className="max-w-md mx-auto py-24 px-6 text-center space-y-4">
              <p className="text-sm text-[#566057]">No se pudo cargar este producto.</p>
              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setReloadNonce((n) => n + 1)}
                  className="inline-flex items-center justify-center h-11 px-6 rounded-full bg-[#161C17] text-[#FBFBF7] text-xs font-semibold"
                >
                  Reintentar
                </button>
                <Link
                  to="/"
                  className="inline-flex items-center justify-center h-11 px-6 rounded-full border border-[#161C17]/15 text-[#161C17] text-xs font-semibold"
                >
                  Volver al inicio
                </Link>
              </div>
            </div>
          ) : !product ? (
            <div className="max-w-md mx-auto py-24 px-6 text-center space-y-4">
              <div className="flex justify-center">
                <ChasingSquaresLoader tone="cream" size="md" paused label="Producto no encontrado" />
              </div>
              <h1 className="font-display text-2xl font-bold text-[#161C17]">
                Producto no encontrado
              </h1>
              <Link
                to="/"
                className="inline-flex items-center justify-center h-11 px-6 rounded-full bg-[#161C17] text-[#FBFBF7] text-xs font-semibold"
              >
                Ver catálogo
              </Link>
            </div>
          ) : (
            <div className="max-w-5xl mx-auto lg:px-6 lg:pt-[calc(env(safe-area-inset-top,0px)+10px)] pb-16 space-y-8 lg:space-y-12">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-0 lg:gap-12 items-start">
                {/* Swipeable product stage with flat centered theme circle */}
                <div className="lg:col-span-6 space-y-1.5 lg:space-y-4">
                  <div className="relative w-full">
                    <div className="relative w-full h-[54dvh] min-h-[300px] max-h-[460px] lg:h-auto lg:min-h-0 lg:max-h-none lg:aspect-[10/9] flex flex-col items-center justify-center overflow-hidden lg:rounded-[32px] bg-[#FBFBF7] lg:bg-[#F4F5EC]">
                      {/* Flat centered theme circle behind product (fixed while swiping) */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 top-[calc(env(safe-area-inset-top,0px)+10px)] bottom-1 lg:inset-0 flex items-center justify-center overflow-hidden"
                      >
                        <div
                          className="w-[80%] aspect-square rounded-full"
                          style={{
                            backgroundColor: stageCircleColor,
                            opacity: 0.12,
                            transition: transitionsReady ? 'background-color 300ms ease' : 'none',
                          }}
                        />
                      </div>

                      <div className="relative z-10 w-full h-full overflow-hidden">
                        <SwipeGallery
                          images={effectiveImages}
                          alt={product.name}
                          themeColor={product.themeColor}
                          activeIndex={activeImageIndex}
                          onIndexChange={setActiveImageIndex}
                          shadow="none"
                          defaultWidth={1080}
                          responsiveSizes="(max-width: 1024px) 100vw, 520px"
                          slidePaddingClassName="px-5 pt-[calc(env(safe-area-inset-top,0px)+10px)] pb-1 lg:px-8 lg:pt-3 lg:pb-3"
                          showDots={false}
                          enableZoom
                          imageCrossfadeMs={0}
                          resetKey={product.id}
                        />
                      </div>
                    </div>

                    {/* Animated pagination pills */}
                    {effectiveImages.length > 1 && (
                      <div
                        className="flex items-center justify-center gap-1.5 pt-1.5 lg:pt-3"
                        role="tablist"
                        aria-label="Fotos del producto"
                      >
                        {effectiveImages.map((img, idx) => {
                          const isCurrent = idx === activeImageIndex;
                          return (
                            <button
                              key={`pill-${img.secureUrl}-${idx}`}
                              type="button"
                              role="tab"
                              aria-selected={isCurrent}
                              aria-label={`Ver foto ${idx + 1} de ${effectiveImages.length}`}
                              onClick={() => setActiveImageIndex(idx)}
                              className="h-1.5 rounded-full transition-all duration-300 ease-out"
                              style={{
                                width: isCurrent ? '26px' : '7px',
                                backgroundColor: isCurrent
                                  ? '#161C17'
                                  : 'rgba(22, 28, 23, 0.22)',
                              }}
                            />
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Synchronized thumbnails (desktop only) */}
                  {effectiveImages.length > 1 && (
                    <div className="hidden lg:flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-1">
                      {effectiveImages.map((img, idx) => {
                        const active = idx === activeImageIndex;
                        return (
                          <button
                            key={`${img.secureUrl}-${idx}`}
                            type="button"
                            onClick={() => setActiveImageIndex(idx)}
                            aria-label={`Imagen ${idx + 1}`}
                            aria-pressed={active}
                            className={`w-20 h-16 rounded-2xl p-1.5 border shrink-0 transition-all bg-[#F4F5EC] ${
                              active
                                ? 'border-[#161C17] opacity-100 scale-[1.03]'
                                : 'border-[#161C17]/10 opacity-65 hover:opacity-100'
                            }`}
                          >
                            <ImageWithFallback
                              src={img.secureUrl}
                              alt={`${product.name} ${idx + 1}`}
                              themeColor={product.themeColor}
                              variant="transparent"
                              defaultWidth={240}
                              className="w-full h-full flex items-center justify-center"
                              imgClassName="w-full h-full object-contain"
                            />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Details & Purchase Panel */}
                <div className="lg:col-span-6 px-5 sm:px-6 lg:px-0 pt-0 lg:pt-14 lg:space-y-6">
                  <div className="lg:space-y-2.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      {product.badge && (
                        <span
                          className={`text-[11px] font-bold px-3 py-1 rounded-full ${
                            transitionsReady ? 'theme-transition' : ''
                          }`}
                          style={{
                            backgroundColor: 'var(--theme)',
                            color: 'var(--theme-on)',
                          }}
                        >
                          {product.badge}
                        </span>
                      )}
                      {categoryName && (
                        <span className="text-xs font-medium text-[#566057]">
                          {categoryName}
                        </span>
                      )}
                    </div>

                    {/* Product Name + Description Accordion Toggle */}
                    <div className="mt-1 lg:mt-0 space-y-2">
                      <div className="flex items-center justify-between gap-3">
                        <h1
                          ref={titleHeadingRef}
                          className={`font-display font-extrabold tracking-tight leading-none text-[#161C17] break-words min-w-0 flex-1 m-0 ${
                            isTwoLineTitle
                              ? 'text-[1.6rem] line-clamp-2 lg:text-4xl lg:line-clamp-none'
                              : 'text-3xl sm:text-4xl'
                          }`}
                        >
                          {product.name}
                        </h1>

                        {product.description && (
                          <button
                            type="button"
                            onClick={() => setDescriptionOpen((prev) => !prev)}
                            aria-expanded={descriptionOpen}
                            aria-controls="product-description"
                            aria-label={
                              descriptionOpen ? 'Ocultar descripción' : 'Mostrar descripción'
                            }
                            className="w-11 h-11 text-[#161C17] flex items-center justify-center shrink-0 hover:opacity-70 active:scale-95 transition-opacity"
                          >
                            <motion.span
                              animate={{ rotate: descriptionOpen ? 180 : 0 }}
                              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                              className="flex items-center justify-center"
                            >
                              <ChevronDown className="w-5 h-5" />
                            </motion.span>
                          </button>
                        )}
                      </div>

                      {(brandLabel || modelLabel) && (
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-[#566057] min-w-0">
                          {brandLabel && (
                            <span className="min-w-0 break-words">
                              Marca:{' '}
                              <strong className="font-semibold text-[#161C17]">
                                {brandLabel}
                              </strong>
                            </span>
                          )}
                          {modelLabel && (
                            <span className="min-w-0 break-words">
                              Modelo:{' '}
                              <strong className="font-semibold text-[#161C17]">
                                {modelLabel}
                              </strong>
                            </span>
                          )}
                        </div>
                      )}

                      {colorVariants.length > 0 && (
                        <div className="space-y-2 py-1">
                          {(() => {
                            const activeSwatchHex = resolveProductColorHex(
                              activeColorVariant?.color,
                              activeColorVariant?.hex
                            );
                            const activeIsTransparent = isTransparentColorName(
                              activeColorVariant?.color
                            );
                            return (
                              <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#161C17]">
                                <span>
                                  Color:{' '}
                                  <span className="text-[#566057]">{activeColorVariant?.color}</span>
                                </span>
                                {activeSwatchHex && (
                                  <span
                                    aria-hidden="true"
                                    className={`w-3.5 h-3.5 rounded-full shrink-0 ${
                                      activeIsTransparent
                                        ? 'border border-dashed border-[#161C17]/45'
                                        : getRelativeLuminance(activeSwatchHex) > 0.72
                                          ? 'border border-[#161C17]/25'
                                          : 'border border-black/10'
                                    }`}
                                    style={{ backgroundColor: activeSwatchHex }}
                                  />
                                )}
                              </span>
                            );
                          })()}
                          <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
                            {visibleColorVariants.map(({ variant, index: vIdx }) => {
                              const isSelected = selectedColorIndex === vIdx;
                              const outOfStock = variant.stock <= 0;
                              const variantSwatchHex = resolveProductColorHex(
                                variant.color,
                                variant.hex
                              );
                              const variantIsTransparent = isTransparentColorName(variant.color);
                              return (
                                <button
                                  key={`${variant.color}-${vIdx}`}
                                  type="button"
                                  disabled={outOfStock}
                                  aria-pressed={isSelected}
                                  aria-label={
                                    outOfStock
                                      ? `${variant.color} (sin stock)`
                                      : variant.color
                                  }
                                  onClick={() => handleSelectColor(vIdx)}
                                  className={`min-w-0 flex flex-col items-center justify-center gap-1 px-1.5 py-2 rounded-xl border text-[11px] font-semibold leading-tight transition-all ${
                                    isSelected
                                      ? 'border-[#161C17] bg-[#161C17] text-[#FBFBF7]'
                                      : outOfStock
                                        ? 'border-[#161C17]/10 bg-[#161C17]/5 text-[#161C17]/35 cursor-not-allowed line-through'
                                        : 'border-[#161C17]/15 bg-[#F4F5EC] text-[#161C17] hover:border-[#161C17]/40'
                                  }`}
                                >
                                  <span
                                    className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg overflow-hidden shrink-0 flex items-center justify-center ${
                                      isSelected ? 'bg-white/15' : 'bg-[#161C17]/6'
                                    }`}
                                  >
                                    {variant.images[0]?.secureUrl ? (
                                      <ImageWithFallback
                                        src={variant.images[0].secureUrl}
                                        alt={variant.color}
                                        variant="transparent"
                                        loaderTone={isSelected ? 'dark' : 'cream'}
                                        defaultWidth={160}
                                        className="w-full h-full flex items-center justify-center"
                                        imgClassName="w-full h-full object-contain p-0.5"
                                      />
                                    ) : variantSwatchHex ? (
                                      <span
                                        aria-hidden="true"
                                        className={`w-5 h-5 rounded-full ${
                                          variantIsTransparent
                                            ? 'border border-dashed border-[#161C17]/45'
                                            : getRelativeLuminance(variantSwatchHex) > 0.72
                                              ? 'border border-[#161C17]/25'
                                              : ''
                                        }`}
                                        style={{ backgroundColor: variantSwatchHex }}
                                      />
                                    ) : null}
                                  </span>
                                  <span className="w-full truncate text-center">
                                    {variant.color}
                                  </span>
                                </button>
                              );
                            })}

                            {overflowColorVariants.length > 0 && (
                              <button
                                type="button"
                                aria-haspopup="dialog"
                                aria-expanded={moreColorsOpen}
                                aria-pressed={Boolean(selectedOverflowVariant)}
                                aria-label={
                                  selectedOverflowVariant
                                    ? `Más (+${overflowColorVariants.length}): ${selectedOverflowVariant.variant.color}`
                                    : `Más (+${overflowColorVariants.length})`
                                }
                                onClick={() => setMoreColorsOpen(true)}
                                className={`min-w-0 flex flex-col items-center justify-center gap-1 px-1.5 py-2 rounded-xl border text-[11px] font-semibold leading-tight transition-all ${
                                  selectedOverflowVariant
                                    ? 'border-[#161C17] bg-[#161C17] text-[#FBFBF7]'
                                    : 'border-[#161C17]/15 bg-[#F4F5EC] text-[#161C17] hover:border-[#161C17]/40'
                                }`}
                              >
                                {selectedOverflowVariant ? (
                                  <span className="relative w-8 h-8 sm:w-9 sm:h-9 rounded-lg overflow-hidden shrink-0 flex items-center justify-center bg-white/15">
                                    {selectedOverflowVariant.variant.images[0]?.secureUrl ? (
                                      <ImageWithFallback
                                        src={selectedOverflowVariant.variant.images[0].secureUrl}
                                        alt={selectedOverflowVariant.variant.color}
                                        variant="transparent"
                                        loaderTone="dark"
                                        defaultWidth={160}
                                        className="w-full h-full flex items-center justify-center"
                                        imgClassName="w-full h-full object-contain p-0.5"
                                      />
                                    ) : (
                                      (() => {
                                        const overflowHex = resolveProductColorHex(
                                          selectedOverflowVariant.variant.color,
                                          selectedOverflowVariant.variant.hex
                                        );
                                        return overflowHex ? (
                                          <span
                                            aria-hidden="true"
                                            className="w-5 h-5 rounded-full border border-white/25"
                                            style={{ backgroundColor: overflowHex }}
                                          />
                                        ) : (
                                          <span className="text-[11px] font-bold tabular-nums">
                                            +{overflowColorVariants.length}
                                          </span>
                                        );
                                      })()
                                    )}
                                    <span className="absolute -bottom-0.5 -right-0.5 px-1 rounded-tl-md bg-[#FBFBF7] text-[#161C17] text-[9px] font-bold leading-tight tabular-nums">
                                      +{overflowColorVariants.length}
                                    </span>
                                  </span>
                                ) : (
                                  <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg shrink-0 flex items-center justify-center bg-[#161C17]/8 text-[#161C17] text-xs font-bold tabular-nums">
                                    +{overflowColorVariants.length}
                                  </span>
                                )}
                                <span className="w-full truncate text-center">
                                  {selectedOverflowVariant
                                    ? selectedOverflowVariant.variant.color
                                    : `Más (+${overflowColorVariants.length})`}
                                </span>
                              </button>
                            )}
                          </div>

                          <BottomSheet
                            open={moreColorsOpen}
                            onClose={() => setMoreColorsOpen(false)}
                            title="Más colores"
                            variant="light"
                            zIndexClass="z-[70]"
                            maxWidthClass="max-w-md"
                            bodyClassName="px-4 py-3 pb-6"
                          >
                            <div className="space-y-2">
                              {overflowColorVariants.map(({ variant, index: vIdx }) => {
                                const isSelected = selectedColorIndex === vIdx;
                                const outOfStock = variant.stock <= 0;
                                const sheetSwatchHex = resolveProductColorHex(
                                  variant.color,
                                  variant.hex
                                );
                                const sheetIsTransparent = isTransparentColorName(variant.color);
                                return (
                                  <button
                                    key={`sheet-${variant.color}-${vIdx}`}
                                    type="button"
                                    disabled={outOfStock}
                                    aria-pressed={isSelected}
                                    onClick={() => {
                                      handleSelectColor(vIdx);
                                      setMoreColorsOpen(false);
                                    }}
                                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl border text-left transition-all ${
                                      isSelected
                                        ? 'border-[#161C17] bg-[#161C17] text-[#FBFBF7]'
                                        : outOfStock
                                          ? 'border-[#161C17]/10 bg-[#161C17]/5 text-[#161C17]/35 cursor-not-allowed'
                                          : 'border-[#161C17]/12 bg-[#F4F5EC] text-[#161C17] hover:border-[#161C17]/35'
                                    }`}
                                  >
                                    <span
                                      className={`w-11 h-11 rounded-xl overflow-hidden shrink-0 flex items-center justify-center ${
                                        isSelected ? 'bg-white/15' : 'bg-[#161C17]/6'
                                      }`}
                                    >
                                      {variant.images[0]?.secureUrl ? (
                                        <ImageWithFallback
                                          src={variant.images[0].secureUrl}
                                          alt={variant.color}
                                          variant="transparent"
                                          loaderTone={isSelected ? 'dark' : 'cream'}
                                          defaultWidth={160}
                                          className="w-full h-full flex items-center justify-center"
                                          imgClassName="w-full h-full object-contain p-1"
                                        />
                                      ) : sheetSwatchHex ? (
                                        <span
                                          aria-hidden="true"
                                          className={`w-6 h-6 rounded-full ${
                                            sheetIsTransparent
                                              ? 'border border-dashed border-[#161C17]/45'
                                              : getRelativeLuminance(sheetSwatchHex) > 0.72
                                                ? 'border border-[#161C17]/25'
                                                : ''
                                          }`}
                                          style={{ backgroundColor: sheetSwatchHex }}
                                        />
                                      ) : null}
                                    </span>
                                    <span className="flex-1 min-w-0">
                                      <span
                                        className={`block text-sm font-semibold truncate ${
                                          outOfStock ? 'line-through' : ''
                                        }`}
                                      >
                                        {variant.color}
                                      </span>
                                      <span
                                        className={`block text-xs tabular-nums ${
                                          isSelected ? 'text-[#FBFBF7]/75' : 'text-[#566057]'
                                        }`}
                                      >
                                        {outOfStock ? 'Sin stock' : `${variant.stock} disp.`}
                                      </span>
                                    </span>
                                    {isSelected && (
                                      <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </BottomSheet>
                        </div>
                      )}

                      {product.description && (
                        <AnimatePresence initial={false}>
                          {descriptionOpen && (
                            <motion.div
                              ref={descriptionPanelRef}
                              id="product-description"
                              key="desc-accordion"
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                              onAnimationStart={(definition) => {
                                const isExit =
                                  typeof definition === 'object' &&
                                  definition !== null &&
                                  'height' in definition &&
                                  (definition as { height?: unknown }).height === 0;
                                if (isExit) {
                                  setDescriptionSettledOpen(false);
                                }
                              }}
                              onAnimationComplete={(definition) => {
                                const isEnter =
                                  descriptionOpen &&
                                  typeof definition === 'object' &&
                                  definition !== null &&
                                  'height' in definition &&
                                  (definition as { height?: unknown }).height === 'auto';
                                if (isEnter) {
                                  setDescriptionSettledOpen(true);
                                  if (descriptionPanelRef.current) {
                                    descriptionPanelRef.current.style.height = 'auto';
                                  }
                                }
                              }}
                              className={
                                descriptionOpen && descriptionSettledOpen
                                  ? 'overflow-visible'
                                  : 'overflow-hidden'
                              }
                            >
                              <p className="pt-1 pb-2 text-sm leading-relaxed text-[#566057] whitespace-pre-line border-b border-[#161C17]/8">
                                {product.description}
                              </p>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      )}
                    </div>
                  </div>

                  {whatsappUrl && (
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-5 lg:mt-0 inline-flex items-center gap-2 text-xs font-bold text-[#161C17] underline underline-offset-4 decoration-[#161C17]/30 hover:decoration-[#161C17]"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>Consultar este producto por WhatsApp</span>
                    </a>
                  )}
                </div>
              </div>

              {/* Características del producto (Mercado Libre style) */}
              {productSpecs.length > 0 && (
                <section className="px-5 sm:px-6 lg:px-0 pt-6 border-t border-[#161C17]/8 space-y-3.5">
                  <h2 className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#161C17]">
                    Características del producto
                  </h2>

                  <div className="rounded-2xl border border-[#161C17]/10 overflow-hidden bg-white">
                    <table className="w-full text-sm border-collapse">
                      <tbody>
                        {visibleSpecs.map((spec, idx) => (
                          <tr
                            key={`spec-${spec.label}-${idx}`}
                            className={idx % 2 === 0 ? 'bg-[#F1F2EC]' : 'bg-white'}
                          >
                            <th
                              scope="row"
                              className="w-[42%] sm:w-[34%] px-4 py-3 text-left font-bold text-[#161C17] align-top break-words"
                            >
                              {spec.label}
                            </th>
                            <td className="px-4 py-3 text-[#566057] align-top break-words">
                              {spec.value}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {productSpecs.length > 6 && (
                    <button
                      type="button"
                      onClick={() => setSpecsExpanded((prev) => !prev)}
                      aria-expanded={specsExpanded}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#161C17] hover:opacity-75 transition-opacity"
                    >
                      <span>
                        {specsExpanded
                          ? 'Ver menos características'
                          : 'Ver todas las características'}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 transition-transform duration-200 ${
                          specsExpanded ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  )}
                </section>
              )}

              {/* Related Products ("Más de {marca}" or "Similares" by themeColor tone) */}
              {relatedSection.items.length > 0 && (
                <section className="px-5 sm:px-6 lg:px-0 pt-6 border-t border-[#161C17]/8 space-y-4">
                  <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#161C17]">
                    {relatedSection.title}
                  </h2>

                  <div
                    className={`grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-5 ${
                      relatedSection.items.length > 1
                        ? 'pb-7 sm:pb-0 max-sm:[&>*:nth-child(even)]:relative max-sm:[&>*:nth-child(even)]:top-[28px]'
                        : ''
                    }`}
                  >
                    {relatedSection.items.map((item, idx) => (
                      <StoreProductCard
                        key={`${product?.id ?? ''}-${item.id}`}
                        product={item}
                        categoryName={categoryMap.get(item.categoryId)?.name}
                        priceColor={settings.priceColor}
                        offerPriceColor={settings.offerPriceColor}
                        index={idx}
                        scrollRootRef={mainScrollRef}
                      />
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </main>

        {/* Bottom Purchase Dock (flush corner CTA on mobile; skeleton when uncached) */}
        {loading ? (
          <div
            aria-hidden="true"
            className="shrink-0 border-t border-[#161C17]/6 bg-[#FBFBF7] z-30"
          >
            <div className="max-w-5xl mx-auto flex items-stretch justify-between gap-3">
              <div className="leading-tight min-w-0 flex flex-col justify-center pl-5 sm:pl-6 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:py-2.5 lg:pb-2.5">
                <div className="hidden lg:block h-3 w-12 rounded-full bg-[#161C17]/8 mb-1.5" />
                <div className="h-7 w-28 rounded-full bg-[#161C17]/10" />
              </div>

              <div className="shrink-0 w-[54vw] max-w-[240px] sm:w-[220px] lg:w-[220px] h-[54px] lg:h-13 lg:self-center lg:my-2.5 lg:mr-6 rounded-tl-[30px] rounded-tr-none rounded-br-none rounded-bl-none lg:rounded-full bg-[#161C17]/10" />
            </div>
          </div>
        ) : product ? (
          <div className="shrink-0 border-t border-[#161C17]/6 bg-[#FBFBF7] z-30">
            <div className="max-w-5xl mx-auto flex items-stretch justify-between gap-3">
              <div className="leading-tight min-w-0 flex flex-col justify-center pl-5 sm:pl-6 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:py-2.5 lg:pb-2.5">
                <p className="hidden lg:block text-[11px] font-medium text-[#566057] mb-0.5">
                  Precio
                </p>
                <PriceTag
                  product={product}
                  priceColor={settings.priceColor}
                  offerPriceColor={settings.offerPriceColor}
                  backgroundColor="#FBFBF7"
                  size="xl"
                />
              </div>

              <button
                type="button"
                disabled={isUnavailable || (!isInCart && isStockLimitReached)}
                onClick={handleToggleCart}
                className={`shrink-0 w-[54vw] max-w-[240px] sm:w-[220px] lg:w-[220px] px-3 sm:px-5 lg:px-6 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] rounded-tl-[30px] rounded-tr-none rounded-br-none rounded-bl-none lg:self-center lg:h-13 lg:py-0 lg:my-2.5 lg:mr-6 lg:rounded-full text-sm font-bold inline-flex items-center justify-center shadow-[0_-4px_18px_rgba(0,0,0,0.08)] lg:shadow-[0_10px_22px_rgba(0,0,0,0.14)] ${
                  transitionsReady
                    ? 'transition-[background-color,color,transform] duration-200'
                    : 'transition-none'
                } ${
                  isUnavailable || (!isInCart && isStockLimitReached)
                    ? 'opacity-50 cursor-not-allowed'
                    : 'active:scale-[0.98]'
                }`}
                style={{
                  backgroundColor: 'var(--theme)',
                  color: 'var(--theme-on)',
                }}
              >
                <span className="relative inline-flex items-center justify-center w-full h-5 overflow-hidden">
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.span
                      key={ctaStateKey}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.2, ease: 'easeOut' }}
                      className="inline-flex items-center justify-center gap-2 whitespace-nowrap"
                    >
                      {isOutOfStock ? (
                        <span>Sin stock</span>
                      ) : isUnavailable ? (
                        <span>No disponible</span>
                      ) : isInCart ? (
                        <>
                          <Trash2 className="w-4 h-4 shrink-0" />
                          <span>Quitar del carrito</span>
                        </>
                      ) : isStockLimitReached ? (
                        <span>Máximo en carrito</span>
                      ) : (
                        <>
                          <ShoppingBag className="w-4 h-4 shrink-0" />
                          <span>Agregar al carrito</span>
                        </>
                      )}
                    </motion.span>
                  </AnimatePresence>
                </span>
              </button>
            </div>
          </div>
        ) : null}
      </div>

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
    </StoreProtection>
  );
}
