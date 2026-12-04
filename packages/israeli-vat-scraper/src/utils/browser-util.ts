import { chromium, type Browser, type Page } from 'playwright';
import { login } from '../handlers/login-handler.js';
import { waitAndClick, waitForSelectorPlus } from './page-util.js';
import type { Logger } from './types.js';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/68.0.3419.0 Safari/537.36';

const closeBrowser = async (browser: Browser | null | undefined): Promise<void> => {
  await browser?.close().catch(() => undefined);
};

/** Best-effort close of the browser that owns the page (each page has a browser of its own). */
export const closePageBrowser = (page: Page | null | undefined): Promise<void> =>
  closeBrowser(page?.context().browser());

const navigateYearToMonth = async (
  page: Page,
  monthIndex: number,
  logger: Logger,
): Promise<void> => {
  try {
    const selector = `#dgDuchot > tbody > tr:nth-child(${monthIndex + 2}) > td:nth-child(1) > a`;

    await waitAndClick(page, selector, logger);

    return;
  } catch (e) {
    throw new Error(`navigateYearToMonth - ${(e as Error)?.message}`, { cause: e });
  }
};

export const newPageByMonth = async (
  showBrowser: boolean,
  year: string,
  monthIndex: number,
  logger: Logger,
): Promise<Page> => {
  try {
    const page = await newPageByYear(showBrowser, year, logger);

    try {
      await navigateYearToMonth(page, monthIndex, logger);
    } catch (e) {
      await closePageBrowser(page);
      throw e;
    }

    return page;
  } catch (e) {
    throw new Error(`newPageByMonth - ${(e as Error)?.message}`, { cause: e });
  }
};

export const navigateHomeToYear = async (
  page: Page,
  year: string,
  logger: Logger,
): Promise<void> => {
  try {
    const yearSelect = await waitForSelectorPlus(page, '#ContentUsersPage_DdlTkufa', logger);

    await yearSelect.selectOption({ value: year });

    return;
  } catch (e) {
    throw new Error(`navigateHomeToYear - ${(e as Error)?.message}`, { cause: e });
  }
};

export const newPageByYear = async (
  showBrowser: boolean,
  year: string,
  logger: Logger,
): Promise<Page> => {
  try {
    const page = await newHomePage(showBrowser, logger);

    try {
      await navigateHomeToYear(page, year, logger);
    } catch (e) {
      await closePageBrowser(page);
      throw e;
    }

    return page;
  } catch (e) {
    throw new Error(`newPageByYear - ${(e as Error)?.message}`, { cause: e });
  }
};

export const newHomePage = async (showBrowser: boolean, logger: Logger): Promise<Page> => {
  try {
    const browser = await chromium.launch({
      headless: !showBrowser,
    });
    try {
      const context = await browser.newContext({
        userAgent: USER_AGENT,
        // Puppeteer's default viewport
        viewport: { width: 800, height: 600 },
      });
      const page = await context.newPage();

      await login(page, logger);

      // Wait for `load`: the page's onload scripts can reset form fields that are set right after
      await page.goto('https://www.misim.gov.il/emdvhmfrt/wViewDuchot.aspx', {
        waitUntil: 'load',
      });

      return page;
    } catch (e) {
      await closeBrowser(browser);
      throw e;
    }
  } catch (e) {
    throw new Error(`newHomePage - ${(e as Error)?.message}`, { cause: e });
  }
};
