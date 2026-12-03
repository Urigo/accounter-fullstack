import type { Locator, Page } from 'playwright';
import type { Logger } from './types.js';

export const sleep = (ms: number): Promise<void> => {
  return new Promise(resolve => setTimeout(resolve, ms));
};

export const waitAndClick = async (page: Page, selector: string, logger: Logger): Promise<void> => {
  const button = await waitForSelectorPlus(page, selector, logger);
  await button.click();
};

/**
 * Wait for the selector to be present in the DOM. If it doesn't show up in time, reload the page
 * once and wait again (the VAT site is flaky). Rejects if the element is still missing.
 */
export const waitForSelectorPlus = async (
  page: Page,
  selector: string,
  logger: Logger,
): Promise<Locator> => {
  const locator = page.locator(selector);
  try {
    await locator.waitFor({ state: 'attached' });
  } catch {
    logger.debug(`Activating safety net for selector ${selector}`);
    await page.reload({ waitUntil: 'networkidle' });
    await locator.waitFor({ state: 'attached' });
  }
  return locator;
};
