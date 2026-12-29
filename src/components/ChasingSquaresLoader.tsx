import type { CSSProperties } from 'react';

export type ChasingSquaresTone = 'cream' | 'theme' | 'dark';
export type ChasingSquaresSize = 'auto' | 'xs' | 'sm' | 'md' | 'lg';

interface ChasingSquaresLoaderProps {
  tone?: ChasingSquaresTone;
  size?: ChasingSquaresSize;
  paused?: boolean;
  className?: string;
  label?: string;
}

const SIZE_CLASSES: Record<ChasingSquaresSize, { box: string; gap: string }> = {
  auto: {
    box: 'w-[28%] min-w-[20px] max-w-[48px] aspect-square',
    gap: '4px',
  },
  xs: {
    box: 'w-5 h-5',
    gap: '2.5px',
  },
  sm: {
    box: 'w-7 h-7',
    gap: '3.5px',
  },
  md: {
    box: 'w-10 h-10',
    gap: '4.5px',
  },
  lg: {
    box: 'w-12 h-12',
    gap: '5px',
  },
};

const TONE_PALETTES: Record<
  ChasingSquaresTone,
  [CSSProperties, CSSProperties, CSSProperties]
> = {
  // Light cream/white surfaces (#F4F5EC / #FBFBF7)
  cream: [
    { backgroundColor: 'var(--theme, #2C3E2E)' },
    { backgroundColor: '#8B928C' },
    { backgroundColor: '#D4DACF' },
  ],
  // Colored dynamic theme hero surfaces (var(--theme))
  theme: [
    {
      backgroundColor: 'var(--theme, #2C3E2E)',
      boxShadow: 'inset 0 0 0 1.5px var(--theme-border, rgba(255,255,255,0.45))',
    },
    { backgroundColor: 'var(--theme-muted, rgba(251,251,247,0.58))' },
    { backgroundColor: 'var(--theme-soft, #E6EAE0)' },
  ],
  // Dark admin surfaces (#0B0D0C / #131614)
  dark: [
    {
      backgroundColor: 'var(--theme, #3F5942)',
      boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.18)',
    },
    { backgroundColor: '#727A74' },
    { backgroundColor: '#DDE3DD' },
  ],
};

/**
 * 2x2 clockwise chasing squares loader (3 rounded squares + 1 empty cell).
 * Pure CSS transform animation (0.3s pause + 0.2s move, 2s full cycle, delays 0 / -0.5 / -1s).
 */
export function ChasingSquaresLoader({
  tone = 'cream',
  size = 'auto',
  paused = false,
  className = '',
  label = 'Cargando imagen',
}: ChasingSquaresLoaderProps) {
  const sizeSpec = SIZE_CLASSES[size];
  const palette = TONE_PALETTES[tone];
  const delays = ['0s', '-0.5s', '-1s'] as const;

  const containerStyle = {
    ['--cs-gap' as string]: sizeSpec.gap,
  } as CSSProperties;

  return (
    <div
      role={paused ? 'img' : 'status'}
      aria-label={label}
      className={`relative shrink-0 ${sizeSpec.box} ${className}`}
      style={containerStyle}
    >
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          aria-hidden="true"
          className={`chasing-square chasing-square-${i + 1} ${
            paused ? 'chasing-square-paused' : ''
          }`}
          style={{
            ...palette[i],
            animationDelay: delays[i],
          }}
        />
      ))}
    </div>
  );
}
