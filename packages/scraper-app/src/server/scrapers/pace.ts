/**
 * The pause between two requests for a card company's months, so the scrape does not read as a
 * burst (Isracard in particular blocks those). It used to be 2–5 seconds before every month, the
 * first one included; the first request needs none, and a shorter, jittered gap still spaces the
 * rest out.
 */
export const MONTH_PAUSE_MS = { min: 800, max: 1800 } as const;

export function pauseBeforeMonth(index: number): Promise<void> {
  if (index === 0) return Promise.resolve();
  const ms = MONTH_PAUSE_MS.min + Math.random() * (MONTH_PAUSE_MS.max - MONTH_PAUSE_MS.min);
  return new Promise(resolve => setTimeout(resolve, ms));
}
