/**
 * Whether an error means the browser, its context or the Poalim page is gone, so that every later
 * step of the scrape would fail the same way: Playwright's `TargetClosedError` (and its message,
 * for errors rethrown as plain ones), and the scraper's own "browser was closed by close()". Any
 * other error is one fetch's failure.
 */
export function isBrowserGone(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.name === 'TargetClosedError' ||
    /Target page, context or browser has been closed|browser was closed by close\(\)/.test(
      error.message,
    )
  );
}
