import { useLayoutEffect, useRef } from 'react';
import {
  animate,
  motion,
  useMotionValue,
  type AnimationPlaybackControls,
} from 'framer-motion';
import { Bell, Menu, ShoppingBag } from 'lucide-react';
import { useOrderNotifications } from '../../context/OrderNotificationsContext';
import { useShop } from '../../context/ShopContext';
import { useIntroState } from '../IntroGate';
import { CIRCLE_EASE, SMOOTH_EASE } from '../IntroReveal';

interface StoreHeaderProps {
  onOpenMenu: () => void;
  onOpenCart: () => void;
  onBrandClick?: () => void;
  tone?: 'theme' | 'cream';
  sticky?: boolean;
  className?: string;
  headerRef?: React.RefObject<HTMLElement | null>;
}

export function StoreHeader({
  onOpenMenu,
  onOpenCart,
  onBrandClick,
  tone = 'theme',
  sticky = false,
  className = '',
  headerRef,
}: StoreHeaderProps) {
  const { cartCount } = useShop();
  const { isSignedIn, unreadCount, openNotifications } = useOrderNotifications();
  const intro = useIntroState();

  const syncWithIntro = intro.active && intro.integratedStorefront;
  const showBrand = true;
  const showControls = !syncWithIntro || intro.step >= 3;

  const brandButtonRef = useRef<HTMLButtonElement | null>(null);
  const brandSpanRef = useRef<HTMLSpanElement | null>(null);
  const hasCircleAnimatedRef = useRef(false);
  const hasRisenRef = useRef(false);
  const animControlsRef = useRef<AnimationPlaybackControls[]>([]);

  const brandX = useMotionValue(0);
  const brandY = useMotionValue(0);
  const brandScale = useMotionValue(syncWithIntro && intro.step <= 2 ? 2.2 : 1);

  const textStyle =
    tone === 'theme'
      ? {
          color: 'var(--theme-on)',
          ...(sticky ? { backgroundColor: 'var(--theme)' } : {}),
        }
      : { color: '#161C17' };

  const iconHoverClass =
    tone === 'theme'
      ? 'hover:bg-white/12'
      : 'hover:bg-[#161C17]/8';

  const badgeStyle =
    tone === 'theme'
      ? { backgroundColor: 'var(--theme-soft)', color: 'var(--theme-soft-on)' }
      : { backgroundColor: '#161C17', color: '#FBFBF7' };

  const controlsFadeDuration = 0.9;

  useLayoutEffect(() => {
    const stopAnimations = () => {
      for (const ctrl of animControlsRef.current) {
        ctrl.stop();
      }
      animControlsRef.current = [];
    };

    const measureOffsets = () => {
      const buttonEl = brandButtonRef.current;
      const spanEl = brandSpanRef.current;
      if (!buttonEl || !spanEl) return null;
      // buttonEl holds the untransformed layout box of the brand text
      const rect = buttonEl.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      return {
        spanEl,
        startX: Math.round(0 - centerX),
        startY: Math.round(window.innerHeight / 2 - centerY),
        endX: Math.round(window.innerWidth / 2 - centerX),
        endY: Math.round(window.innerHeight / 2 - centerY),
      };
    };

    if (!syncWithIntro) {
      stopAnimations();
      hasCircleAnimatedRef.current = false;
      hasRisenRef.current = false;
      brandX.set(0);
      brandY.set(0);
      brandScale.set(1);
      if (brandSpanRef.current) {
        brandSpanRef.current.style.transform = '';
      }
      return;
    }

    if (intro.step === 1) {
      hasRisenRef.current = false;
      if (hasCircleAnimatedRef.current) return;

      const measured = measureOffsets();
      if (!measured) return;

      hasCircleAnimatedRef.current = true;
      stopAnimations();

      // Fijar estado inicial (x = 0, y = 50% viewport, scale 2.2) antes del primer frame
      brandX.set(measured.startX);
      brandY.set(measured.startY);
      brandScale.set(2.2);
      measured.spanEl.style.transform = `translateX(${measured.startX}px) translateY(${measured.startY}px) scale(2.2)`;

      animControlsRef.current = [
        animate(brandX, measured.endX, { duration: 1.8, ease: CIRCLE_EASE }),
        animate(brandY, measured.endY, { duration: 1.8, ease: CIRCLE_EASE }),
      ];
      return;
    }

    if (intro.step === 2) {
      hasCircleAnimatedRef.current = false;
      hasRisenRef.current = false;
      stopAnimations();

      const applyCenteredPosition = () => {
        const measured = measureOffsets();
        if (!measured) return;
        brandX.set(measured.endX);
        brandY.set(measured.endY);
        brandScale.set(2.2);
        measured.spanEl.style.transform = `translateX(${measured.endX}px) translateY(${measured.endY}px) scale(2.2)`;
      };

      applyCenteredPosition();
      window.addEventListener('resize', applyCenteredPosition);
      return () => window.removeEventListener('resize', applyCenteredPosition);
    }

    hasCircleAnimatedRef.current = false;
    if (intro.step >= 3 && !hasRisenRef.current) {
      hasRisenRef.current = true;
      stopAnimations();
      animControlsRef.current = [
        animate(brandX, 0, { duration: 1.1, ease: SMOOTH_EASE }),
        animate(brandY, 0, { duration: 1.1, ease: SMOOTH_EASE }),
        animate(brandScale, 1, { duration: 1.1, ease: SMOOTH_EASE }),
      ];
    }
  }, [brandScale, brandX, brandY, intro.step, syncWithIntro]);

  useLayoutEffect(() => {
    return () => {
      for (const ctrl of animControlsRef.current) {
        ctrl.stop();
      }
      animControlsRef.current = [];
    };
  }, []);

  return (
    <header
      ref={headerRef}
      className={`shrink-0 pt-safe theme-transition ${
        sticky
          ? tone === 'theme'
            ? "sticky top-0 after:content-[''] after:absolute after:inset-x-0 after:top-full after:h-0.5 after:bg-[var(--theme)] after:pointer-events-none after:transition-colors after:duration-[600ms] after:ease-[ease]"
            : 'sticky top-0'
          : 'relative'
      } ${syncWithIntro ? 'z-[60] overflow-visible' : sticky ? 'z-40' : 'z-30'} ${className}`}
      style={textStyle}
    >
      <div className={`h-15 px-3 sm:px-6 flex items-center justify-between gap-3 ${syncWithIntro ? 'overflow-visible' : ''}`}>
        <motion.button
          type="button"
          onClick={onOpenMenu}
          aria-label="Abrir menú"
          initial={false}
          animate={{
            opacity: showControls ? 1 : 0,
            y: showControls ? 0 : 10,
          }}
          transition={
            syncWithIntro
              ? { duration: controlsFadeDuration, ease: SMOOTH_EASE }
              : { duration: 0 }
          }
          className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors shrink-0 ${iconHoverClass} ${
            showControls ? '' : 'pointer-events-none'
          }`}
          style={syncWithIntro ? { willChange: 'transform, opacity' } : undefined}
        >
          <Menu className="w-5 h-5" />
        </motion.button>

        <button
          ref={brandButtonRef}
          type="button"
          onClick={onBrandClick}
          className={`inline-flex items-center justify-center font-display text-base sm:text-lg font-extrabold tracking-tight leading-none whitespace-nowrap ${
            syncWithIntro ? 'overflow-visible relative z-10' : 'min-w-0'
          }`}
        >
          <motion.span
            ref={brandSpanRef}
            className={`${syncWithIntro ? 'inline-block whitespace-nowrap' : 'truncate'} leading-none`}
            style={{
              x: brandX,
              y: brandY,
              scale: brandScale,
              opacity: showBrand ? 1 : 0,
              transformOrigin: 'center center',
              willChange: syncWithIntro ? 'transform' : 'auto',
            }}
          >
            JU LU HOGAR
          </motion.span>
        </button>

        <motion.div
          className="flex items-center gap-1 shrink-0"
          initial={false}
          animate={{
            opacity: showControls ? 1 : 0,
            y: showControls ? 0 : 10,
          }}
          transition={
            syncWithIntro
              ? { duration: controlsFadeDuration, ease: SMOOTH_EASE }
              : { duration: 0 }
          }
          style={syncWithIntro ? { willChange: 'transform, opacity' } : undefined}
        >
          {isSignedIn && (
            <button
              type="button"
              onClick={openNotifications}
              aria-label={`Notificaciones (${unreadCount} sin leer)`}
              className={`relative w-10 h-10 rounded-full flex items-center justify-center transition-colors ${iconHoverClass} ${
                showControls ? '' : 'pointer-events-none'
              }`}
            >
              <Bell className="w-5 h-5" />
              {unreadCount > 0 && (
                <span
                  className="absolute top-1 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold tabular-nums flex items-center justify-center shadow-xs"
                  style={badgeStyle}
                >
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenCart}
            aria-label={`Abrir carrito (${cartCount})`}
            className={`relative w-10 h-10 rounded-full flex items-center justify-center transition-colors ${iconHoverClass} ${
              showControls ? '' : 'pointer-events-none'
            }`}
          >
            <ShoppingBag className="w-5 h-5" />
            {cartCount > 0 && (
              <span
                className="absolute top-1 right-0.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold tabular-nums flex items-center justify-center shadow-xs"
                style={badgeStyle}
              >
                {cartCount}
              </span>
            )}
          </button>
        </motion.div>
      </div>
    </header>
  );
}
