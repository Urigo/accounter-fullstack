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

puppeteer.use(StealthPlugin());

export async function init({ headless = true, userAgent }: ScraperBrowserSettings = {}) {
  /* this initiates browser and returns every scraper as function */
  /* each scraper opens its own page                              */
  const browser = await puppeteer.launch({
    headless,
    args: userAgent ? [`--user-agent=${userAgent}`] : [],
  });

  return {
    hapoalim: async (credentials: HapoalimCredentials, options?: HapoalimOptions) => {
      //return hapoalim.init
      const page = await newPage(browser);
      return hapoalim(page, credentials, options);
    },
    isracard: async (credentials: IsracardCredentials, options?: IsracardOptions) => {
      //return isracard.init
      const page = await newPage(browser);
      return isracard(page, credentials, options);
    },
    amex: async (credentials: AmexCredentials, options?: AmexOptions) => {
      //return amex.init
      const page = await newPage(browser);
      return amex(page, credentials, options);
    },
    cal: async (credentials: CalCredentials, options?: CalOptions) => {
      //return cal.init
      const page = await newPage(browser);
      return cal(page, credentials, options);
    },
    discount: async (credentials: DiscountCredentials, options?: DiscountOptions) => {
      //return discount.init
      const page = await newPage(browser);
      return discount(page, credentials, options);
    },
    max: async (credentials: MaxCredentials, options?: MaxOptions) => {
      const page = await newPage(browser);
      return max(page, credentials, options);
    },
    leumi: async (credentials: LeumiCredentials | undefined, options?: LeumiOptions) => {
      const page = await newPage(browser);
      return leumi(page, credentials, options);
    },
    otsarHahayal: async (credentials: OtsarHahayalCredentials, options?: OtsarHahayalOptions) => {
      return otsarHahayal(credentials, options, { headless, userAgent });
    },
    close: () => {
      return browser.close();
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
