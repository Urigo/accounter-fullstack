import type { Page as PlaywrightPage } from 'playwright';
import { leumi, type LeumiCredentials, type LeumiOptions } from './scrapers/leumi/index.js';
import { max, MaxOptions, type MaxCredentials } from './scrapers/max.js';
import {
  otsarHahayal,
  OtsarHahayalCredentials,
  OtsarHahayalOptions,
} from './scrapers/otsar-hahayal/index.js';
import {
  amex,
  AmexCredentials,
  AmexOptions,
  cal,
  CalCredentials,
  CalOptions,
  discount,
  DiscountCredentials,
  DiscountOptions,
  hapoalim,
  HapoalimCredentials,
  HapoalimOptions,
  isracard,
  IsracardCredentials,
  IsracardOptions,
} from './scrapers/scrapers-index.js';
import type { ScraperBrowserSettings } from './utils/browser-settings.js';
import { launchScraperBrowser, newScraperPage } from './utils/playwright-browser.js';

// The 1024x768 the scrapers' pages have always had (the size the Puppeteer scrapers used); every
// scraper but Otsar Hahayal keeps it.
const VIEWPORT = { width: 1024, height: 768 };

/** What `lazyBrowser` needs of a browser. */
interface LaunchedBrowser {
  close(): Promise<void>;
  on(event: 'disconnected', listener: () => void): unknown;
}

/**
 * A browser that is launched on first use. The launch promise is memoised, so concurrent first calls
 * share one launch, and it is dropped when the launch fails, so the next call tries again. It is
 * dropped as well when the launched browser disconnects (it crashed or was killed), so the next call
 * relaunches instead of reusing a dead browser.
 * `close()` closes the browser if one was (or is being) launched, and makes later `get()` calls
 * fail, because a browser relaunched after `close()` would never be closed.
 */
function lazyBrowser<B extends LaunchedBrowser>(name: string, launch: () => Promise<B>) {
  let launching: Promise<B> | undefined;
  let closed = false;
  return {
    get(): Promise<B> {
      if (closed) {
        return Promise.reject(new Error(`The ${name} browser was closed by close()`));
      }
      const current: Promise<B> = (launching ??= launch()
        .then(browser => {
          browser.on('disconnected', () => {
            // A newer launch must survive the late event of an older browser.
            if (launching === current) {
              launching = undefined;
            }
          });
          return browser;
        })
        .catch((error: unknown) => {
          launching = undefined;
          throw error;
        }));
      return current;
    },
    async close() {
      closed = true;
      const browser = await launching?.catch(() => undefined);
      await browser?.close();
      // Only after a successful close: if it rejects, `launching` still names the browser, so a
      // second `close()` tries again instead of leaving it running. `get()` fails either way.
      launching = undefined;
    },
  };
}

export async function init({ headless = true, userAgent }: ScraperBrowserSettings = {}) {
  // Returns every scraper as a function; each opens its own page. No browser starts here: the one
  // browser launches on the first call that needs it, and `close()` closes it.

  // The scrapers share this browser; see `scraperLaunchOptions` for the anti-bot set.
  const playwrightBrowser = lazyBrowser('Playwright', () => launchScraperBrowser({ headless }));

  /**
   * Hands a scraper a page in its own context on the shared Playwright browser. Contexts
   * are not tracked: the scraper's page outlives its function (the returned getters keep using it),
   * so only `close()` ends them, by closing the browser, which closes every context in it. A scraper
   * that throws never returns its getters, so its context is closed right away instead. The
   * context options default to the 1024x768 viewport every scraper but Otsar Hahayal uses.
   */
  const withPlaywrightPage = async <T>(
    run: (page: PlaywrightPage) => Promise<T>,
    contextOptions: Parameters<typeof newScraperPage>[2] = { viewport: VIEWPORT },
  ): Promise<T> => {
    const browser = await playwrightBrowser.get();
    const { context, page } = await newScraperPage(
      browser,
      { headless, userAgent },
      contextOptions,
    );
    try {
      return await run(page);
    } catch (error) {
      await context.close().catch(() => {});
      throw error;
    }
  };

  return {
    hapoalim: async (credentials: HapoalimCredentials, options?: HapoalimOptions) => {
      return withPlaywrightPage(page => hapoalim(page, credentials, options));
    },
    isracard: async (credentials: IsracardCredentials, options?: IsracardOptions) => {
      return withPlaywrightPage(page => isracard(page, credentials, options));
    },
    amex: async (credentials: AmexCredentials, options?: AmexOptions) => {
      return withPlaywrightPage(page => amex(page, credentials, options));
    },
    cal: async (credentials: CalCredentials, options?: CalOptions) => {
      return withPlaywrightPage(page => cal(page, credentials, options));
    },
    discount: async (credentials: DiscountCredentials, options?: DiscountOptions) => {
      return withPlaywrightPage(page => discount(page, credentials, options));
    },
    max: async (credentials: MaxCredentials, options?: MaxOptions) => {
      return withPlaywrightPage(page => max(page, credentials, { ...options, headless }));
    },
    leumi: async (credentials: LeumiCredentials | undefined, options?: LeumiOptions) => {
      return withPlaywrightPage(page => leumi(page, credentials, options));
    },
    otsarHahayal: async (credentials: OtsarHahayalCredentials, options?: OtsarHahayalOptions) => {
      // Playwright's default viewport (none set here) and downloads, for its foreign-transactions
      // export. Its own `close()` closes just its context; `init().close()` closes the browser.
      return withPlaywrightPage(page => otsarHahayal(page, credentials, options), {
        acceptDownloads: true,
      });
    },
    close: () => playwrightBrowser.close(),
  };
}

export * from './zod-schemas/types.js';
// The core schemas of the Poalim responses a consumer uploads: what decides whether a response is
// usable (see `zod-schemas/two-tier.ts`). Exported so a consumer that keeps its own copy of one can
// check that the two agree.
export { HapoalimILSTransactionsCoreSchema } from './zod-schemas/hapoalim-ils-checking-transactions-schema.js';
export { HapoalimForeignTransactionsCoreSchema } from './zod-schemas/hapoalim-foreign-transactions-schema.js';
export { SwiftTransactionsCoreSchema } from './zod-schemas/swift-transactions-schema.js';
export { HapoalimForeignTransferOrdersCoreSchema } from './zod-schemas/hapoalim-foreign-transfer-orders-schema.js';
export { HapoalimForeignTransferBeneficiariesCoreSchema } from './zod-schemas/hapoalim-foreign-transfer-beneficiaries-schema.js';
export { HapoalimDepositsTaxCollectionCoreSchema } from './zod-schemas/hapoalim-deposits-tax-collection-schema.js';
export { HapoalimSecuritiesTransactionsCoreSchema } from './zod-schemas/hapoalim-securities-transactions-schema.js';
export { HapoalimOptions } from './scrapers/hapoalim.js';
export type { HapoalimResult } from './scrapers/hapoalim.js';
export type {
  HapoalimSecurityPricesResult,
  SecurityHistoryResult,
  SecurityPriceEnvelope,
  SecurityPriceTarget,
  SecurityTableResult,
} from './scrapers/hapoalim-security-prices.js';
// Thrown by the Hapoalim mytrade getters: the SPA never made the API call that carries its session
// (after the boot retry), or a session died during `getSecurityPrices`.
export {
  MytradePageClosedError,
  MytradeSessionEndedError,
  MytradeSessionTimeoutError,
} from './utils/fetch.js';
export type * from './scrapers/leumi/index.js';
export {
  LeumiLoginError,
  LeumiRequestError,
  mapLeumiCurrencyLabel,
  parseLeumiAmount,
} from './scrapers/leumi/index.js';
// Payoneer runs on Playwright with its own browser, so it is not one of `init()`'s scrapers:
// calling it does not start the shared Playwright browser.
export type * from './scrapers/payoneer/index.js';
export {
  describeActivity as describePayoneerActivity,
  PayoneerLoginError,
  PayoneerRequestError,
  payoneer,
  toPayoneerDay,
} from './scrapers/payoneer/index.js';
