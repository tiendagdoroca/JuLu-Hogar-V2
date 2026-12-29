import type { ReactNode } from 'react';

interface StoreProtectionProps {
  children: ReactNode;
  className?: string;
}

/**
 * Applies deterrent copy/image protection strictly on public storefront views.
 * Never wraps /admin so inputs and management workflows remain unaffected.
 */
export function StoreProtection({ children, className = '' }: StoreProtectionProps) {
  return (
    <div
      className={`store-protected ${className}`}
      onContextMenu={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('input, textarea, select')) return;
        e.preventDefault();
      }}
      onDragStart={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.tagName === 'IMG') {
          e.preventDefault();
        }
      }}
    >
      {children}
    </div>
  );
}
