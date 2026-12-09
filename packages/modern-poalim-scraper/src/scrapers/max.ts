import { addMonths, format, isAfter, max as maxDate, startOfMonth, subYears } from 'date-fns';
import type { Page } from 'playwright';
import { fetchGetWithinPage } from '../utils/fetch.js';
import { maxCategoriesSchema } from './types/max/get-categories.js';
import {
  maxTransactionsSchema,
  type MaxTransaction,
} from './types/max/get-transactions-for-month.js';

enum TransactionTypes {
  Normal = 'normal',
  Installments = 'installments',
}

function getInstallmentsInfo(comments: string) {
  if (!comments) {
    return undefined;
  }
  const matches = comments.match(/\d+/g);
  if (!matches || matches.length < 2) {
    return undefined;
  }

  return {
    number: parseInt(matches[0], 10),
    total: parseInt(matches[1]!, 10),
  };
}
enum MaxPlanName {
  Normal = 'רגילה',
  ImmediateCharge = 'חיוב עסקות מיידי',
  InternetShopping = 'אינטרנט/חו"ל',
  Installments = 'תשלומים',
  MonthlyCharge = 'חיוב חודשי',
  OneMonthPostponed = 'דחוי חודש',
  MonthlyPostponed = 'דחוי לחיוב החודשי',
  MonthlyPayment = 'תשלום חודשי',
  FuturePurchaseFinancing = 'מימון לרכישה עתידית',
  MonthlyPostponedInstallments = 'דחוי חודש תשלומים',
  ThirtyDaysPlus = 'עסקת 30 פלוס',
  TwoMonthsPostponed = 'דחוי חודשיים',
  TwoMonthsPostponed2 = "דחוי 2 ח' תשלומים",
  MonthlyChargePlusInterest = 'חודשי + ריבית',
  Credit = 'קרדיט',
  CreditOutsideTheLimit = 'קרדיט-מחוץ למסגרת',
  AccumulatingBasket = 'סל מצטבר',
  PostponedTransactionInstallments = 'פריסת העסקה הדחויה',
  ReplacementCard = 'כרטיס חליפי',
  EarlyRepayment = 'פרעון מוקדם',
  MonthlyCardFee = 'דמי כרטיס',
  CurrencyPocket = 'חיוב ארנק מטח',
}

function getTransactionType(planName: string, planTypeId: number) {
  const cleanedUpTxnTypeStr = planName.replace('\t', ' ').trim() as MaxPlanName;
  switch (cleanedUpTxnTypeStr) {
    case MaxPlanName.ImmediateCharge:
    case MaxPlanName.Normal:
    case MaxPlanName.MonthlyCharge:
    case MaxPlanName.OneMonthPostponed:
    case MaxPlanName.MonthlyPostponed:
    case MaxPlanName.FuturePurchaseFinancing:
    case MaxPlanName.MonthlyPayment:
    case MaxPlanName.MonthlyPostponedInstallments:
    case MaxPlanName.ThirtyDaysPlus:
    case MaxPlanName.TwoMonthsPostponed:
    case MaxPlanName.TwoMonthsPostponed2:
    case MaxPlanName.AccumulatingBasket:
    case MaxPlanName.InternetShopping:
    case MaxPlanName.MonthlyChargePlusInterest:
    case MaxPlanName.PostponedTransactionInstallments:
    case MaxPlanName.ReplacementCard:
    case MaxPlanName.EarlyRepayment:
    case MaxPlanName.MonthlyCardFee:
    case MaxPlanName.CurrencyPocket:
      return TransactionTypes.Normal;
    case MaxPlanName.Installments:
    case MaxPlanName.Credit:
    case MaxPlanName.CreditOutsideTheLimit:
      return TransactionTypes.Installments;
    default: {
      /* empty */
    }
  }
  switch (planTypeId) {
    case 2:
    case 3:
      return TransactionTypes.Installments;
    case 5:
      return TransactionTypes.Normal;
    default:
      throw new Error(`Unknown transaction type ${cleanedUpTxnTypeStr as string}`);
  }
}

function fixInstallments(txns: MaxTransaction[]): MaxTransaction[] {
  return txns.map((txn: MaxTransaction) => {
    const clonedTxn = { ...txn };

    const type = getTransactionType(clonedTxn.planName, clonedTxn.planTypeId);
    const installments = getInstallmentsInfo(clonedTxn.comments);

    if (type === TransactionTypes.Installments && installments && installments.number > 1) {
      const date = new Date(clonedTxn.purchaseDate);
      const actualDate = addMonths(date, installments.number - 1);
      clonedTxn.purchaseDate = actualDate.toISOString();
    }
    return clonedTxn;
  });
}

function sortTransactionsByDate(txns: MaxTransaction[]) {
  return txns.sort((a, b) => a.purchaseDate.localeCompare(b.purchaseDate));
}

interface TransactionsAccount {
  accountNumber: string;
  balance?: number;
  txns: MaxTransaction[];
}

export type MaxScrapingResult = TransactionsAccount[];

export interface MaxOptions {
  /**
   * the date to fetch transactions from (can't be before the minimum allowed time difference for the scraper)
   */
  startDate?: Date;

  /**
   * scrape transactions to be processed X months in the future
   */
  futureMonthsToScrape?: number;

  /**
   * Whether the browser has no window. `init()` sets it from its own `headless`. With a window, a
   * bot-protection CAPTCHA on the way to the login form is left for a person to solve (see
   * `BOT_CHALLENGE_TIMEOUT_MS`); without one, it fails the login at once.
   */
  headless?: boolean;
}

const BASE_API_ACTIONS_URL = 'https://onlinelcapi.max.co.il';
const BASE_WELCOME_URL = 'https://www.max.co.il';

const LOGIN_URL = `${BASE_WELCOME_URL}/homepage/welcome`;
const PASSWORD_EXPIRED_URL = `${BASE_WELCOME_URL}/renew-password`;
const SUCCESS_URL = `${BASE_WELCOME_URL}/homepage/personal`;

const PERSONAL_AREA_SELECTOR = '.personal-area > a.go-to-personal-area';
const INVALID_DETAILS_SELECTOR = '#popupWrongDetails';
const LOGIN_ERROR_SELECTOR = '#popupCardHoldersLoginError';
const SUBMIT_BUTTON_SELECTOR =
  '#login-password > app-user-login-form > form > div.button-wrapper > button';

const OK_STATUS = 200;

/** How long each step of the login (a selector, a click, a fill) may take: Puppeteer's default. */
const STEP_TIMEOUT_MS = 30_000;

/** How long the login may take to reach a final URL or to show one of the two error popups. */
const LOGIN_TIMEOUT_MS = 20_000;

/** How long a person has to solve the bot-protection CAPTCHA, in a browser with a window. */
const BOT_CHALLENGE_TIMEOUT_MS = 5 * 60_000;

/**
 * Max's bot protection (Radware Bot Manager) sends a browser it suspects to a CAPTCHA page
 * ("Radware Captcha Page", an hCaptcha) on the site's own origin, under a random path, with its
 * state in `ss*` query parameters; `ssk` names Radware's support address. Since December 2026 a
 * fresh headless browser gets it on the welcome page every time.
 */
function isBotChallengeUrl(href: string): boolean {
  try {
    const params = new URL(href).searchParams;
    return (
      (params.get('ssk') ?? '').includes('botmanager') || (params.has('ssa') && params.has('ssi'))
    );
  } catch {
    return false;
  }
}

/**
 * The site's error page. The bot protection sends a browser here (`reason=http_error`) on its way
 * to the CAPTCHA, so landing here is treated as the start of a challenge.
 */
function isErrorPageUrl(href: string): boolean {
  try {
    return new URL(href).pathname.replace(/\/+$/, '') === '/errornew';
  } catch {
    return false;
  }
}

/** How long a CAPTCHA page that is already on its way may take to arrive. */
const BOT_CHALLENGE_ARRIVAL_MS = 10_000;

/**
 * Whether the bot protection has taken over the page. A step that timed out may have done so while
 * the CAPTCHA was still loading (from the error page, say), so a page on its way there is given
 * `BOT_CHALLENGE_ARRIVAL_MS` to arrive; the site's error page counts even if it does not.
 */
async function isBlockedByBotProtection(page: Page): Promise<boolean> {
  if (isBotChallengeUrl(page.url())) return true;
  if (!isErrorPageUrl(page.url())) return false;
  await page
    .waitForURL(url => isBotChallengeUrl(url.href), { timeout: BOT_CHALLENGE_ARRIVAL_MS })
    .catch(() => {});
  return true;
}

export class MaxBotChallengeError extends Error {
  override name = 'MaxBotChallengeError';
}

const categories = new Map<number, string>();

function getAllMonthDates(options: MaxOptions) {
  const defaultStartDate = subYears(new Date(), 3);
  const startDate = options.startDate
    ? maxDate([defaultStartDate, options.startDate])
    : defaultStartDate;

  let monthDate = startOfMonth(startDate);

  const allMonths: Date[] = [];
  let lastMonth = startOfMonth(new Date());
  const { futureMonthsToScrape = 2 } = options;
  if (futureMonthsToScrape && futureMonthsToScrape > 0) {
    lastMonth = addMonths(lastMonth, futureMonthsToScrape);
  }
  while (isAfter(lastMonth, monthDate)) {
    allMonths.push(monthDate);
    monthDate = addMonths(monthDate, 1);
  }

  return allMonths;
}

function getTransactionsUrl(date: Date) {
  const stringDate = `${format(date, 'yyyy-MM')}-01`;

  /**
   * url explanation:
   * userIndex: -1 for all account owners
   * cardIndex: -1 for all cards under the account
   * all other query params are static, beside the date which changes for request per month
   */
  return `${BASE_API_ACTIONS_URL}/api/registered/transactionDetails/getTransactionsAndGraphs?filterData={"userIndex":-1,"cardIndex":-1,"monthView":true,"date":"${stringDate}","dates":{"startDate":"0","endDate":"0"},"bankAccount":{"bankAccountIndex":-1,"cards":null}}&firstCallCardIndex=-1`;
}

async function loadCategories(page: Page) {
  console.debug('Loading categories');
  const res = await fetchGetWithinPage(page, `${BASE_API_ACTIONS_URL}/api/contents/getCategories`);
  const parsedResponse = maxCategoriesSchema.safeParse(res);
  if (!parsedResponse.success) {
    throw new Error('Failed to parse response', parsedResponse.error);
  }
  const { result } = parsedResponse.data;
  if (result) {
    console.debug(`${result.length} categories loaded`);
    result?.map(({ id, name }) => categories.set(id, name));
  }
}

async function fetchTransactionsForMonth(page: Page, monthDate: Date) {
  const url = getTransactionsUrl(monthDate);

  const res = await fetchGetWithinPage(page, url);
  const parsedResponse = maxTransactionsSchema.safeParse(res);
  if (!parsedResponse.success) {
    console.error('failed to parse response', parsedResponse.error);
    throw new Error('Failed to parse response', parsedResponse.error);
  }

  const { result } = parsedResponse.data;
  const transactionsByAccount: Record<string, MaxTransaction[]> = {};

  if (!result) return transactionsByAccount;

  result.transactions
    // Filter out non-transactions without a plan type, e.g. summary rows
    .filter(transaction => !!transaction.planName)
    .map(transaction => {
      transactionsByAccount[transaction.shortCardNumber] ||= [];

      transactionsByAccount[transaction.shortCardNumber]?.push(transaction);
    });

  return transactionsByAccount;
}

function addResult(
  allResults: Record<string, MaxTransaction[]>,
  result: Record<string, MaxTransaction[]>,
) {
  const clonedResults: Record<string, MaxTransaction[]> = { ...allResults };
  Object.keys(result).map(accountNumber => {
    clonedResults[accountNumber] ||= [];
    clonedResults[accountNumber].push(...(result[accountNumber] ?? []));
  });
  return clonedResults;
}

function prepareTransactions(txns: MaxTransaction[]) {
  let clonedTxns = Array.from(txns);
  clonedTxns = fixInstallments(clonedTxns);
  clonedTxns = sortTransactionsByDate(clonedTxns);
  return clonedTxns;
}

async function fetchTransactions(page: Page, options: MaxOptions) {
  const allMonths = getAllMonthDates(options);

  await loadCategories(page);

  let allResults: Record<string, MaxTransaction[]> = {};
  await Promise.all(
    allMonths.map(
      async month =>
        await fetchTransactionsForMonth(page, month).then(result => {
          allResults = addResult(allResults, result);
        }),
    ),
  );

  Object.entries(allResults).map(([accountNumber, originalTxns]) => {
    let txns = originalTxns;
    txns = prepareTransactions(txns);
    allResults[accountNumber] = txns;
  });

  const accounts = Object.entries(allResults).map(([accountNumber, txns]) => {
    return {
      accountNumber,
      txns,
    };
  });

  return accounts;
}

export type MaxCredentials = {
  username: string;
  password: string;
};

/** The first match, as Puppeteer's `$`/`$eval` took it. */
const first = (page: Page, selector: string) => page.locator(selector).first();

const pageKey = (href: string) => {
  const { origin, pathname } = new URL(href);
  return `${origin}${pathname}`.toLowerCase().replace(/\/+$/, '');
};

/**
 * Whether `href` is the page `target`: same origin and path, ignoring case, a trailing `/`, the
 * query and the hash.
 */
const urlIs = (href: string, target: string) => pageKey(href) === pageKey(target);

const isPasswordExpiredUrl = (href: string) => urlIs(href, PASSWORD_EXPIRED_URL);

/** The two pages a finished login ends on: the dashboard, or the "renew your password" page. */
const isFinalLoginUrl = (url: URL) =>
  urlIs(url.href, SUCCESS_URL) || isPasswordExpiredUrl(url.href);

/**
 * Resolves once the submitted login has led somewhere: a final URL or one of the two error popups.
 * The three waiters are started before the submit button is clicked (see `login`), so a fast
 * response cannot be missed. Which of them won is deliberately not returned: `login` reads the
 * page's state again, so nothing depends on the race. The losers keep waiting until their own
 * timeout, and `Promise.race` handles their rejections, so none surfaces as an unhandled rejection.
 */
async function waitForLoginToSettle(page: Page): Promise<void> {
  await Promise.race([
    // 'commit' so that a slow `load` does not fail a login that has already reached its final URL;
    // `login` settles the page best-effort afterwards.
    page.waitForURL(isFinalLoginUrl, { timeout: LOGIN_TIMEOUT_MS, waitUntil: 'commit' }),
    first(page, INVALID_DETAILS_SELECTOR).waitFor({ state: 'visible', timeout: LOGIN_TIMEOUT_MS }),
    first(page, LOGIN_ERROR_SELECTOR).waitFor({ state: 'visible', timeout: LOGIN_TIMEOUT_MS }),
  ]);
}

/**
 * Throws the login's error unless the page is on the dashboard. It reads the state now (the URL,
 * and whether the wrong-details popup is visible), not what the race saw.
 */
async function assertLoggedIn(page: Page): Promise<void> {
  const current = page.url();
  if (urlIs(current, SUCCESS_URL)) {
    return;
  }
  if (isPasswordExpiredUrl(current)) {
    throw new Error('Change password');
  }
  if (await first(page, INVALID_DETAILS_SELECTOR).isVisible()) {
    throw new Error('Login failed with INVALID_PASSWORD error');
  }
  // The login-error popup, or a page the login should not have ended on.
  throw new Error('Login failed with UNKNOWN_ERROR error');
}

/**
 * Clicks a link of the login menu with `element.click()`, as the Puppeteer scraper did, rather than
 * with the mouse: the homepage's `.buttons-area` can lie over the menu's links and take a mouse
 * click aimed at them (seen in December 2026 on `#private`). It waits for the element to be visible
 * first, as the Puppeteer scraper's `waitForSelector` did.
 */
async function domClick(page: Page, selector: string): Promise<void> {
  const element = first(page, selector);
  await element.waitFor({ state: 'visible', timeout: STEP_TIMEOUT_MS });
  await element.evaluate(el => (el as HTMLElement).click(), undefined, {
    timeout: STEP_TIMEOUT_MS,
  });
}

/** Opens the personal-area login form. */
async function openLoginForm(page: Page) {
  await domClick(page, PERSONAL_AREA_SELECTOR);
  await domClick(page, '#private');
  await domClick(page, '#login-password-link');
  await first(page, '#login-password.tab-pane.active app-user-login-form').waitFor({
    state: 'visible',
    timeout: STEP_TIMEOUT_MS,
  });
}

/**
 * Waits for the welcome page's personal-area link. When the bot protection's CAPTCHA shows
 * instead, a browser with a window waits for a person to solve it and then opens the welcome page
 * again; a headless one fails with `MaxBotChallengeError`. Solving the CAPTCHA by any other means
 * is out of scope on purpose.
 */
async function waitForWelcomePage(
  page: Page,
  headless: boolean,
  solvedOnce = false,
): Promise<void> {
  try {
    await first(page, PERSONAL_AREA_SELECTOR).waitFor({
      state: 'visible',
      timeout: STEP_TIMEOUT_MS,
    });
    return;
  } catch (error) {
    if (!(await isBlockedByBotProtection(page))) throw error;
  }

  if (headless) {
    throw new MaxBotChallengeError(
      'Max\'s bot protection is blocking the login page (a CAPTCHA, or the site\'s error page on the way to one). Turn on "Show browser" in the settings and solve the CAPTCHA in the browser window, or try again later.',
    );
  }
  if (solvedOnce) {
    throw new MaxBotChallengeError(
      "Max's bot protection showed its CAPTCHA again after it was solved. Try again later.",
    );
  }

  if (!isBotChallengeUrl(page.url())) {
    // Still on the error page: there is no CAPTCHA for a person to solve.
    throw new MaxBotChallengeError(
      "Max's bot protection sent the browser to the site's error page instead of the login page. Try again later.",
    );
  }
  console.info(
    `Max's bot protection is showing a CAPTCHA: solve it in the browser window within ${BOT_CHALLENGE_TIMEOUT_MS / 60_000} minutes.`,
  );
  await page
    .waitForURL(url => !isBotChallengeUrl(url.href), { timeout: BOT_CHALLENGE_TIMEOUT_MS })
    .catch((cause: unknown) => {
      throw new MaxBotChallengeError(
        `Max's CAPTCHA was not solved within ${BOT_CHALLENGE_TIMEOUT_MS / 60_000} minutes.`,
        { cause },
      );
    });
  // Solving it returns to the site root, not to the welcome page.
  await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' });
  await waitForWelcomePage(page, headless, true);
}

async function login(page: Page, credentials: MaxCredentials, headless: boolean): Promise<void> {
  if (!credentials || !page) {
    throw new Error('missing credentials or page');
  }

  console.debug('execute login process');
  console.debug('navigate to login url');
  const response = await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' });
  // `response` is null when navigating to the same url while changing only the hash.
  if (response !== null && response.status() !== OK_STATUS) {
    throw new Error(`Error while trying to navigate to url ${LOGIN_URL}`);
  }

  // The site's popup is closed whenever it shows up, even late and over a click target: Playwright
  // runs the handler before the actionability checks of the clicks below.
  await page.addLocatorHandler(first(page, '#closePopup'), popup =>
    popup.click({ timeout: STEP_TIMEOUT_MS }),
  );

  await waitForWelcomePage(page, headless);
  await openLoginForm(page);

  console.debug('fill login components input with relevant values');
  // `fill` sets the value and fires `input`/`change`, not the per-key events that `type` fired.
  await first(page, '#user-name').fill(credentials.username, { timeout: STEP_TIMEOUT_MS });
  await first(page, '#password').fill(credentials.password, { timeout: STEP_TIMEOUT_MS });

  console.debug('click on login submit button');
  const initialUrl = page.url();
  await Promise.all([
    waitForLoginToSettle(page).catch((cause: unknown) => {
      // The URL moved, but not to a final one (and not back to the site root): an unexpected page.
      const current = page.url();
      if (!urlIs(current, initialUrl) && !urlIs(current, BASE_WELCOME_URL)) {
        throw new Error('Login failed with UNKNOWN_ERROR error', { cause });
      }
      throw new Error(`waiting for redirect from ${initialUrl}`, { cause });
    }),
    first(page, SUBMIT_BUTTON_SELECTOR).click({ timeout: STEP_TIMEOUT_MS }),
  ]);

  console.debug('check login result');
  await assertLoggedIn(page);

  // Best effort: the dashboard's own requests (session setup) should be done before the first data
  // call, but a slow dashboard must not fail a login that has succeeded.
  await page.waitForLoadState('load', { timeout: 15_000 }).catch(() => {
    console.debug('Max dashboard did not finish loading within 15s, carrying on');
  });

  // The site can still send a signed-in user on to the renew-password page while the dashboard
  // loads. Nothing else is checked again: the URL may legitimately gain a path or a query.
  if (isPasswordExpiredUrl(page.url())) {
    throw new Error('Change password');
  }
}

export async function max(page: Page, credentials: MaxCredentials, options: MaxOptions = {}) {
  try {
    await login(page, credentials, options.headless ?? true);
  } catch (e) {
    // The CAPTCHA can also show part-way through the login, under whichever step then times out:
    // name it, not the step.
    if (!(e instanceof MaxBotChallengeError) && (await isBlockedByBotProtection(page))) {
      const blocked = new MaxBotChallengeError(
        "Max's bot protection showed a CAPTCHA part-way through the login. Try again later.",
        { cause: e },
      );
      console.error(blocked);
      throw blocked;
    }
    console.error(e);
    throw new Error((e as Error).message, { cause: e });
  }

  return {
    getTransactions: async () => {
      try {
        return await fetchTransactions(page, options);
      } catch (e) {
        console.error(e);
        throw new Error((e as Error).message, { cause: e });
      }
    },
  };
}
