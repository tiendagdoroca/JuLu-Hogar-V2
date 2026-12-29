import {
  FIELD_LIMITS,
  formatARS,
  getContrastTextColor,
  getFinalPrice,
  getReadablePriceColor,
  normalizeHex,
} from '../../lib/format';
import { DEFAULT_STORE_SETTINGS, type Product } from '../../types/store';

export type PriceTagSize = 'sm' | 'md' | 'lg' | 'xl';

interface PriceTagProps {
  product: Pick<Product, 'price' | 'discountEnabled' | 'discountPercent' | 'badge'>;
  priceColor?: string;
  offerPriceColor?: string;
  heroPriceColor?: string;
  backgroundColor: string;
  size?: PriceTagSize;
  hero?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<
  PriceTagSize,
  {
    final: string;
    list: string;
    badge: string;
    metaGap: string;
  }
> = {
  sm: {
    final: 'text-base sm:text-[17px] font-extrabold leading-tight',
    list: 'text-[11px] font-medium leading-none',
    badge: 'text-[10px] font-bold px-1.5 py-0.5 leading-none',
    metaGap: 'gap-1.5',
  },
  md: {
    final: 'text-lg sm:text-[20px] font-extrabold leading-tight',
    list: 'text-[11px] sm:text-xs font-medium leading-none',
    badge: 'text-[10px] font-bold px-1.5 py-0.5 leading-none',
    metaGap: 'gap-1.5',
  },
  lg: {
    final: 'text-[26px] sm:text-[30px] font-extrabold leading-none',
    list: 'text-xs font-medium leading-none',
    badge: 'text-[10px] font-bold px-2 py-0.5 leading-none',
    metaGap: 'gap-1.5',
  },
  xl: {
    final: 'text-[30px] xl:text-[34px] font-extrabold leading-none',
    list: 'text-xs sm:text-[13px] font-medium leading-none',
    badge: 'text-[11px] font-bold px-2 py-0.5 leading-none',
    metaGap: 'gap-2',
  },
};

export function PriceTag({
  product,
  priceColor,
  offerPriceColor,
  heroPriceColor,
  backgroundColor,
  size = 'md',
  hero = false,
  className = '',
}: PriceTagProps) {
  const resolvedPriceColor = normalizeHex(
    priceColor ?? '',
    DEFAULT_STORE_SETTINGS.priceColor ?? '#161C17'
  );
  const resolvedOfferColor = normalizeHex(
    offerPriceColor ?? '',
    DEFAULT_STORE_SETTINGS.offerPriceColor ?? '#C81E1E'
  );
  const resolvedHeroPriceColor = normalizeHex(
    heroPriceColor ?? '',
    DEFAULT_STORE_SETTINGS.heroPriceColor ?? '#FBFBF7'
  );
  const resolvedBg = normalizeHex(backgroundColor, '#FBFBF7');

  const percent = Number.isFinite(product.discountPercent)
    ? Math.round(product.discountPercent)
    : 0;
  const hasDiscount =
    product.discountEnabled === true &&
    percent >= FIELD_LIMITS.discountMinPercent &&
    percent <= FIELD_LIMITS.discountMaxPercent &&
    product.price > 0;

  const finalPrice = getFinalPrice(product);
  const activeColor = hero
    ? hasDiscount
      ? resolvedOfferColor
      : resolvedHeroPriceColor
    : getReadablePriceColor(hasDiscount ? resolvedOfferColor : resolvedPriceColor, resolvedBg);

  const isLightSurface = getContrastTextColor(resolvedBg) === '#121814';
  const mutedInk = isLightSurface ? 'rgba(22, 28, 23, 0.54)' : 'rgba(251, 251, 247, 0.72)';

  const badgeAlreadyHasOff = (product.badge ?? '').toUpperCase().includes('OFF');
  const showDiscountChip = hasDiscount && !badgeAlreadyHasOff;
  const offerChipText = getContrastTextColor(activeColor);

  const styles = SIZE_CLASSES[size];
  const heroFinalClass = hasDiscount
    ? 'text-[30px] font-extrabold leading-none'
    : 'text-[2.75rem] font-extrabold leading-none';

  return (
    <div className={`inline-flex flex-col items-start min-w-0 shrink-0 ${className}`}>
      {hasDiscount && (
        <div
          className={`flex items-center flex-nowrap whitespace-nowrap ${
            hero ? 'mb-0.5 gap-1.5 leading-none' : `mb-0.5 ${styles.metaGap}`
          }`}
        >
          <span
            className={`tabular-nums line-through ${
              hero ? 'text-[11px] font-medium leading-none' : styles.list
            }`}
            style={{ color: mutedInk }}
          >
            {formatARS(product.price)}
          </span>
          {showDiscountChip && (
            <span
              className={`rounded-full tabular-nums ${
                hero ? 'text-[10px] font-bold px-1.5 py-0.5 leading-none' : styles.badge
              }`}
              style={{
                backgroundColor: activeColor,
                color: offerChipText,
              }}
            >
              -{percent}%
            </span>
          )}
        </div>
      )}

      <span
        className={`font-display tabular-nums whitespace-nowrap tracking-tight ${
          hero ? heroFinalClass : styles.final
        }`}
        style={{ color: activeColor }}
      >
        {formatARS(finalPrice)}
      </span>
    </div>
  );
}
