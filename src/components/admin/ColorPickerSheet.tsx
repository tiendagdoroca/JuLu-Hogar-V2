import { useEffect, useMemo, useState } from 'react';
import { HexColorPicker } from 'react-colorful';
import { Check } from 'lucide-react';
import { BottomSheet } from '../BottomSheet';
import {
  getContrastTextColor,
  hexToRgba,
  isValidHexColor,
  normalizeHex,
} from '../../lib/format';

export type ColorPickerPreviewMode = 'background' | 'price' | 'offer';

const DEFAULT_BACKGROUND_SWATCHES = [
  '#253528',
  '#1F2937',
  '#2C3E50',
  '#3B2F2F',
  '#365314',
  '#5B2121',
  '#1E3A5F',
  '#3F2E56',
  '#4A3728',
  '#134E4A',
  '#7C2D12',
  '#18181B',
] as const;

const DEFAULT_PRICE_SWATCHES = [
  '#161C17',
  '#0F172A',
  '#253528',
  '#1E3A8A',
  '#374151',
  '#3B2F2F',
  '#14532D',
  '#4C1D95',
  '#78350F',
  '#134E4A',
  '#9A3412',
  '#FBFBF7',
] as const;

const DEFAULT_OFFER_SWATCHES = [
  '#C81E1E',
  '#DC2626',
  '#B91C1C',
  '#E11D48',
  '#D97706',
  '#EA580C',
  '#047857',
  '#059669',
  '#15803D',
  '#2563EB',
  '#7C3AED',
  '#BE185D',
] as const;

function normalizeDraftHexInput(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^#0-9A-F]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('#')) {
    return `#${cleaned.slice(1).replace(/#/g, '').slice(0, 6)}`;
  }
  return `#${cleaned.replace(/#/g, '').slice(0, 6)}`;
}

export interface ColorPickerTriggerProps {
  id?: string;
  value: string;
  fallback?: string;
  ariaLabel: string;
  onClick: () => void;
  className?: string;
}

export function ColorPickerTrigger({
  id,
  value,
  fallback = '#253528',
  ariaLabel,
  onClick,
  className = '',
}: ColorPickerTriggerProps) {
  const resolved = normalizeHex(value, fallback);
  return (
    <button
      id={id}
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      className={`h-11 px-3 rounded-xl bg-[#0B0D0C] border border-white/15 hover:border-white/30 text-sm font-mono text-[#F3F4F1] inline-flex items-center gap-2.5 transition-colors shrink-0 ${className}`}
    >
      <span
        className="w-6 h-6 rounded-lg border border-white/25 shrink-0 shadow-xs"
        style={{ backgroundColor: resolved }}
        aria-hidden="true"
      />
      <span className="tabular-nums tracking-tight">{resolved}</span>
    </button>
  );
}

export interface ColorPickerSheetProps {
  open: boolean;
  title: string;
  value: string;
  fallback?: string;
  onApply: (hex: string) => void;
  onClose: () => void;
  previewMode?: ColorPickerPreviewMode;
  previewBackgroundColor?: string;
  suggestions?: readonly string[];
  zIndexClass?: string;
}

function PreviewTile({
  label,
  color,
  mode,
  backgroundColor,
}: {
  label: string;
  color: string;
  mode: ColorPickerPreviewMode;
  backgroundColor?: string;
}) {
  const surfaceBg = backgroundColor ? normalizeHex(backgroundColor, '#253528') : '#FBFBF7';
  return (
    <div className="space-y-1.5 min-w-0">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="text-[11px] font-medium text-[#A1A8A3]">{label}</span>
        <span className="text-[11px] font-mono text-[#D5DDD6] tabular-nums">{color}</span>
      </div>
      {mode === 'background' ? (
        <div
          className="h-16 rounded-2xl border border-white/12 flex items-center justify-center px-3"
          style={{
            background: `radial-gradient(circle at 50% 0%, ${hexToRgba(color, 0.7)}, #0B0D0C 82%)`,
          }}
        >
          <span className="font-display text-sm font-bold text-[#F3F4F1] truncate">
            JU LU HOGAR
          </span>
        </div>
      ) : mode === 'offer' ? (
        <div
          className="h-16 rounded-2xl border border-white/12 flex flex-col items-center justify-center px-3 leading-tight"
          style={{ backgroundColor: surfaceBg }}
        >
          <span className="text-[11px] font-medium text-[#566057] line-through tabular-nums">
            $ 89.900
          </span>
          <span
            className="font-display text-lg font-extrabold tabular-nums"
            style={{ color }}
          >
            $ 69.900
          </span>
        </div>
      ) : (
        <div
          className="h-16 rounded-2xl border border-white/12 flex items-center justify-center px-3"
          style={{ backgroundColor: surfaceBg }}
        >
          <span
            className="font-display text-lg font-extrabold tabular-nums"
            style={{ color }}
          >
            $ 89.900
          </span>
        </div>
      )}
    </div>
  );
}

export function ColorPickerSheet({
  open,
  title,
  value,
  fallback = '#253528',
  onApply,
  onClose,
  previewMode = 'background',
  previewBackgroundColor,
  suggestions,
  zIndexClass = 'z-[900]',
}: ColorPickerSheetProps) {
  const initialColor = useMemo(() => normalizeHex(value, fallback), [fallback, value]);
  const [draftColor, setDraftColor] = useState(initialColor);
  const [hexInput, setHexInput] = useState(initialColor);

  useEffect(() => {
    if (!open) return;
    const next = normalizeHex(value, fallback);
    setDraftColor(next);
    setHexInput(next);
  }, [fallback, open, value]);

  const swatches = useMemo(() => {
    if (suggestions && suggestions.length > 0) {
      return suggestions.slice(0, 12).map((c) => normalizeHex(c, fallback));
    }
    if (previewMode === 'price') return DEFAULT_PRICE_SWATCHES;
    if (previewMode === 'offer') return DEFAULT_OFFER_SWATCHES;
    return DEFAULT_BACKGROUND_SWATCHES;
  }, [fallback, previewMode, suggestions]);

  const isHexValid = isValidHexColor(hexInput);

  const handlePickerChange = (nextHex: string) => {
    const normalized = normalizeHex(nextHex, fallback);
    setDraftColor(normalized);
    setHexInput(normalized);
  };

  const handleHexChange = (raw: string) => {
    const formatted = normalizeDraftHexInput(raw);
    setHexInput(formatted);
    if (isValidHexColor(formatted)) {
      setDraftColor(formatted.toUpperCase());
    }
  };

  const handleApply = () => {
    if (!isHexValid) return;
    onApply(normalizeHex(hexInput, fallback));
    onClose();
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={title}
      variant="dark"
      zIndexClass={zIndexClass}
      maxWidthClass="max-w-md"
      maxHeightClass="max-h-[90dvh]"
      bodyClassName="px-5 py-4 space-y-5"
      footer={
        <div className="px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-white/10 bg-[#131614] flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="h-11 px-5 rounded-full bg-white/8 hover:bg-white/14 text-sm font-semibold text-[#F3F4F1] transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!isHexValid}
            onClick={handleApply}
            className="h-11 px-6 rounded-full bg-[#F3F4F1] hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed text-sm font-bold text-[#0B0D0C] transition-colors"
          >
            Aplicar
          </button>
        </div>
      }
    >
      {/* Live Comparison: Current vs New */}
      <div className="grid grid-cols-2 gap-3">
        <PreviewTile
          label="Actual"
          color={initialColor}
          mode={previewMode}
          backgroundColor={previewBackgroundColor}
        />
        <PreviewTile
          label="Nuevo"
          color={draftColor}
          mode={previewMode}
          backgroundColor={previewBackgroundColor}
        />
      </div>

      {/* Saturation/Brightness + Hue Picker (isolated from sheet drag) */}
      <div
        className="touch-none select-none"
        onPointerDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
      >
        <HexColorPicker
          color={draftColor}
          onChange={handlePickerChange}
          className="br-color-picker"
        />
      </div>

      {/* Validated Hex Input */}
      <div className="space-y-1.5">
        <label
          htmlFor="color-picker-hex-input"
          className="text-xs font-semibold text-[#D5DDD6] block"
        >
          Código hexadecimal
        </label>
        <div className="flex items-center gap-2.5">
          <span
            className="w-11 h-11 rounded-xl border border-white/20 shrink-0"
            style={{ backgroundColor: draftColor }}
            aria-hidden="true"
          />
          <input
            id="color-picker-hex-input"
            type="text"
            inputMode="text"
            autoComplete="off"
            spellCheck={false}
            maxLength={7}
            value={hexInput}
            onChange={(e) => handleHexChange(e.target.value)}
            placeholder="#253528"
            className={`flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-[#0B0D0C] border text-sm font-mono text-[#F3F4F1] uppercase ${
              isHexValid ? 'border-white/15' : 'border-red-400/70'
            }`}
          />
        </div>
        {!isHexValid && (
          <p className="text-[11px] text-red-300">
            Ingresá un hex válido de 6 caracteres (ej: #253528).
          </p>
        )}
      </div>

      {/* 12 Suggested Swatches */}
      <div className="space-y-2">
        <p className="text-xs font-semibold text-[#D5DDD6]">Muestras sugeridas</p>
        <div className="grid grid-cols-6 gap-2.5">
          {swatches.map((swatch) => {
            const selected = draftColor.toUpperCase() === swatch.toUpperCase();
            const checkColor = getContrastTextColor(swatch);
            return (
              <button
                key={swatch}
                type="button"
                onClick={() => handlePickerChange(swatch)}
                aria-label={`Elegir color ${swatch}`}
                aria-pressed={selected}
                className={`h-11 rounded-xl border flex items-center justify-center transition-transform active:scale-95 ${
                  selected ? 'border-white ring-2 ring-white/40' : 'border-white/18'
                }`}
                style={{ backgroundColor: swatch }}
              >
                {selected && (
                  <Check
                    className="w-4 h-4 stroke-[3]"
                    style={{ color: checkColor }}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>
    </BottomSheet>
  );
}
