import type { Page } from 'playwright';
import { fetchGetWithinPage, fetchPostWithinPage } from '../utils/fetch.js';
import {
  validateCardsTransactionsList,
  type CardsTransactionsListResult,
  type IsracardCardsTransactionsList,
} from '../zod-schemas/isracard-cards-transactions-list-schema.js';
import {
  IsracardDashboardMonthSchema,
  type IsracardDashboardMonth,
} from '../zod-schemas/isracard-dashboard-month-schema.js';

/**
 * Isracard and Amex run on the same platform: the same login page, the same `ProxyRequestHandler`
 * service and the same response shapes (Amex's are validated with the Isracard schemas). What
 * differs is the site and the name in error messages, so each scraper (`isracard.ts`, `amex.ts`)
 * is this logic plus its own `IsracardPlatformSite`; its `Options` and `Credentials` are aliases of
 * the shared types under the scraper's public names.
 */
export type IsracardPlatformSite = {
  /** Used in error messages, e.g. `Isracard login failed: ...`. */
  name: string;
  /** Site origin, without a trailing slash. */
  baseUrl: string;
};

export class IsracardPlatformOptions {
  validateSchema: boolean = false;
  duration?: number;
}

export type IsracardPlatformCredentials = {
  ID: string;
  password: string;
  card6Digits: string;
};

type LoginResponse = {
  status: string;
  returnCode: string;
  message: string | null;
  clbMessage: string | null;
};

const serviceUrl = (site: IsracardPlatformSite) =>
  `${site.baseUrl}/services/ProxyRequestHandler.ashx`;

const LOGIN_IDLE_TIMEOUT_MS = 5000;

async function login(
  site: IsracardPlatformSite,
  credentials: IsracardPlatformCredentials,
  page: Page,
) {
  const validateUrl = `${serviceUrl(site)}?reqName=performLogonI`;
  const validateRequest = {
    MisparZihuy: credentials.ID,
    Sisma: credentials.password,
    cardSuffix: credentials.card6Digits,
    countryCode: '212',
    idType: '1',
  };
  // A refused login says why in its body, whatever the status it comes with
  const loginResult = await fetchPostWithinPage<LoginResponse>(
    page,
    validateUrl,
    validateRequest,
    {},
    body => 'returnCode' in body || 'message' in body,
  );

  if (loginResult?.status !== '1' || loginResult?.returnCode !== '1') {
    const message =
      loginResult?.message?.trim() ||
      loginResult?.clbMessage?.trim() ||
      `status: ${loginResult?.status}, returnCode: ${loginResult?.returnCode}`;
    throw new Error(`${site.name} login failed: ${message}`);
  }

  return loginResult;
}

async function getMonthDashboard(
  site: IsracardPlatformSite,
  page: Page,
  monthDate: Date,
  options?: IsracardPlatformOptions,
) {
  // get accounts data
  const billingDate = monthDate.toISOString().substr(0, 10); // get date in format YYYY-MM-DD
  const accountsUrl = `${serviceUrl(site)}?reqName=DashboardMonth&actionCode=0&billingDate=${billingDate}&format=Json`;
  const getDashboardFunction = fetchGetWithinPage<IsracardDashboardMonth>(page, accountsUrl);

  if (options?.validateSchema) {
    const data = await getDashboardFunction;
    const validation = IsracardDashboardMonthSchema.safeParse(data);
    return {
      data: validation.data ?? null,
      isValid: validation.success,
      errors: validation.success ? null : validation.error.issues,
    };
  }

  return { data: await getDashboardFunction };
}

/** A month's transactions: checked card by card with `validateSchema`, else as the site sent them. */
type MonthTransactions =
  | CardsTransactionsListResult
  | {
      data: IsracardCardsTransactionsList | null;
      isValid: null;
      errors?: undefined;
      unreadCards?: undefined;
    };

async function getMonthTransactions(
  site: IsracardPlatformSite,
  page: Page,
  monthDate: Date,
  options?: IsracardPlatformOptions,
): Promise<MonthTransactions> {
  /* get transactions data */
  const monthStr = ('0' + (monthDate.getMonth() + 1)).slice(-2);
  const transUrl = `${serviceUrl(site)}?reqName=CardsTransactionsList&month=${monthStr}&year=${monthDate.getFullYear()}&requiredDate=N`;
  const getTransactionsFunction = fetchGetWithinPage<IsracardCardsTransactionsList>(page, transUrl);

  if (options?.validateSchema) {
    return validateCardsTransactionsList(await getTransactionsFunction);
  }

  return { data: await getTransactionsFunction, isValid: null };
}

const getMonthsList = (options: IsracardPlatformOptions): Date[] => {
  const now = new Date();
  const monthStart = () => new Date(now.getFullYear(), now.getMonth(), 1);
  let firstMonth = new Date(
    monthStart().setMonth(monthStart().getMonth() - (options.duration ?? 30)),
  );
  const finalMonth = new Date(monthStart().setMonth(monthStart().getMonth()));
  const monthsList: Date[] = [];
  while (firstMonth <= finalMonth) {
    monthsList.push(new Date(firstMonth));
    firstMonth = new Date(firstMonth.setMonth(firstMonth.getMonth() + 1));
  }
  return monthsList;
};

/**
 * Opens the site's login page, logs in through it and returns the month getters. The page comes
 * from `newScraperPage`, which already applied the user agent.
 */
export async function scrapeIsracardPlatform(
  site: IsracardPlatformSite,
  page: Page,
  credentials: IsracardPlatformCredentials,
  options: IsracardPlatformOptions,
) {
  await page.goto(`${site.baseUrl}/personalarea/Login`, { waitUntil: 'load', timeout: 60_000 });
  // The login call below needs the session the site's own scripts set up on load, so give them a
  // moment to settle. Best effort: a page with background traffic never goes fully idle, and that
  // must not fail the scrape (Puppeteer's `networkidle2` tolerated two open connections). The
  // page has already reached `load`, and its background traffic keeps it from going idle, so
  // waiting the full 15 seconds it used to wait only delayed every run.
  await page.waitForLoadState('networkidle', { timeout: LOGIN_IDLE_TIMEOUT_MS }).catch(() => {
    console.debug(
      `${site.name} login page did not go network-idle within ${LOGIN_IDLE_TIMEOUT_MS}ms, logging in anyway`,
    );
  });

  await login(site, credentials, page);

  return {
    getMonthDashboard: (RequestedMonthDate: Date) =>
      getMonthDashboard(site, page, RequestedMonthDate, options),
    getDashboards: () =>
      Promise.all(
        /* get monthly results */
        getMonthsList(options).map(monthDate => getMonthDashboard(site, page, monthDate, options)),
      ),
    getMonthTransactions: (RequestedMonthDate: Date) =>
      getMonthTransactions(site, page, RequestedMonthDate, options),
    getTransactions: () =>
      Promise.all(
        /* get monthly results */
        getMonthsList(options).map(monthDate =>
          getMonthTransactions(site, page, monthDate, options),
        ),
      ),
  };
}
