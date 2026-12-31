import { addMonths, format, min, subYears } from 'date-fns';
import type { Page } from 'playwright';
import { getAccountSchema } from '../scrapers/types/discount/get-account.js';
import { zodLastTransactionsSchema } from '../scrapers/types/discount/get-last-transactions.js';
import { fetchGetWithinPage } from '../utils/fetch.js';
import { sleep } from '../utils/sleep.js';

const BASE_URL = 'https://start.telebank.co.il';
const LOGIN_URL = `${BASE_URL}/login/#/LOGIN_PAGE_SME`; // `/LOGIN_PAGE` instead if logging in to a personal account

export async function discount(
  page: Page,
  credentials: DiscountCredentials,
  options: DiscountOptions = {},
) {
  console.debug('Starting discount');
  await login(credentials, page);

  return {
    getMonthTransactions: async (month: Date) => {
      console.log('getMonthTransactions');
      const txData = await fetchTransactions(page, month);
      console.log(`Got ${txData.transactions.length} transactions for ${format(month, 'yyyy-MM')}`);
      console.log(txData);
      return txData;
    },
    getTransactions: async () => {
      const startDate = options.startDate || subYears(new Date(), 2);
      const endDate = new Date();

      const txs = [];
      let currentDate = startDate;

      while (currentDate <= endDate) {
        const txData = await fetchTransactions(page, currentDate);
        console.log(txData);
        txs.push(txData);
        currentDate = addMonths(currentDate, 1);
      }

      return txs;
    },
  };
}

/**
 * How long a login may take to reach the dashboard, the error banner or the change-password
 * form.
 */
const LOGIN_TIMEOUT_MS = 30_000;

const ERROR_BANNER = '#general-error';
const CHANGE_PASSWORD_FORM = 'form[name="changePasswordForm"]';

/** The first match, as Puppeteer's `$`/`click` took it. */
const first = (page: Page, selector: string) => page.locator(selector).first();

const isDashboardUrl = (url: URL) => url.href.includes('MY_ACCOUNT_HOMEPAGE');

/**
 * Resolves with what the login led to. The three waiters are started before the login button is
 * clicked (as `Promise.all` in `login` does), so a fast response cannot be missed.
 */
function waitForLoginOutcome(page: Page) {
  return Promise.race([
    // 'commit' so that a slow `load` does not fail a login that has reached the dashboard URL; the
    // best-effort settling is done by `login`.
    page
      .waitForURL(isDashboardUrl, { timeout: LOGIN_TIMEOUT_MS, waitUntil: 'commit' })
      .then(() => 'dashboard' as const),
    first(page, ERROR_BANNER)
      .waitFor({ state: 'visible', timeout: LOGIN_TIMEOUT_MS })
      .then(() => 'error' as const),
    first(page, CHANGE_PASSWORD_FORM)
      .waitFor({ state: 'visible', timeout: LOGIN_TIMEOUT_MS })
      .then(() => 'password-change' as const),
  ]);
}

async function login(credentials: DiscountCredentials, page: Page) {
  console.debug('Logging in to Discount');
  await page.goto(LOGIN_URL);

  await first(page, '#tzId').waitFor({ state: 'visible', timeout: 10_000 });

  console.debug('Filling in login form');

  // `fill` sets the value and fires `input`/`change`, not per-key events (`pressSequentially`
  // does).
  await first(page, '#tzId').fill(credentials.ID);
  await first(page, '#tzPassword').fill(credentials.password);
  if (credentials.code) {
    await first(page, '#aidnum').fill(credentials.code);
  }

  // TODO: see if we can remove this
  await sleep(3000);

  console.debug('Clicking login button');

  // `click` waits for the button to be attached, visible and enabled.
  const [outcome] = await Promise.all([
    waitForLoginOutcome(page).catch((cause: unknown) => {
      throw new Error('Login failed', { cause });
    }),
    first(page, '.sendBtn').click({ timeout: 10_000 }),
  ]);

  if (outcome === 'password-change') {
    throw new Error('Password change required');
  }
  if (outcome === 'error') {
    // Best effort: the banner's text tells a wrong password from a blocked account in the logs.
    const bannerText = await first(page, ERROR_BANNER)
      .innerText({ timeout: 1000 })
      .catch(() => undefined);
    const detail = bannerText?.trim();
    throw new Error('Login failed', {
      cause: new Error(`The login page showed ${ERROR_BANNER}${detail ? `: ${detail}` : ''}`),
    });
  }

  // The dashboard's own requests (session setup) should be done before the first data call. Both
  // waits are best effort: a dashboard that is slow to load or has background traffic never goes
  // fully idle, and that must not fail the scrape (the Puppeteer version accepted the URL as soon
  // as it was right, and tolerated a `networkidle0` timeout).
  await page.waitForLoadState('load', { timeout: 15_000 }).catch(() => {
    console.debug('Discount dashboard did not finish loading within 15s, carrying on');
  });
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {
    console.debug('Discount dashboard did not go network-idle within 15s, carrying on');
  });

  // The URL usually wins the race, so an expiry notice shown over the dashboard is only found here.
  if (await first(page, CHANGE_PASSWORD_FORM).isVisible()) {
    throw new Error('Password change required');
  }
}

async function fetchTransactions(page: Page, month: Date) {
  const apiSiteUrl = `${BASE_URL}/Titan/gatewayAPI`;

  const accountDataUrl = `${apiSiteUrl}/userAccounts/bsUserAccountsData?FetchAccountsNickName=true&FirstTimeEntry=false`;
  const accountInfo = await fetchGetWithinPage(page, accountDataUrl);

  const parsedAccountInfo = getAccountSchema.safeParse(accountInfo);
  if (!parsedAccountInfo.success) {
    console.error('failed to parse response', parsedAccountInfo.error, accountInfo);
    throw new Error('Failed to parse response', parsedAccountInfo.error);
  }

  const accountNumber = parsedAccountInfo.data.UserAccountsData.DefaultAccountNumber;

  const startDate = month;
  const startDateStr = format(startDate, 'yyyyMMdd');

  const endDate = addMonths(month, 1);
  const endMoment = min([endDate, new Date()]);
  const endDateStr = format(endMoment, 'yyyyMMdd');

  const txnsUrl = `${apiSiteUrl}/lastTransactions/${accountNumber}/Date?IsCategoryDescCode=True&IsTransactionDetails=True&IsEventNames=True&IsFutureTransactionFlag=True&FromDate=${startDateStr}&ToDate=${endDateStr}`;
  const txnsResult = await fetchGetWithinPage(page, txnsUrl);

  const { success, data, error } = zodLastTransactionsSchema.safeParse(txnsResult);
  if (!success) {
    console.error('failed to parse response', error, txnsResult);
    throw new Error('Failed to parse response', error);
  }

  const accountData = {
    success: true,
    accountNumber,
    balance: data.CurrentAccountLastTransactions.CurrentAccountInfo.AccountBalance,
    transactions: data.CurrentAccountLastTransactions.OperationEntry,
  };

  return accountData;
}

export class DiscountCredentials {
  ID: string = '';
  password: string = '';
  code?: string;
}

export class DiscountOptions {
  startDate?: Date;
}
