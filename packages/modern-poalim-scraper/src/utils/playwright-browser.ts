import {
  chromium,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type LaunchOptions,
  type Page,
} from 'playwright';
import type { ScraperBrowserSettings } from './browser-settings.js';
import { buildUserAgentOverride, type UserAgentOverrideParams } from './user-agent-params.js';

/**
 * The launch options of the one Playwright browser `init()` shares between the migrated scrapers: the
 * minimal anti-bot set.
 * - `channel: 'chromium'` runs Playwright's full Chromium build (`chromium`, not the stripped-down
 *   `chromium-headless-shell` that plain `headless: true` picks) in Chrome's new headless mode, which
 *   is the same browser as headed Chrome minus the window. With `headless: false` it runs headed.
 * - `--disable-blink-features=AutomationControlled` keeps `navigator.webdriver` false.
 *
 * No `--user-agent` here: the configured user agent goes through `newScraperPage`'s settings, which
 * also derives matching client hints from it.
 */
export function scraperLaunchOptions({
  headless = true,
}: Pick<ScraperBrowserSettings, 'headless'> = {}): LaunchOptions {
  return {
    channel: 'chromium',
    headless,
    args: ['--disable-blink-features=AutomationControlled'],
  };
}

/** Launches the shared browser (`scraperLaunchOptions`). The caller owns it and must close it. */
export function launchScraperBrowser(settings?: Pick<ScraperBrowserSettings, 'headless'>) {
  return chromium.launch(scraperLaunchOptions(settings));
}

/** The override `newScraperPage` sent to the first page of a context, for the pages it opens later. */
const contextOverrides = new WeakMap<BrowserContext, UserAgentOverrideParams>();

/** The override of each later page of a `newScraperPage` context, while it is in flight. */
const pendingOverrides = new WeakMap<Page, Promise<unknown>>();

/**
 * Sends the override to a page of a `newScraperPage` context (once per page: the context's `page`
 * listener and `openScraperTab` share the result).
 */
function overrideLaterPage(context: BrowserContext, page: Page): Promise<unknown> {
  let pending = pendingOverrides.get(page);
  if (!pending) {
    pending = playwrightUserAgentOverride(page, contextOverrides.get(context));
    pendingOverrides.set(page, pending);
  }
  return pending;
}

/**
 * Opens another tab in a `newScraperPage` context and returns it once its user-agent override has
 * been sent, so that its first navigation already carries the final user agent and client hints.
 * Use it instead of `context.newPage()` for a tab the scraper navigates at once (a sibling tab
 * sharing the login): the context's `page` listener overrides the tab too, but a few milliseconds
 * after it exists, and nothing else can wait for that. It does not depend on the listener having
 * run yet. Never rejects because of the override (see `playwrightUserAgentOverride`).
 */
export async function openScraperTab(context: BrowserContext): Promise<Page> {
  const tab = await context.newPage();
  await overrideLaterPage(context, tab);
  return tab;
}

/**
 * The standard way for a Playwright scraper to open its page: a fresh context on an
 * already-launched `browser` (it never launches or closes one), and one page in it. It is the single
 * owner of the scraper's user agent: the configured `settings.userAgent` goes to the context, and
 * every page of that context, the first one and any popup it opens later, gets the user-agent
 * override (`playwrightUserAgentOverride`). The caller owns the returned context and must close it
 * (closing the browser does too); if opening the page fails, the context is closed here before the
 * error is rethrown.
 *
 * Context options: downloads are accepted unless `extraContextOptions` says otherwise. Nothing else
 * is set (Playwright's default viewport and locale stay), and `userAgent` is only taken from
 * `settings`.
 *
 * Popups: the override is a CDP command sent per page, while the context `userAgent` is applied by
 * Playwright to every page as it is created, and a popup's `'page'` event only fires after its first
 * navigation has committed. So what a popup's first request carries depends on the settings:
 * - With a configured `settings.userAgent`, the override is computed up front and its (rewritten)
 *   `userAgent` is the context's, so every request of every page already carries the final user
 *   agent. Only the client hints (`Sec-CH-UA*`) of a popup's first request still come from the
 *   browser's defaults, until the override lands a few milliseconds later (about 30 ms measured with
 *   Chrome 158). The popup needs no `evaluate`, because the same override is sent to every page.
 * - Without one, the real user agent is learned from the first page (`navigator.userAgent`) and the
 *   override computed from it is sent to every later page too, with no `evaluate` of their own:
 *   asking a page that is being navigated fails ("Execution context was destroyed"). The override
 *   still lands about 30 ms after a popup exists, so requests it makes in that window (typically
 *   its first navigation) carry the headless user agent and default client hints. That is accepted
 *   for popups, which only serve downloads and date pickers on the bank's own site. A caller that
 *   opens a tab and navigates it at once (a sibling tab) uses `openScraperTab`, which closes the
 *   window.
 */
export async function newScraperPage(
  browser: Browser,
  settings?: ScraperBrowserSettings,
  extraContextOptions?: Omit<BrowserContextOptions, 'userAgent'>,
): Promise<{ context: BrowserContext; page: Page }> {
  // The rewrite is idempotent, so the context can take the already-rewritten user agent.
  const configured = settings?.userAgent
    ? buildUserAgentOverride(settings.userAgent, browser.version())
    : undefined;
  const context = await browser.newContext({
    acceptDownloads: true,
    ...extraContextOptions,
    ...(configured ? { userAgent: configured.userAgent } : {}),
  });
  try {
    const page = await context.newPage();
    // Later pages reuse the first page's override instead of asking for their own user agent (see
    // the popups note above). If the first page's override failed there is none, and they ask.
    const override = (await playwrightUserAgentOverride(page, configured)) ?? configured;
    if (override) {
      contextOverrides.set(context, override);
    }
    // Registered after the first page exists and is overridden, so no page is done twice.
    context.on('page', popup => void overrideLaterPage(context, popup));
    return { context, page };
  } catch (error) {
    await context.close().catch(() => {});
    throw error;
  }
}

/**
 * Makes a Playwright page look like a regular desktop Chrome (see `buildUserAgentOverride`); the
 * Playwright counterpart of the Puppeteer `userAgentOverride` (no longer called, removed in the
 * cleanup PR). `newScraperPage` calls it for every
 * page it opens; call it directly only for a page created outside that helper, such as the default
 * context of a browser attached to with `connectOverCDP`.
 *
 * By default the override is built from the user agent the page really sends, so it follows a
 * context-level `userAgent` when one was configured and the browser's own user agent otherwise.
 * `newScraperPage` passes the `override` it computed up front instead, which saves the round trip.
 * Either way it replaces that user agent and also supplies client hints that match it, which
 * Playwright's `userAgent` option alone does not (it keeps the browser's real brands and version).
 * Sent over a CDP session of the page, the override wins over the context's `userAgent`: it applies
 * to the User-Agent and `Sec-CH-UA*` request headers, to `navigator.userAgent` / `userAgentData`,
 * across navigations and in iframes. It is per page: other pages of the context are not covered.
 *
 * Never throws: on failure it warns and the page keeps its current user agent. A page that closed
 * meanwhile is skipped silently. Resolves with the override it sent, or undefined when it sent none.
 */
export async function playwrightUserAgentOverride(
  page: Page,
  override?: UserAgentOverrideParams,
): Promise<UserAgentOverrideParams | undefined> {
  try {
    const params =
      override ??
      buildUserAgentOverride(
        await page.evaluate(() => navigator.userAgent),
        // Playwright's `browser.version()` is a bare version such as `158.0.1.2`.
        page.context().browser()?.version() ?? '',
      );
    // Keep the session attached: the override is dropped when it detaches. It closes with the page.
    const client = await page.context().newCDPSession(page);
    await client.send('Network.setUserAgentOverride', params);
    return params;
  } catch (error) {
    if (!page.isClosed()) {
      console.warn('Failed to set user agent override:', error);
    }
    return undefined;
  }
}
