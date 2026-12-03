import type { Browser, BrowserContext, BrowserContextOptions, Page } from 'playwright';
import type { ScraperBrowserSettings } from './browser-settings.js';
import { buildUserAgentOverride } from './user-agent-params.js';

/**
 * The standard way for a Playwright scraper to open its page: a fresh context on an
 * already-launched `browser` (it never launches or closes one), and one page in it. It is the single
 * owner of the scraper's user agent: the configured `settings.userAgent` goes to the context, and
 * every page of that context, the first one and any popup it opens later, gets
 * `playwrightUserAgentOverride`.
 *
 * Context options: downloads are accepted unless `extraContextOptions` says otherwise. Nothing else
 * is set (Playwright's default viewport and locale stay), and `userAgent` is only taken from
 * `settings`.
 *
 * Popups: the override is a CDP command sent per page, while the context `userAgent` is applied by
 * Playwright to every page as it is created. A popup therefore gets the override a moment after it
 * exists (about 30 ms, measured with Chrome 158). From then on `navigator.userAgent`,
 * `userAgentData` and every request of the popup carry the override, but requests the popup makes
 * inside that window (its first navigation, typically) still go out with the context's user agent
 * (the configured one, or else the headless one) and the browser's default client hints. That is
 * accepted: popups here only serve downloads and date pickers on the bank's own site, and the page
 * that logs in is overridden before it is returned. If a live run shows it matters, compute the
 * override once up front and pass its `userAgent` as the context's.
 */
export async function newScraperPage(
  browser: Browser,
  settings?: ScraperBrowserSettings,
  extraContextOptions?: Omit<BrowserContextOptions, 'userAgent'>,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    acceptDownloads: true,
    ...extraContextOptions,
    ...(settings?.userAgent ? { userAgent: settings.userAgent } : {}),
  });
  const page = await context.newPage();
  // Registered after the first page exists, which is overridden right here, so no page is done twice.
  context.on('page', popup => void playwrightUserAgentOverride(popup));
  await playwrightUserAgentOverride(page);
  return { context, page };
}

/**
 * Makes a Playwright page look like a regular desktop Chrome (see `buildUserAgentOverride`); the
 * Playwright counterpart of `userAgentOverride` for Puppeteer. `newScraperPage` calls it for every
 * page it opens; call it directly only for a page created outside that helper.
 *
 * The override is built from the user agent the page really sends, so it follows a context-level
 * `userAgent` when one was configured and the browser's own user agent otherwise. It replaces that
 * user agent and also supplies client hints that match it, which Playwright's `userAgent` option
 * alone does not (it keeps the browser's real brands and version). Sent over a CDP session of the
 * page, the override wins over the context's `userAgent`: it applies to the User-Agent and
 * `Sec-CH-UA*` request headers, to `navigator.userAgent` / `userAgentData`, across navigations and
 * in iframes. It is per page: other pages of the context are not covered.
 *
 * Never throws: on failure it warns and the page keeps its current user agent. A page that closed
 * meanwhile is skipped silently.
 */
export async function playwrightUserAgentOverride(page: Page) {
  try {
    const userAgent = await page.evaluate(() => navigator.userAgent);
    // Playwright's `browser.version()` is a bare version such as `158.0.1.2`.
    const browserVersion = page.context().browser()?.version() ?? '';
    // Keep the session attached: the override is dropped when it detaches. It closes with the page.
    const client = await page.context().newCDPSession(page);
    await client.send(
      'Network.setUserAgentOverride',
      buildUserAgentOverride(userAgent, browserVersion),
    );
  } catch (error) {
    if (page.isClosed()) {
      return;
    }
    console.warn('Failed to set user agent override:', error);
  }
}
