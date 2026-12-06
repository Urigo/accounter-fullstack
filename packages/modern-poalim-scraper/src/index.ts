import type { Page as PlaywrightPage } from 'playwright';
import type { Browser as PuppeteerBrowser } from 'puppeteer';
import puppeteer from 'puppeteer-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';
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
import { newPage } from './utils/browser-util.js';
import { launchScraperBrowser, newScraperPage } from './utils/playwright-browser.js';

puppeteer.use(StealthPlugin());

// Puppeteer's `newPage()` (browser-util.ts) uses this size; migrated scrapers keep it.
const VIEWPORT = { width: 1024, height: 768 };

/** What `lazyBrowser` needs of a browser; Puppeteer's and Playwright's both have it. */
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
      launching = undefined;
      await browser?.close();
    },
  };
}

export async function init({ headless = true, userAgent }: ScraperBrowserSettings = {}) {
  // Returns every scraper as a function; each opens its own page. No browser starts here: each
  // launches on the first call that needs it, and `close()` closes whichever were launched.

  // Scrapers still on Puppeteer share this browser (stealth plugin, `--user-agent` launch arg).
  const puppeteerBrowser = lazyBrowser<PuppeteerBrowser>('Puppeteer', () =>
    puppeteer.launch({ headless, args: userAgent ? [`--user-agent=${userAgent}`] : [] }),
  );
  // Migrated scrapers share this one; see `scraperLaunchOptions` for the anti-bot set.
  const playwrightBrowser = lazyBrowser('Playwright', () => launchScraperBrowser({ headless }));

  const newPuppeteerPage = async () => newPage(await puppeteerBrowser.get());

  /**
   * Hands a migrated scraper a page in its own context on the shared Playwright browser. Contexts
   * are not tracked: the scraper's page outlives its function (the returned getters keep using it),
   * so only `close()` ends them, by closing the browser, which closes every context in it. A scraper
   * that throws never returns its getters, so its context is closed right away instead.
   */
  const withPlaywrightPage = async <T>(run: (page: PlaywrightPage) => Promise<T>): Promise<T> => {
    const browser = await playwrightBrowser.get();
    const { context, page } = await newScraperPage(
      browser,
      { headless, userAgent },
      { viewport: VIEWPORT },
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
      //return hapoalim.init
      const page = await newPuppeteerPage();
      return hapoalim(page, credentials, options);
    },
    isracard: async (credentials: IsracardCredentials, options?: IsracardOptions) => {
      return withPlaywrightPage(page => isracard(page, credentials, options));
    },
    amex: async (credentials: AmexCredentials, options?: AmexOptions) => {
      //return amex.init
      const page = await newPuppeteerPage();
      return amex(page, credentials, options);
    },
    cal: async (credentials: CalCredentials, options?: CalOptions) => {
      //return cal.init
      const page = await newPuppeteerPage();
      return cal(page, credentials, options);
    },
    discount: async (credentials: DiscountCredentials, options?: DiscountOptions) => {
      //return discount.init
      const page = await newPuppeteerPage();
      return discount(page, credentials, options);
    },
    max: async (credentials: MaxCredentials, options?: MaxOptions) => {
      const page = await newPuppeteerPage();
      return max(page, credentials, options);
    },
    leumi: async (credentials: LeumiCredentials | undefined, options?: LeumiOptions) => {
      const page = await newPuppeteerPage();
      return leumi(page, credentials, options);
    },
    otsarHahayal: async (credentials: OtsarHahayalCredentials, options?: OtsarHahayalOptions) => {
      return otsarHahayal(credentials, options, { headless, userAgent });
    },
    close: async () => {
      // One failing close must not skip the other.
      const results = await Promise.allSettled([
        puppeteerBrowser.close(),
        playwrightBrowser.close(),
      ]);
      const errors = results.flatMap(result =>
        result.status === 'rejected' ? [result.reason] : [],
      );
      if (errors.length === 1) {
        throw errors[0];
      }
      if (errors.length > 1) {
        throw new AggregateError(errors, 'Failed to close the browsers');
      }
    },
  };
}

export * from './zod-schemas/types.js';
export { HapoalimOptions } from './scrapers/hapoalim.js';
export type * from './scrapers/leumi/index.js';
export {
  LeumiLoginError,
  LeumiRequestError,
  mapLeumiCurrencyLabel,
  parseLeumiAmount,
} from './scrapers/leumi/index.js';
// Payoneer runs on Playwright with its own browser, so it is not one of `init()`'s scrapers:
// calling it does not start the shared Puppeteer browser.
export type * from './scrapers/payoneer/index.js';
export {
  describeActivity as describePayoneerActivity,
  PayoneerLoginError,
  PayoneerRequestError,
  payoneer,
  toPayoneerDay,
} from './scrapers/payoneer/index.js';
