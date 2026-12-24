import { useRef } from 'react';

type Pointer = {
  onClick: () => void;
  onMouseMove: (state: { activeLabel?: string | number }) => void;
  onMouseLeave: () => void;
};

/** Makes a chart of periods aim at the period under the pointer and open it on a click. */
export function usePeriodPointer({
  periods,
  onSelectPeriod,
  onAimPeriod,
  periodAt = label => label,
}: {
  periods: readonly { key: string; totals: { transactionsCount: number } }[];
  onSelectPeriod: (key: string) => void;
  /** The period under the pointer, or null when it leaves. */
  onAimPeriod: (key: string | null) => void;
  /** The period a point of the chart belongs to, when the chart is not drawn by period. */
  periodAt?: (label: string) => string | null;
}): Pointer {
  const pointed = useRef<string | null>(null);
  const aim = (key: string | null): void => {
    pointed.current = key;
    onAimPeriod(key);
  };
  const selectPointed = (): void => {
    const period = periods.find(({ key }) => key === pointed.current);
    // A period with nothing in it has no details to open.
    if (period && period.totals.transactionsCount > 0) {
      onSelectPeriod(period.key);
    }
  };
  return {
    // The chart works out which period the pointer is on in the next frame. A tap moves the pointer
    // and clicks within one frame, so the click has to wait for it, or it gets the previous period.
    onClick: () => void requestAnimationFrame(selectPointed),
    onMouseMove: ({ activeLabel }) =>
      aim(activeLabel == null ? null : periodAt(String(activeLabel))),
    onMouseLeave: () => aim(null),
  };
}
