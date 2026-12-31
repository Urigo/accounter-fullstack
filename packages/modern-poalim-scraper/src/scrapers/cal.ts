import { subYears } from 'date-fns';
import type { Page } from 'playwright';
import { z } from 'zod';
import { waitUntil } from '../helpers/waiting.js';
import { fetchPostWithinPage } from '../utils/fetch.js';
import { sleep } from '../utils/sleep.js';
import {
  calTransactionsSchema,
  type CalTransaction,
} from './types/cal/get-card-transactions-details.js';

const LOGIN_URL = 'https://www.cal-online.co.il/';
// The first page load can be slow, so it gets more time than a step.
const NAVIGATION_TIMEOUT = 60_000;
// One step of the login: an element to become actionable, or a post-login page to be reached.
const STEP_TIMEOUT = 30_000;
const TRANSACTIONS_REQUEST_ENDPOINT =
  'https://api.cal-online.co.il/Transactions/api/transactionsDetails/getCardTransactionsDetails';

export async function cal(page: Page, credentials: CalCredentials, options: CalOptions = {}) {
  await login(credentials, page);

  const authToken = await getAuthorizationHeader(page);
  const xSiteId = await getXSiteId();

  // Per call: a module-level map would leak the cards of one account into the next one's scraper.
  const last4DigitsToCardIds: Record<string, string> = {}; // last4Digits -> cardId
  for (const card of await getCards(page)) {
    last4DigitsToCardIds[card.last4Digits] = card.cardUniqueId;
  }

  return {
    getMonthTransactions: async (last4Digits: string, month: Date) => {
      const cardId = last4DigitsToCardIds[last4Digits];
      if (!cardId) throw new Error(`Card ID not found for last 4 digits: ${last4Digits}`);
      return fetchMonthCompletedTransactions(page, cardId, authToken, xSiteId, month);
    },
    getTransactions: async () => {
      return fetchTransactions(page, options, authToken, xSiteId);
    },
  };
}

async function login(credentials: CalCredentials, page: Page) {
  // The page comes from `newScraperPage`, which already applied the user agent.
  await page.goto(LOGIN_URL, { waitUntil: 'load', timeout: NAVIGATION_TIMEOUT });

  // Open the login overlay. `click` waits for the button to be visible and stable first.
  await page.locator('#ccLoginDesktopBtn').click({ timeout: STEP_TIMEOUT });

  // The login form lives in an iframe (https://connect.cal-online.co.il/index.html). A frame
  // locator resolves the frame on every use, so there is no frame handle to wait for, and it keeps
  // working if the frame navigates.
  const frame = page.frameLocator('iframe[src*="connect"]').first();

  // Switch to regular login tab
  const regularLogin = frame.locator('#regular-login');
  await regularLogin.waitFor({ timeout: STEP_TIMEOUT });
  // Need small delay after element appears before it becomes clickable: the tab is visible and
  // stable before its handler is attached, which actionability checks cannot see.
  // Couldn't find a better way to handle this
  await sleep(1000);
  await regularLogin.click({ timeout: STEP_TIMEOUT });

  console.debug('clicked regular login');

  // Fill login form within the frame. `fill` sets the value and dispatches `input`, which is what
  // the Angular form controls listen to. If the form turns out to depend on key events (the submit
  // button staying disabled), `pressSequentially` is the fallback.
  await frame
    .locator('[formcontrolname="userName"]')
    .first()
    .fill(credentials.username, { timeout: STEP_TIMEOUT });
  await frame
    .locator('[formcontrolname="password"]')
    .first()
    .fill(credentials.password, { timeout: STEP_TIMEOUT });

  // `click` waits for the submit button to be visible and enabled
  await frame.locator('button[type="submit"]').first().click({ timeout: STEP_TIMEOUT });

  console.debug('Clicked sign in');

  // Handle post-login scenarios
  // Only a visible close button counts: the page may keep hidden ones around.
  const closeButton = page.locator('button.btn-close').filter({ visible: true }).first();
  const passwordChangeForm = page.locator('form[name="changePasswordForm"]').first();
  try {
    // Fast path: wait for the dashboard, the tutorial, a close button or the password-change form,
    // whichever comes first. The others keep waiting until their own timeout; `Promise.race`
    // handles their rejections. Which one won says nothing certain about the page (a close button
    // can win while the URL is still the login page), so the steps below look at the page itself.
    await Promise.race([
      page.waitForURL(/dashboard|site-tutorial/, { timeout: STEP_TIMEOUT }),
      closeButton.waitFor({ state: 'visible', timeout: STEP_TIMEOUT }),
      passwordChangeForm.waitFor({ state: 'visible', timeout: STEP_TIMEOUT }),
    ]);

    console.debug('Navigated');

    // Check for password change requirement
    if (await passwordChangeForm.isVisible()) {
      throw new Error('Password change required');
    }

    // Resolves at once when the page is already there
    await page.waitForURL(/dashboard|site-tutorial/, { timeout: STEP_TIMEOUT });

    // Close the tutorial if that is where we landed
    if (/site-tutorial/.test(page.url())) {
      console.debug('Found tutorial page');
      await closeButton.click({ timeout: STEP_TIMEOUT });
      // Wait for tutorial to be dismissed
      await closeButton.waitFor({ state: 'detached', timeout: STEP_TIMEOUT });
      // Wait for dashboard to load
      await page.waitForURL(/dashboard/, { timeout: STEP_TIMEOUT });
    }

    // The dashboard's own scripts may still be loading, and the password-change form can be shown
    // by them. Best effort: a page with background traffic never goes fully idle.
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {
      console.debug('Cal dashboard did not go network-idle within 15s, carrying on');
    });
    if (await passwordChangeForm.isVisible()) {
      throw new Error('Password change required');
    }
  } catch (e) {
    if (e instanceof Error && e.message === 'Password change required') {
      throw e;
    }

    // Check if we successfully reached the dashboard
    const currentUrl = page.url();
    if (!currentUrl.includes('dashboard')) {
      throw new Error('Login failed', { cause: e });
    }
  }
}

async function fetchTransactions(
  page: Page,
  options: CalOptions = {},
  authToken: string,
  xSiteId: string,
) {
  const startDate = options.startDate || subYears(new Date(), 1);
  const cards = await getCards(page);
  console.debug(`Found ${cards.length} cards`);
  console.debug(cards.map(c => c.last4Digits).join(', '));

  const transactions: CalTransaction[] = [];

  for (const card of cards) {
    console.debug(`Fetching completed transactions for card ${card.last4Digits}`);
    const completedTxns = await fetchCompletedTransactions(
      page,
      card.cardUniqueId,
      authToken,
      xSiteId,
      startDate,
    ).catch((cause: unknown) => {
      // Not skipped: the caller could not tell a card that failed from one with no transactions
      throw new Error(
        `Failed to fetch the transactions of card ${card.last4Digits}: ${cause instanceof Error ? cause.message : String(cause)}`,
        { cause },
      );
    });
    console.debug(`Found ${completedTxns.length} completed transactions`);
    transactions.push(...completedTxns);
  }

  console.debug(`Found ${transactions.length} transactions in total`);
  console.debug(transactions);

  return transactions;
}

async function fetchCompletedTransactions(
  page: Page,
  cardId: string,
  authToken: string,
  xSiteId: string,
  startDate: Date,
) {
  console.debug('fetchCompletedTransactions', { cardId, startDate });

  const endDate = new Date();

  const transactions: CalTransaction[] = [];
  const currentDate = new Date(endDate);

  while (currentDate >= startDate) {
    const monthTransactions = await fetchMonthCompletedTransactions(
      page,
      cardId,
      authToken,
      xSiteId,
      currentDate,
    );

    console.debug('Found transactions for month', {
      month: currentDate.getMonth(),
      year: currentDate.getFullYear(),
      transactions: monthTransactions.length,
    });

    transactions.push(...monthTransactions);
    currentDate.setMonth(currentDate.getMonth() - 1);
  }

  return transactions;
}

/** The `statusCode` of a request Cal answered. */
const CAL_STATUS_OK = 1;

const calStatusSchema = z.object({
  statusCode: z.number(),
  statusDescription: z.string().nullish(),
});

async function fetchMonthCompletedTransactions(
  page: Page,
  cardId: string,
  authToken: string,
  xSiteId: string,
  date: Date,
): Promise<CalTransaction[]> {
  const response = await fetchPostWithinPage(
    page,
    TRANSACTIONS_REQUEST_ENDPOINT,
    {
      cardUniqueId: cardId,
      month: (date.getMonth() + 1).toString(),
      year: date.getFullYear().toString(),
    },
    {
      Authorization: authToken,
      'X-Site-Id': xSiteId,
      'Content-Type': 'application/json',
    },
  );

  // Before the schema: a refusal without a result would read as a response that changed shape
  const refusal = calStatusSchema.safeParse(response);
  if (refusal.success && refusal.data.statusCode !== CAL_STATUS_OK) {
    const { statusCode, statusDescription } = refusal.data;
    throw new Error(
      `Cal refused the request (status ${statusCode}): ${statusDescription || 'no reason given'}`,
    );
  }

  const parsedResponse = calTransactionsSchema.safeParse(response);
  if (!parsedResponse.success) {
    console.error('failed to parse response', parsedResponse.error);
    throw new Error('Failed to parse response', parsedResponse.error);
  }

  const { bankAccounts } = parsedResponse.data.result;
  const regularDebitDays = bankAccounts.flatMap(accounts => accounts.debitDates);
  const immediateDebitDays = bankAccounts.flatMap(accounts => accounts.immidiateDebits.debitDays);
  return [...regularDebitDays, ...immediateDebitDays].flatMap(debitDate => debitDate.transactions);
}

async function getCards(page: Page) {
  const initData = await waitUntil(
    () =>
      getFromSessionStorage<{
        result: {
          cards: {
            cardUniqueId: string;
            last4Digits: string;
            [key: string]: unknown;
          }[];
        };
      }>(page, 'init'),
    'get init data in session storage',
    10_000,
    1000,
  );
  if (!initData) {
    throw new Error("could not find 'init' data in session storage");
  }
  return initData?.result.cards.map(({ cardUniqueId, last4Digits }) => ({
    cardUniqueId,
    last4Digits,
  }));
}

async function getFromSessionStorage<T>(page: Page, key: string): Promise<T | null> {
  const strData = await page.evaluate((k: string) => {
    return sessionStorage.getItem(k);
  }, key);

  if (!strData) return null;

  return JSON.parse(strData) as T;
}

async function getAuthorizationHeader(page: Page) {
  // The dashboard's scripts write the token a moment after the URL changes, so poll for the token
  // itself (the module can exist before it is in it) instead of reading once.
  try {
    const token = await waitUntil(
      async () => {
        const module = await getFromSessionStorage<{ auth?: { calConnectToken?: string } }>(
          page,
          'auth-module',
        );
        return module?.auth?.calConnectToken || null;
      },
      'get auth-module token in session storage',
      10_000,
      500,
    );
    return `CALAuthScheme ${token}`;
  } catch (cause) {
    throw new Error("could not find 'auth-module' in session storage", { cause });
  }
}

async function getXSiteId() {
  /*
    I don't know if the constant below will change in the feature.
    If so, use the next code:

    return this.page.evaluate(() => new Ut().xSiteId);

    To get the classname search for 'xSiteId' in the page source
    class Ut {
      constructor(_e, on, yn) {
          this.store = _e,
          this.config = on,
          this.eventBusService = yn,
          this.xSiteId = "09031987-273E-2311-906C-8AF85B17C8D9",
  */
  return Promise.resolve('09031987-273E-2311-906C-8AF85B17C8D9');
}

export class CalCredentials {
  username: string = '';
  password: string = '';
  last4Digits: string = '';
}

export class CalOptions {
  startDate?: Date;
}
