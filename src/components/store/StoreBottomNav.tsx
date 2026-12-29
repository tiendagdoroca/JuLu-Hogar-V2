import { useEffect, useLayoutEffect, useRef } from 'react';
import { AnimatePresence, motion, useAnimationControls } from 'framer-motion';
import { Heart, Home, Search, User } from 'lucide-react';
import { BrokenHeartIcon, useFlyArrival } from '../FlyToTarget';
import { useShop } from '../../context/ShopContext';

export type BottomNavKey = 'home' | 'search' | 'favorites' | 'profile';

interface StoreBottomNavProps {
  active: BottomNavKey;
  onSelect: (key: BottomNavKey) => void;
}

export function StoreBottomNav({ active, onSelect }: StoreBottomNavProps) {
  const { favorites } = useShop();
  const { arrivalCount, breakCompletionCount, highlighted, breaking, breakingId, pending } =
    useFlyArrival('favorites');
  const bounceControls = useAnimationControls();
  const prevArrivalRef = useRef(arrivalCount);
  const prevBreakCompletionRef = useRef(breakCompletionCount);

  useEffect(() => {
    if (arrivalCount <= prevArrivalRef.current) {
      prevArrivalRef.current = arrivalCount;
      return;
    }
    prevArrivalRef.current = arrivalCount;
    void bounceControls.start({
      scale: [1, 1.32, 0.88, 1.12, 1],
      transition: { duration: 0.45, ease: 'easeOut' },
    });
  }, [arrivalCount, bounceControls]);

  useLayoutEffect(() => {
    if (breakCompletionCount <= prevBreakCompletionRef.current) {
      prevBreakCompletionRef.current = breakCompletionCount;
      return;
    }
    prevBreakCompletionRef.current = breakCompletionCount;
    if (breaking) return;
    bounceControls.set({ scale: 0.4, opacity: 0 });
    void bounceControls.start({
      scale: [0.4, 1.15, 1],
      opacity: [0, 1, 1],
      transition: { duration: 0.35, times: [0, 0.65, 1], ease: 'easeOut' },
    });
  }, [bounceControls, breakCompletionCount, breaking]);

  const visibleFavCount = Math.max(0, favorites.length - pending);

  const items: { key: BottomNavKey; label: string; icon: typeof Home; badge?: number }[] = [
    { key: 'home', label: 'Inicio', icon: Home },
    { key: 'search', label: 'Buscar', icon: Search },
    {
      key: 'favorites',
      label: 'Favoritos',
      icon: Heart,
      badge: visibleFavCount > 0 ? visibleFavCount : undefined,
    },
    { key: 'profile', label: 'Perfil', icon: User },
  ];

  return (
    <nav
      className="lg:hidden shrink-0 border-t border-[#161C17]/10 bg-[#FBFBF7]/96 backdrop-blur-md pb-safe z-30"
      aria-label="Navegación inferior"
    >
      <div className="h-16 px-2 flex items-center justify-around">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.key;
          const isFavTarget = item.key === 'favorites';
          const isFavHighlighted = isFavTarget && highlighted;

          if (isFavTarget) {
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onSelect(item.key)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center gap-1 min-w-[68px] h-12 rounded-2xl transition-colors duration-200 ${
                  isFavHighlighted
                    ? 'text-[#E11D48]'
                    : isActive
                      ? 'text-[#161C17]'
                      : 'text-[#566057] hover:text-[#161C17]'
                }`}
              >
                <AnimatePresence>
                  {isFavHighlighted && (
                    <motion.span
                      key={`guardado-${arrivalCount}`}
                      initial={{ opacity: 0, y: 6, scale: 0.9 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, scale: 0.92 }}
                      transition={{ duration: 0.22, ease: 'easeOut' }}
                      className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-[#E11D48] text-white text-[10px] font-bold leading-tight whitespace-nowrap shadow-md"
                    >
                      Guardado
                    </motion.span>
                  )}
                </AnimatePresence>

                <span className="relative block w-5 h-5 shrink-0">
                  <span data-fly-target="favorites" className="relative block w-5 h-5 shrink-0">
                    {breaking ? (
                      <span className="absolute inset-0">
                        <BrokenHeartIcon key={breakingId} className="w-5 h-5" />
                      </span>
                    ) : (
                      <motion.span
                        animate={bounceControls}
                        className="absolute inset-0 flex items-center justify-center will-change-[transform,opacity]"
                      >
                        <Icon
                          className={`w-5 h-5 transition-colors duration-200 ${
                            isFavHighlighted
                              ? 'fill-[#E11D48] text-[#E11D48]'
                              : isActive
                                ? 'fill-current'
                                : ''
                          }`}
                        />
                      </motion.span>
                    )}
                  </span>
                  {item.badge !== undefined && (
                    <span
                      className={`absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full text-[10px] font-bold tabular-nums flex items-center justify-center transition-colors duration-200 ${
                        isFavHighlighted
                          ? 'bg-[#E11D48] text-white'
                          : 'bg-[#161C17] text-[#FBFBF7]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </span>
                <span className={`text-[11px] leading-none ${isActive ? 'font-bold' : 'font-medium'}`}>
                  {item.label}
                </span>
              </button>
            );
          }

          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onSelect(item.key)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 min-w-[68px] h-12 rounded-2xl transition-colors ${
                isActive ? 'text-[#161C17]' : 'text-[#566057] hover:text-[#161C17]'
              }`}
            >
              <span className="relative">
                <Icon className="w-5 h-5" />
                {item.badge !== undefined && (
                  <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#161C17] text-[#FBFBF7] text-[10px] font-bold tabular-nums flex items-center justify-center">
                    {item.badge}
                  </span>
                )}
              </span>
              <span className={`text-[11px] leading-none ${isActive ? 'font-bold' : 'font-medium'}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
