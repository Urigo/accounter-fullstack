import { errors, type Locator, type Page } from 'playwright';
import type { Logger } from './types.js';

export const sleep = (ms: number): Promise<void> => {
  return new Promise(resolve => setTimeout(resolve, ms));
};

export const waitAndClick = async (page: Page, selector: string, logger: Logger): Promise<void> => {
  const button = await waitForSelectorPlus(page, selector, logger);
  await button.click();
};

/**
 * Wait for the selector to be attached to the DOM. If that times out, reload the page once and wait
 * again (the VAT site is flaky); any other error is rethrown as is. Rejects if the element is still
 * missing after the reload.
 *
 * Resolves to the first match, as Puppeteer's `waitForSelector` did: Playwright locators are strict
 * and throw on several matches, and the live markup of some selectors here is unverified.
 */
export const waitForSelectorPlus = async (
  page: Page,
  selector: string,
  logger: Logger,
): Promise<Locator> => {
  const locator = page.locator(selector).first();
  try {
    await locator.waitFor({ state: 'attached' });
  } catch (e) {
    if (!(e instanceof errors.TimeoutError)) {
      throw e;
    }
    logger.debug(`Activating safety net for selector ${selector}`);
    await page.reload({ waitUntil: 'networkidle' });
    await locator.waitFor({ state: 'attached' });
  }
  return locator;
};
