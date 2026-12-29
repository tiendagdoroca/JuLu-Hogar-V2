import { useLayoutEffect, useRef, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { motion, useAnimationControls } from 'framer-motion';
import { Heart } from 'lucide-react';
import { useShop } from '../../context/ShopContext';
import { useCardReveal } from '../../hooks/useCardReveal';
import { normalizeHex } from '../../lib/format';
import { DEFAULT_STORE_SETTINGS, type Product } from '../../types/store';
import { FlyingHeartContent, useFlyTo } from '../FlyToTarget';
import { ImageWithFallback } from '../ImageWithFallback';
import { PriceTag } from './PriceTag';

interface StoreProductCardProps {
  product: Product;
  categoryName?: string;
  priceColor?: string;
  offerPriceColor?: string;
  defaultThemeColor?: string;
  index?: number;
  scrollRootRef?: RefObject<Element | null>;
  onQuickPreview?: (product: Product) => void;
}

function BadgeStrip({ text, dimmed }: { text: string; dimmed: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const label = textRef.current;
    if (!container || !label) return;

    let cancelled = false;

    const fitText = () => {
      if (cancelled) return;
      const styles = window.getComputedStyle(container);
      const padX = parseFloat(styles.paddingLeft) + parseFloat(styles.paddingRight);
      const availableWidth = Math.max(0, container.clientWidth - padX);
      if (availableWidth <= 0) return;

      let chosen = 9;
      for (let size = 11; size >= 9; size -= 0.5) {
        label.style.fontSize = `${size}px`;
        if (label.scrollWidth <= availableWidth) {
          chosen = size;
          break;
        }
      }
      label.style.fontSize = `${chosen}px`;
    };

    fitText();

    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(fitText).catch(() => {});
    }

    if (typeof ResizeObserver === 'undefined') {
      return () => {
        cancelled = true;
      };
    }

    const observer = new ResizeObserver(fitText);
    observer.observe(container);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [text]);

  return (
    <div
      ref={containerRef}
      className={`mt-auto h-8 w-full shrink-0 rounded-b-3xl bg-[#161C17] px-3 flex items-center justify-center ${
        dimmed ? 'opacity-50' : ''
      }`}
    >
      <span
        ref={textRef}
        className="block max-w-full overflow-hidden text-ellipsis whitespace-nowrap text-center text-[11px] font-bold uppercase tracking-wide text-white leading-none"
      >
        {text}
      </span>
    </div>
  );
}

export function StoreProductCard({
  product,
  categoryName,
  priceColor,
  offerPriceColor,
  defaultThemeColor,
  index,
  scrollRootRef,
}: StoreProductCardProps) {
  const { isFavorite, toggleFavorite } = useShop();
  const { flyTo, breakFavorite } = useFlyTo();
  const heartControls = useAnimationControls();
  const isRightColumn = typeof index === 'number' && index % 2 === 1;
  const revealRef = useCardReveal(isRightColumn, scrollRootRef);

  const favored = isFavorite(product.id);
  const fallbackColor = normalizeHex(
    defaultThemeColor || DEFAULT_STORE_SETTINGS.defaultThemeColor,
    DEFAULT_STORE_SETTINGS.defaultThemeColor
  );
  const accent = normalizeHex(product.themeColor?.trim() || '', fallbackColor);
  const coverImage = product.images[0]?.secureUrl;
  const isUnavailable = product.unavailable === true;
  const badgeText = product.badge?.trim() || '';
  const borderMix = isUnavailable ? 9 : 18;
  const shadowMix = isUnavailable ? 6 : 12;

  const cardArticle = (
    <article
      className="group relative h-full rounded-3xl bg-[#FBFBF7] border overflow-hidden flex flex-col transition-shadow duration-300"
      style={{
        WebkitTapHighlightColor: 'transparent',
        borderColor: `color-mix(in srgb, ${accent} ${borderMix}%, transparent)`,
        boxShadow: `0 6px 18px color-mix(in srgb, ${accent} ${shadowMix}%, transparent)`,
      }}
    >
      {/* Top actions inside card */}
      <div className="absolute top-3 left-3 right-3 z-10 flex items-center justify-between gap-2 pointer-events-none">
        {isUnavailable ? (
          <span className="text-[11px] font-semibold text-[#161C17] whitespace-nowrap leading-none">
            No disponible
          </span>
        ) : (
          <span />
        )}

        <motion.button
          type="button"
          animate={heartControls}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const rect = e.currentTarget.getBoundingClientRect();
            const willSave = !favored;
            const itemKey = `fav:${product.id}`;
            toggleFavorite(product.id);
            if (willSave) {
              void heartControls.start({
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
          }}
          aria-label={favored ? 'Quitar de favoritos' : 'Agregar a favoritos'}
          aria-pressed={favored}
          className={`pointer-events-auto w-9 h-9 rounded-full flex items-center justify-center transition-colors border focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#161C17] ${
            favored
              ? 'bg-[#161C17] border-[#161C17] text-[#FBFBF7]'
              : 'bg-[#FBFBF7]/90 border-[#161C17]/10 text-[#161C17] hover:bg-[#161C17] hover:text-[#FBFBF7]'
          }`}
        >
          <Heart className={`w-4 h-4 ${favored ? 'fill-current' : ''}`} />
        </motion.button>
      </div>

      {/* Image stage with subtle product-tinted organic glow */}
      <Link
        to={`/producto/${encodeURIComponent(product.slug)}`}
        className={`relative aspect-[4/3] w-full flex items-center justify-center p-2 overflow-hidden focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#161C17] ${
          isUnavailable ? 'opacity-50' : ''
        }`}
        style={{
          background: `radial-gradient(circle at 50% 56%, rgba(255, 255, 255, 0.72) 0%, rgba(255, 255, 255, 0.22) 44%, transparent 74%), color-mix(in srgb, ${accent} 24%, #FBFBF7)`,
        }}
      >
        <ImageWithFallback
          src={coverImage}
          alt={product.name}
          themeColor={product.themeColor}
          variant="transparent"
          shadow="none"
          allowOverflow={false}
          trim
          responsiveSizes="(max-width: 640px) 48vw, (max-width: 1280px) 30vw, 280px"
          defaultWidth={600}
          className="w-full h-full flex items-center justify-center"
          imgClassName="w-full h-full object-contain object-center transition-transform duration-300 group-hover:scale-[1.06] group-hover:-rotate-2"
        />
      </Link>

      {/* Content */}
      <div className="p-3.5 sm:p-4 flex flex-col flex-1 gap-1 bg-[#FBFBF7]">
        <div className={`flex flex-col flex-1 gap-1 ${isUnavailable ? 'opacity-50' : ''}`}>
          {categoryName && (
            <p className="text-[11px] font-medium text-[#566057] truncate">
              {categoryName}
            </p>
          )}

          <Link
            to={`/producto/${encodeURIComponent(product.slug)}`}
            className="font-display text-sm sm:text-[15px] font-bold text-[#161C17] leading-snug line-clamp-2 hover:underline decoration-[#161C17]/30 underline-offset-2 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#161C17]"
          >
            {product.name}
          </Link>

          <div className="mt-auto pt-2 flex items-end justify-between gap-2">
            <PriceTag
              product={product}
              priceColor={priceColor}
              offerPriceColor={offerPriceColor}
              backgroundColor="#FBFBF7"
              size="md"
            />
          </div>
        </div>
      </div>

      {badgeText && <BadgeStrip text={badgeText} dimmed={isUnavailable} />}
    </article>
  );

  return (
    <div className="h-full">
      <div ref={revealRef} className="h-full">
        {cardArticle}
      </div>
    </div>
  );
}
