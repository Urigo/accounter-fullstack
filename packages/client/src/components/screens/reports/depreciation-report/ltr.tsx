import type { ReactElement, ReactNode } from 'react';

/**
 * Keeps an amount, percentage or date left-to-right inside an RTL cell, so `(1,234)` and
 * `09/10/2024` don't get reordered by the bidi algorithm. Harmless in LTR.
 */
export function Ltr({ children }: { children: ReactNode }): ReactElement {
  return (
    <span dir="ltr" className="whitespace-nowrap tabular-nums">
      {children}
    </span>
  );
}
