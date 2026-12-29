import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
  type CSSProperties,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import { Check } from 'lucide-react';

// Track open sheets so Escape always closes only the topmost one.
const openSheetStack: symbol[] = [];

export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  ariaLabel?: string;
  headerExtra?: ReactNode;
  footer?: ReactNode;
  variant?: 'light' | 'dark';
  zIndexClass?: string;
  maxWidthClass?: string;
  maxHeightClass?: string;
  sheetClassName?: string;
  bodyClassName?: string;
  style?: CSSProperties;
  confirmClose?: boolean;
  confirmTitle?: string;
  confirmMessage?: string;
  onRequestCloseRef?: MutableRefObject<(() => void) | null>;
  disableBackdropBlur?: boolean;
  children: ReactNode;
}

export function BottomSheet({
  open,
  onClose,
  title,
  ariaLabel,
  headerExtra,
  footer,
  variant = 'light',
  zIndexClass = 'z-50',
  maxWidthClass = 'max-w-lg',
  maxHeightClass = 'max-h-[86dvh]',
  sheetClassName = '',
  bodyClassName = '',
  style,
  confirmClose = false,
  confirmTitle = '¿Descartar cambios?',
  confirmMessage = 'Tenés cambios sin guardar. Si cerrás ahora, se van a perder.',
  onRequestCloseRef,
  disableBackdropBlur = false,
  children,
}: BottomSheetProps) {
  const dragControls = useDragControls();
  const sheetIdRef = useRef<symbol>(Symbol('BottomSheet'));
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

  const requestClose = useCallback(() => {
    if (confirmClose) {
      setShowDiscardConfirm(true);
      return;
    }
    setShowDiscardConfirm(false);
    onClose();
  }, [confirmClose, onClose]);

  useEffect(() => {
    if (!onRequestCloseRef) return;
    onRequestCloseRef.current = requestClose;
    return () => {
      onRequestCloseRef.current = null;
    };
  }, [onRequestCloseRef, requestClose]);

  useEffect(() => {
    if (!open) {
      setShowDiscardConfirm(false);
      return;
    }
    const id = sheetIdRef.current;
    openSheetStack.push(id);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (openSheetStack[openSheetStack.length - 1] !== id) return;
      event.stopPropagation();
      event.preventDefault();
      if (showDiscardConfirm) {
        setShowDiscardConfirm(false);
      } else {
        requestClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      const idx = openSheetStack.lastIndexOf(id);
      if (idx !== -1) openSheetStack.splice(idx, 1);
    };
  }, [open, requestClose, showDiscardConfirm]);

  if (typeof document === 'undefined') return null;

  const isDark = variant === 'dark';

  const backdropClass = disableBackdropBlur
    ? isDark
      ? 'bg-black/82'
      : 'bg-[#0F1410]/62'
    : isDark
      ? 'bg-black/78 backdrop-blur-xs'
      : 'bg-[#0F1410]/55 backdrop-blur-xs';

  const panelClass = isDark
    ? 'bg-[#131614] text-[#F3F4F1] border-t sm:border border-white/12'
    : 'bg-[#F4F5EC] text-[#161C17] border-t border-[#161C17]/8';

  const handleClass = isDark ? 'bg-white/22' : 'bg-[#161C17]/18';
  const headerBorderClass = isDark ? 'border-white/10' : 'border-[#161C17]/10';
  const titleColorClass = isDark ? 'text-[#F3F4F1]' : 'text-[#161C17]';

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          className={`fixed inset-0 ${zIndexClass} flex items-end sm:items-center justify-center sm:p-4`}
          style={style}
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel ?? title}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              requestClose();
            }}
            className={`absolute inset-0 touch-none ${backdropClass}`}
          />

          {/* Sheet Container */}
          <motion.div
            ref={panelRef}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            onAnimationComplete={(definition) => {
              const isEnter =
                open &&
                typeof definition === 'object' &&
                definition !== null &&
                'y' in definition &&
                (definition as { y?: unknown }).y === 0;
              if (isEnter && panelRef.current) {
                panelRef.current.style.removeProperty('transform');
                panelRef.current.style.removeProperty('will-change');
              }
            }}
            drag="y"
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.65 }}
            dragSnapToOrigin
            onDragEnd={(_, info) => {
              if (info.offset.y > 100 || info.velocity.y > 500) {
                requestClose();
              }
            }}
            onClick={(e) => e.stopPropagation()}
            className={`relative z-10 w-full ${maxWidthClass} ${maxHeightClass} rounded-t-3xl sm:rounded-3xl flex flex-col shadow-2xl overflow-hidden ${panelClass} ${sheetClassName}`}
          >
            {/* Drag Handle + Header (drag starts ONLY here so inner scroll never conflicts) */}
            <div
              onPointerDown={(e) => {
                const target = e.target as HTMLElement | null;
                if (target?.closest('button, a, input, textarea, select')) return;
                dragControls.start(e);
              }}
              className={`shrink-0 border-b ${headerBorderClass} touch-none select-none cursor-grab active:cursor-grabbing`}
            >
              <div className="pt-2.5 flex justify-center">
                <span
                  className={`w-10 h-1 rounded-full ${handleClass}`}
                  aria-hidden="true"
                />
              </div>
              <div className="px-5 h-13 flex items-center justify-between gap-3">
                <h2
                  className={`font-display text-lg font-bold tracking-tight truncate ${titleColorClass}`}
                >
                  {title}
                </h2>
                {headerExtra ? <div className="shrink-0">{headerExtra}</div> : null}
              </div>
            </div>

            {/* Scrollable Body (single scroll container) */}
            <div
              className={`flex-1 min-h-0 overflow-y-auto overscroll-contain ${bodyClassName}`}
              style={
                disableBackdropBlur
                  ? { WebkitOverflowScrolling: 'touch' }
                  : {
                      transform: 'translateZ(0)',
                      WebkitOverflowScrolling: 'touch',
                    }
              }
            >
              {children}
            </div>

            {/* Optional Sticky Footer */}
            {footer ? <div className="shrink-0">{footer}</div> : null}

            {/* Inline Unsaved Changes Confirmation */}
            <AnimatePresence>
              {showDiscardConfirm && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  className={`absolute inset-0 z-30 flex items-center justify-center p-5 ${
                    disableBackdropBlur ? 'bg-black/68' : 'bg-black/55 backdrop-blur-[2px]'
                  }`}
                  onClick={(e) => e.stopPropagation()}
                >
                  <motion.div
                    initial={{ scale: 0.94, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.94, opacity: 0 }}
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className={`w-full max-w-xs rounded-2xl p-5 space-y-4 shadow-2xl border ${
                      isDark
                        ? 'bg-[#191D1A] text-[#F3F4F1] border-white/12'
                        : 'bg-[#FBFBF7] text-[#161C17] border-[#161C17]/12'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <h3 className="font-display text-base font-bold leading-snug">
                        {confirmTitle}
                      </h3>
                      <p
                        className={`text-xs leading-relaxed ${
                          isDark ? 'text-[#A1A8A3]' : 'text-[#566057]'
                        }`}
                      >
                        {confirmMessage}
                      </p>
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowDiscardConfirm(false)}
                        className={`px-3.5 h-10 rounded-full text-xs font-semibold transition-colors ${
                          isDark
                            ? 'bg-white/8 text-[#F3F4F1] hover:bg-white/14'
                            : 'bg-[#161C17]/8 text-[#161C17] hover:bg-[#161C17]/14'
                        }`}
                      >
                        Seguir editando
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowDiscardConfirm(false);
                          onClose();
                        }}
                        className="px-4 h-10 rounded-full bg-red-600 text-white text-xs font-semibold hover:bg-red-500 transition-colors"
                      >
                        Descartar
                      </button>
                    </div>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}

export interface OptionPickerItem {
  value: string;
  label: string;
  subtitle?: string;
  swatchHex?: string;
}

export interface OptionPickerSheetProps {
  open: boolean;
  title: string;
  options: OptionPickerItem[];
  selectedValue: string;
  onSelect: (value: string) => void;
  onClose: () => void;
  variant?: 'light' | 'dark';
  zIndexClass?: string;
  ariaLabel?: string;
  emptyText?: string;
  disableBackdropBlur?: boolean;
}

export function OptionPickerSheet({
  open,
  title,
  options,
  selectedValue,
  onSelect,
  onClose,
  variant = 'light',
  zIndexClass = 'z-[70]',
  ariaLabel,
  emptyText = 'No hay opciones disponibles.',
  disableBackdropBlur = false,
}: OptionPickerSheetProps) {
  const isDark = variant === 'dark';

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={title}
      ariaLabel={ariaLabel ?? title}
      variant={variant}
      zIndexClass={zIndexClass}
      maxHeightClass="max-h-[80dvh]"
      sheetClassName={isDark ? '' : 'pb-safe'}
      bodyClassName="px-5 py-4 space-y-2 pb-[max(1rem,env(safe-area-inset-bottom))]"
      disableBackdropBlur={disableBackdropBlur}
    >
      {options.length === 0 ? (
        <p className={`text-sm py-6 text-center ${isDark ? 'text-[#A1A8A3]' : 'text-[#566057]'}`}>
          {emptyText}
        </p>
      ) : (
        <div role="radiogroup" aria-label={title} className="space-y-2">
          {options.map((opt) => {
            const selected = selectedValue === opt.value;
            const rowClass = isDark
              ? selected
                ? 'bg-[#F3F4F1] text-[#0B0D0C] border-[#F3F4F1]'
                : 'bg-[#0B0D0C] text-[#F3F4F1] border-white/12 hover:border-white/30'
              : selected
                ? 'bg-[#161C17] text-[#FBFBF7] border-[#161C17]'
                : 'bg-[#FBFBF7] text-[#161C17] border-[#161C17]/12 hover:border-[#161C17]/30';
            const radioClass = isDark
              ? selected
                ? 'border-[#0B0D0C] bg-[#0B0D0C]/10'
                : 'border-white/30'
              : selected
                ? 'border-[#FBFBF7] bg-[#FBFBF7]/15'
                : 'border-[#161C17]/30';

            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => {
                  onSelect(opt.value);
                  onClose();
                }}
                className={`w-full min-h-[48px] px-4 py-2.5 rounded-2xl border flex items-center justify-between gap-3 text-left text-sm font-semibold transition-colors ${rowClass}`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${radioClass}`}
                    aria-hidden="true"
                  >
                    {selected && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                  </span>
                  {opt.swatchHex && (
                    <span
                      className={`w-5 h-5 rounded-full border shrink-0 ${
                        selected
                          ? isDark
                            ? 'border-[#0B0D0C]/30'
                            : 'border-[#FBFBF7]/40'
                          : isDark
                            ? 'border-white/25'
                            : 'border-[#161C17]/25'
                      }`}
                      style={{ backgroundColor: opt.swatchHex }}
                      aria-hidden="true"
                    />
                  )}
                  <span className="min-w-0">
                    <span className="block truncate">{opt.label}</span>
                    {opt.subtitle && (
                      <span
                        className={`block text-[11px] font-medium truncate ${
                          selected ? 'opacity-75' : isDark ? 'text-[#A1A8A3]' : 'text-[#566057]'
                        }`}
                      >
                        {opt.subtitle}
                      </span>
                    )}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </BottomSheet>
  );
}
