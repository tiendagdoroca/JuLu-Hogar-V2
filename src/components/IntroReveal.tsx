import { motion } from 'framer-motion';
import { getContrastTextColor, normalizeHex } from '../lib/format';

export type IntroStep = 1 | 2 | 3 | 4;

export const SMOOTH_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
export const CIRCLE_EASE: [number, number, number, number] = [0.65, 0, 0.35, 1];

interface IntroRevealProps {
  step: IntroStep;
  themeColor: string;
  durationMs: number;
  reducedMotion: boolean;
  onSkip: () => void;
}

/**
 * Splash minimalista de JU LU HOGAR:
 * - Logo centrado con fade + scale suave.
 * - Línea de progreso horizontal inferior.
 * - Salida con fade-out limpio (sin círculo lateral ni demoras largas).
 * - Respeta prefers-reduced-motion mostrando el logo estático y un fade breve.
 */
export function IntroReveal({
  step,
  themeColor,
  durationMs,
  reducedMotion,
  onSkip,
}: IntroRevealProps) {
  const safeColor = normalizeHex(themeColor, '#2C3E2E');
  const onThemeText = getContrastTextColor(safeColor);
  const isLightTheme = onThemeText === '#121814';
  const trackColor = isLightTheme
    ? 'rgba(18, 24, 20, 0.18)'
    : 'rgba(251, 251, 247, 0.22)';
  const skipBg = isLightTheme
    ? 'bg-black/10 text-[#121814] hover:bg-black/18'
    : 'bg-white/14 text-[#FBFBF7] hover:bg-white/24';

  const isFadingOut = step >= 3;
  const fadeOutSec = reducedMotion ? 0.28 : 0.4;
  const progressSec = Math.max(0.6, (durationMs - 420) / 1000);

  return (
    <motion.div
      key={reducedMotion ? 'intro-reduced' : 'intro-brand'}
      initial={{ opacity: 1 }}
      animate={{ opacity: isFadingOut ? 0 : 1 }}
      transition={{ duration: fadeOutSec, ease: SMOOTH_EASE }}
      onClick={onSkip}
      className={`fixed inset-0 z-[9990] h-[100dvh] w-full flex flex-col items-center justify-center gap-5 px-6 select-none cursor-pointer overflow-hidden ${
        isFadingOut ? 'pointer-events-none' : ''
      }`}
      style={{ backgroundColor: safeColor, willChange: 'opacity' }}
      aria-label="Presentación de JU LU HOGAR"
    >
      <motion.span
        className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight leading-none whitespace-nowrap"
        style={{
          color: onThemeText,
          willChange: reducedMotion ? 'opacity' : 'transform, opacity',
        }}
        initial={reducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.94 }}
        animate={reducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1 }}
        transition={
          reducedMotion
            ? { duration: 0 }
            : { duration: 0.48, ease: SMOOTH_EASE }
        }
      >
        JU LU HOGAR
      </motion.span>

      <div
        aria-hidden="true"
        className="w-[min(220px,60vw)] h-[2px] rounded-full overflow-hidden"
        style={{ backgroundColor: trackColor }}
      >
        <motion.div
          className="h-full w-full rounded-full origin-left"
          style={{
            backgroundColor: onThemeText,
            willChange: 'transform',
          }}
          initial={{ scaleX: reducedMotion ? 1 : 0 }}
          animate={{ scaleX: 1 }}
          transition={
            reducedMotion
              ? { duration: 0 }
              : { duration: progressSec, ease: SMOOTH_EASE }
          }
        />
      </div>

      <motion.button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onSkip();
        }}
        animate={{ opacity: isFadingOut ? 0 : 1 }}
        transition={{ duration: 0.25, ease: SMOOTH_EASE }}
        className={`fixed top-3.5 right-3 sm:right-4 z-40 mt-safe text-xs font-semibold px-3.5 py-1.5 rounded-full transition-colors ${skipBg}`}
      >
        Saltar
      </motion.button>
    </motion.div>
  );
}
