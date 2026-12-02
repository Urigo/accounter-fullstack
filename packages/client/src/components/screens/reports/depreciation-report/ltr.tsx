import type { ReactElement, ReactNode } from 'react';
import { cn } from '../../../../lib/utils.js';

/**
 * Keeps an amount, percentage or date left-to-right inside an RTL cell, so `(1,234)` and
 * `09/10/2024` don't get reordered by the bidi algorithm. Harmless in LTR. Renders nothing for an
 * empty value.
 */
export function Ltr({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}): ReactElement | null {
  if (children == null) {
    return null;
  }
  return (
    <span dir="ltr" className={cn('whitespace-nowrap tabular-nums', className)}>
      {children}
    </span>
  );
}
