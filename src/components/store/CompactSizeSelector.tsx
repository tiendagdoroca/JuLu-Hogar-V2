import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BottomSheet } from '../BottomSheet';
import { filterAllowedSizes } from '../../lib/format';
import type { ProductSize } from '../../types/store';

interface CompactSizeSelectorProps {
  sizes: ProductSize[];
  selectedSize: string;
  onSelectSize: (label: string) => void;
  tone?: 'theme' | 'cream';
  align?: 'start' | 'end';
  title?: string;
  disabled?: boolean;
}

interface FitResult {
  visibleIndices: number[];
  hiddenCount: number;
}

export function CompactSizeSelector({
  sizes,
  selectedSize,
  onSelectSize,
  tone = 'cream',
  align = 'start',
  title = 'Elegí tu talle',
  disabled = false,
}: CompactSizeSelectorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const measureRowRef = useRef<HTMLDivElement | null>(null);
  const measurePlusRef = useRef<HTMLSpanElement | null>(null);

  const visibleSizes = useMemo(() => filterAllowedSizes(sizes), [sizes]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [transitionsReady, setTransitionsReady] = useState(false);
  const [sheetThemeVars, setSheetThemeVars] = useState<React.CSSProperties | undefined>(undefined);
  const [fit, setFit] = useState<FitResult>(() => {
    const initialCount = Math.min(3, visibleSizes.length);
    return {
      visibleIndices: Array.from({ length: initialCount }, (_, i) => i),
      hiddenCount: Math.max(0, visibleSizes.length - initialCount),
    };
  });

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      setTransitionsReady(true);
    });
    return () => window.cancelAnimationFrame(raf);
  }, []);

  const openSheet = () => {
    const el = containerRef.current;
    if (el) {
      const cs = window.getComputedStyle(el);
      setSheetThemeVars({
        ['--theme' as string]: cs.getPropertyValue('--theme').trim() || '#2C3E2E',
        ['--theme-on' as string]: cs.getPropertyValue('--theme-on').trim() || '#FBFBF7',
        ['--theme-soft' as string]: cs.getPropertyValue('--theme-soft').trim() || '#E6EAE0',
        ['--theme-soft-on' as string]: cs.getPropertyValue('--theme-soft-on').trim() || '#151C16',
      });
    }
    setSheetOpen(true);
  };

  const gapPx = tone === 'theme' ? 6 : 8;
  const gapClass = tone === 'theme' ? 'gap-1.5' : 'gap-2';
  const selectedIndex = useMemo(
    () => visibleSizes.findIndex((s) => s.label === selectedSize),
    [selectedSize, visibleSizes]
  );

  const recomputeFit = useCallback(() => {
    const container = containerRef.current;
    const measureRow = measureRowRef.current;
    const measurePlus = measurePlusRef.current;
    if (!container || visibleSizes.length === 0) {
      setFit({ visibleIndices: [], hiddenCount: 0 });
      return;
    }

    const availableWidth = container.clientWidth;
    if (availableWidth <= 0) return;

    const chipEls = measureRow
      ? (Array.from(measureRow.querySelectorAll('[data-size-chip]')) as HTMLElement[])
      : [];

    const chipWidths = visibleSizes.map((_, idx) =>
      Math.max(44, Math.ceil(chipEls[idx]?.getBoundingClientRect().width ?? 48))
    );
    const plusWidth = Math.max(
      44,
      Math.ceil(measurePlus?.getBoundingClientRect().width ?? 48)
    );

    // Check if every size fits without needing "+N"
    const totalAllWidth =
      chipWidths.reduce((sum, w) => sum + w, 0) + gapPx * Math.max(0, visibleSizes.length - 1);

    if (totalAllWidth <= availableWidth + 0.5) {
      setFit({
        visibleIndices: visibleSizes.map((_, i) => i),
        hiddenCount: 0,
      });
      return;
    }

    // Reserve exact space for the "+N" chip
    const budget = Math.max(0, availableWidth - plusWidth - gapPx);
    const kept: number[] = [];
    let used = 0;

    for (let i = 0; i < visibleSizes.length; i += 1) {
      const nextWidth = chipWidths[i] + (kept.length > 0 ? gapPx : 0);
      if (used + nextWidth <= budget) {
        kept.push(i);
        used += nextWidth;
      } else {
        break;
      }
    }

    // Guarantee the selected size is always visible in the compact row
    if (selectedIndex >= 0 && !kept.includes(selectedIndex)) {
      const selWidth = chipWidths[selectedIndex];
      while (kept.length > 0) {
        const currentUsed =
          kept.reduce((sum, idx) => sum + chipWidths[idx], 0) +
          gapPx * Math.max(0, kept.length - 1);
        const needed = currentUsed + gapPx + selWidth;
        if (needed <= budget) break;
        kept.pop();
      }
      if (selWidth <= budget || kept.length === 0) {
        kept.push(selectedIndex);
        kept.sort((a, b) => a - b);
      }
    }

    // Safety fallback: ensure at least 1 chip if space allows nothing else
    if (kept.length === 0 && visibleSizes.length > 0) {
      kept.push(selectedIndex >= 0 ? selectedIndex : 0);
    }

    setFit({
      visibleIndices: kept,
      hiddenCount: Math.max(0, visibleSizes.length - kept.length),
    });
  }, [gapPx, selectedIndex, visibleSizes]);

  useLayoutEffect(() => {
    recomputeFit();
  }, [recomputeFit]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const observer = new ResizeObserver(() => {
      recomputeFit();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [recomputeFit]);

  // Close sheet on Escape key
  useEffect(() => {
    if (!sheetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSheetOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sheetOpen]);

  const chipStyle = (selected: boolean, available: boolean) => {
    if (tone === 'theme') {
      return {
        backgroundColor: selected && available ? 'var(--theme-soft)' : 'var(--theme-chip)',
        color: selected && available ? 'var(--theme-soft-on)' : 'var(--theme-on)',
        borderColor: selected && available ? 'transparent' : 'var(--theme-border)',
      };
    }
    if (selected && available) {
      return {
        backgroundColor: 'var(--theme)',
        color: 'var(--theme-on)',
        borderColor: 'transparent',
      };
    }
    return undefined;
  };

  const chipClassName = (selected: boolean, available: boolean) => {
    const transitionClass = transitionsReady
      ? 'transition-[background-color,color,border-color,transform] duration-200'
      : 'transition-none';
    const base = `min-w-[44px] h-[44px] px-2.5 rounded-xl text-xs sm:text-sm font-bold tabular-nums border inline-flex items-center justify-center shrink-0 whitespace-nowrap ${transitionClass}`;
    if (tone === 'theme') {
      return `${base} ${!available ? 'opacity-40 line-through cursor-not-allowed' : 'active:scale-95'}`;
    }
    return `${base} ${
      !available
        ? 'border-[#161C17]/8 bg-[#F4F5EC] text-[#566057]/45 line-through cursor-not-allowed'
        : selected
          ? 'border-transparent shadow-sm'
          : 'border-[#161C17]/15 bg-[#FBFBF7] text-[#161C17] hover:border-[#161C17]/40 active:scale-95'
    }`;
  };

  const plusClassName =
    tone === 'theme'
      ? 'min-w-[44px] h-[44px] px-2.5 rounded-xl text-xs font-bold tabular-nums border inline-flex items-center justify-center shrink-0 transition-transform active:scale-95 whitespace-nowrap'
      : 'min-w-[44px] h-[44px] px-2.5 rounded-xl text-xs sm:text-sm font-bold tabular-nums border border-[#161C17]/18 bg-[#F4F5EC] text-[#161C17] hover:border-[#161C17]/40 inline-flex items-center justify-center shrink-0 transition-transform active:scale-95 whitespace-nowrap';

  const plusStyle =
    tone === 'theme'
      ? {
          backgroundColor: 'var(--theme-chip)',
          color: 'var(--theme-on)',
          borderColor: 'var(--theme-border)',
        }
      : undefined;

  const samplePlusText = `+${Math.max(9, visibleSizes.length)}`;

  if (visibleSizes.length === 0) return null;

  return (
    <div ref={containerRef} className="relative flex-1 min-w-0">
      {/* Hidden accurate width-measurement row (never causes page scroll) */}
      <div
        aria-hidden="true"
        className="pointer-events-none invisible absolute left-0 top-0 h-0 overflow-hidden whitespace-nowrap"
      >
        <div ref={measureRowRef} className={`inline-flex items-center ${gapClass}`}>
          {visibleSizes.map((size) => (
            <span
              key={`m-${size.label}`}
              data-size-chip
              className="min-w-[44px] h-[44px] px-2.5 rounded-xl text-xs sm:text-sm font-bold tabular-nums border inline-flex items-center justify-center shrink-0 whitespace-nowrap"
            >
              {size.label}
            </span>
          ))}
          <span
            ref={measurePlusRef}
            className="min-w-[44px] h-[44px] px-2.5 rounded-xl text-xs sm:text-sm font-bold tabular-nums border inline-flex items-center justify-center shrink-0 whitespace-nowrap"
          >
            {samplePlusText}
          </span>
        </div>
      </div>

      {/* Visible single-line compact row */}
      <div
        className={`flex items-center flex-nowrap ${gapClass} ${
          align === 'end' ? 'justify-end' : 'justify-start'
        }`}
      >
        {fit.visibleIndices.map((idx) => {
          const size = visibleSizes[idx];
          if (!size) return null;
          const selected = !disabled && selectedSize === size.label;
          return (
            <button
              key={size.label}
              type="button"
              disabled={disabled}
              onClick={() => {
                if (!disabled) onSelectSize(size.label);
              }}
              aria-pressed={selected}
              className={chipClassName(selected, !disabled)}
              style={chipStyle(selected, !disabled)}
            >
              {size.label}
            </button>
          );
        })}

        {fit.hiddenCount > 0 && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              if (!disabled) openSheet();
            }}
            aria-label={`Ver ${fit.hiddenCount} talles más`}
            aria-haspopup="dialog"
            aria-expanded={sheetOpen}
            className={`${plusClassName} ${disabled ? 'opacity-40 cursor-not-allowed' : ''}`}
            style={plusStyle}
          >
            +{fit.hiddenCount}
          </button>
        )}
      </div>

      {/* Full size grid bottom sheet (shared BottomSheet, portaled to body) */}
      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={title}
        variant="light"
        zIndexClass="z-[950]"
        maxHeightClass="max-h-[75dvh]"
        sheetClassName="bg-[#FBFBF7] pb-safe"
        bodyClassName="p-5"
        style={sheetThemeVars}
      >
        <div className="grid grid-cols-4 sm:grid-cols-5 gap-2.5">
          {visibleSizes.map((size) => {
            const selected = selectedSize === size.label;
            return (
              <button
                key={`sheet-${size.label}`}
                type="button"
                onClick={() => {
                  onSelectSize(size.label);
                  setSheetOpen(false);
                }}
                aria-pressed={selected}
                className={`min-w-[44px] min-h-[52px] px-2 py-2 rounded-2xl border flex flex-col items-center justify-center gap-0.5 ${
                  transitionsReady
                    ? 'transition-[background-color,color,border-color,transform] duration-200'
                    : 'transition-none'
                } ${
                  selected
                    ? 'border-transparent shadow-sm'
                    : 'border-[#161C17]/14 bg-[#FBFBF7] text-[#161C17] hover:border-[#161C17]/40 active:scale-95'
                }`}
                style={
                  selected
                    ? {
                        backgroundColor: 'var(--theme)',
                        color: 'var(--theme-on)',
                      }
                    : undefined
                }
              >
                <span className="text-sm font-bold tabular-nums leading-none">
                  {size.label}
                </span>
              </button>
            );
          })}
        </div>
      </BottomSheet>
    </div>
  );
}
