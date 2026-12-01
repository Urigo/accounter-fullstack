import { closeSync, openSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import type { Readable, Writable } from 'node:stream';
import { ReadStream, WriteStream } from 'node:tty';
import type { Page } from 'playwright';
import {
  captureMytradeSession,
  fetchGetWithinPage,
  fetchPoalimMytradeWithinPage,
  fetchPoalimXSRFGetWithinPage,
  fetchPoalimXSRFWithinPage,
  MytradeSessionTimeoutError,
  type MytradeSession,
} from '../utils/fetch.js';
import { openScraperTab } from '../utils/playwright-browser.js';
import {
  HapoalimAccountDataSchema,
  type HapoalimAccountData,
} from '../zod-schemas/hapoalim-account-data-schema.js';
import {
  HapoalimDepositsSchema,
  type HapoalimDeposits,
} from '../zod-schemas/hapoalim-deposits-schema.js';
import {
  HapoalimDepositsTaxCollectionSchema,
  type HapoalimDepositsTaxCollection,
} from '../zod-schemas/hapoalim-deposits-tax-collection-schema.js';
import {
  HapoalimDepositsTaxEventDetailSchema,
  type HapoalimDepositsTaxEventDetail,
} from '../zod-schemas/hapoalim-deposits-tax-event-detail-schema.js';
import {
  HapoalimForeignDepositsSchema,
  type HapoalimForeignDeposits,
} from '../zod-schemas/hapoalim-foreign-deposits-schema.js';
import {
  HapoalimForeignTransactionsBusinessSchema,
  type HapoalimForeignTransactionsBusiness,
} from '../zod-schemas/hapoalim-foreign-transactions-business-schema.js';
import {
  HapoalimForeignTransactionsPersonalSchema,
  type HapoalimForeignTransactionsPersonal,
} from '../zod-schemas/hapoalim-foreign-transactions-personal-schema.js';
import {
  HapoalimForeignTransferBeneficiariesSchema,
  type HapoalimForeignTransferBeneficiaries,
} from '../zod-schemas/hapoalim-foreign-transfer-beneficiaries-schema.js';
import {
  HapoalimForeignTransferOrderSchema,
  type HapoalimForeignTransferOrder,
} from '../zod-schemas/hapoalim-foreign-transfer-order-schema.js';
import {
  HapoalimForeignTransferOrdersSchema,
  type HapoalimForeignTransferOrders,
} from '../zod-schemas/hapoalim-foreign-transfer-orders-schema.js';
import {
  HapoalimILSTransactionsSchema,
  type HapoalimILSTransactions,
} from '../zod-schemas/hapoalim-ils-checking-transactions-schema.js';
import { MARKET_TABLE_FIELDS } from '../zod-schemas/hapoalim-market-table-schema.js';
import {
  validateSecuritiesInfo,
  type HapoalimSecuritiesInfo,
} from '../zod-schemas/hapoalim-securities-info-schema.js';
import {
  describeSecuritiesTransactionsError,
  HapoalimSecuritiesTransactionsSchema,
  type HapoalimSecuritiesTransactions,
} from '../zod-schemas/hapoalim-securities-transactions-schema.js';
import {
  SwiftTransactionSchema,
  type SwiftTransaction,
} from '../zod-schemas/swift-transaction-schema.js';
import {
  SwiftTransactionsSchema,
  type SwiftTransactions,
} from '../zod-schemas/swift-transactions-schema.js';
import {
  clampForeignTransactionsStart,
  FOREIGN_TRANSACTIONS_HISTORY_MONTHS,
} from './hapoalim-foreign-transactions-window.js';
import { fetchAllExecutions } from './hapoalim-securities-paging.js';
import {
  fetchSecurityPrices,
  type HapoalimSecurityPricesResult,
  type SecurityPriceTarget,
} from './hapoalim-security-prices.js';
import {
  clampTransferOrdersWindow,
  fetchAllTransferOrders,
  TRANSFER_ORDERS_HISTORY_YEARS,
} from './hapoalim-transfer-orders-paging.js';

type ForeignTransactionsSchema<T extends boolean> = T extends true
  ? HapoalimForeignTransactionsBusiness
  : T extends false
    ? HapoalimForeignTransactionsPersonal
    : never;

/** One call on a mytrade session, from the tab that holds it. */
type MytradeCall = <TResult>(url: string, method: 'GET' | 'POST') => Promise<TResult | null>;

// eslint-disable-next-line @typescript-eslint/no-namespace
declare namespace window {
  const bnhpApp: {
    restContext?: string[] | string;
  };
}

/**
 * Reads a line from the user.
 *
 * `process.stdin` is only usable when the process was started with an
 * interactive stdin. Launched from an IDE run/debug console, from a wrapper
 * that pipes stdin, or with stdin redirected, nothing you type ever reaches
 * this process and the prompt hangs forever. In that case read the
 * controlling terminal (`/dev/tty`) directly instead.
 */
async function promptInput(message: string): Promise<string> {
  let input: Readable = process.stdin;
  let output: Writable = process.stdout;
  const fds: number[] = [];

  if (!process.stdin.isTTY) {
    try {
      const inFd = openSync('/dev/tty', 'r');
      const outFd = openSync('/dev/tty', 'w');
      fds.push(inFd, outFd);
      input = new ReadStream(inFd);
      output = new WriteStream(outFd);
      console.warn('stdin is not a TTY — reading the prompt from /dev/tty instead.');
    } catch {
      console.warn(
        'stdin is not a TTY and /dev/tty is unavailable. ' +
          'Run this script directly in a terminal, or pass an `otpCallback`.',
      );
    }
  }

  const rl = createInterface({ input, output, terminal: true });
  try {
    return (await rl.question(`${message} `)).trim();
  } finally {
    rl.close();
    for (const fd of fds) {
      closeSync(fd);
    }
  }
}

/** How long the first `goto` of a login may take. */
const GOTO_TIMEOUT_MS = 60_000;

/**
 * How many tabs a mytrade call boots the SPA in before it gives up. Now and then the SPA loads but
 * makes no API call within the capture's wait, in a run whose earlier boots worked, so a boot
 * that timed out gets one more try in a fresh tab. Other failures are not retried.
 */
const MYTRADE_BOOT_ATTEMPTS = 2;

/** Where a tab is, without the query string or fragment, for an error message. */
function describeTabLocation(tab: Page): string {
  try {
    const url = new URL(tab.url());
    return `${url.origin}${url.pathname}`;
  } catch {
    return 'an unknown address';
  }
}
/** How long each step of a login (an element to appear, a click, a navigation) may take. */
const STEP_TIMEOUT_MS = 30_000;
/** How long the best-effort settling after a navigation may take. */
const SETTLE_TIMEOUT_MS = 15_000;

/** The first match, as Puppeteer's `$`/`click`/`type` took it. */
const first = (page: Page, selector: string) => page.locator(selector).first();

const waitVisible = (page: Page, selector: string) =>
  first(page, selector).waitFor({ state: 'visible', timeout: STEP_TIMEOUT_MS });

/**
 * Types like Puppeteer's `type` (no delay) rather than `fill`: `pressSequentially` fires the
 * key events (`keydown`/`keypress`/`input`/`keyup`) that the login form and the code field may
 * depend on to enable their button, which `fill` (a single `input` event) does not.
 */
const fillField = (page: Page, selector: string, value: string) =>
  first(page, selector).pressSequentially(value, { timeout: STEP_TIMEOUT_MS });

const clickElement = (page: Page, selector: string) =>
  first(page, selector).click({ timeout: STEP_TIMEOUT_MS });

/**
 * Best effort: lets the page finish loading before it is read. A slow load must not fail the
 * scrape (the Puppeteer version resolved as soon as its navigation had loaded). There is no
 * network-idle wait: a dashboard that keeps polling would cost its full timeout on every
 * navigation, and `readRestContext` waits for the one thing the scraper needs.
 */
async function settle(page: Page) {
  await page.waitForLoadState('load', { timeout: SETTLE_TIMEOUT_MS }).catch(() => {
    console.debug('Hapoalim page did not finish loading within 15s, carrying on');
  });
}

/**
 * The REST context path the bank's app publishes (`window.bnhpApp.restContext`), or 'nothing' when
 * it never shows up. The app sets it after the page's `load`, so it is waited for (best effort,
 * up to the settle timeout) before it is read.
 */
async function readRestContext(page: Page): Promise<string[] | string> {
  await page
    .waitForFunction(() => window.bnhpApp?.restContext, undefined, { timeout: SETTLE_TIMEOUT_MS })
    .catch(() => {
      console.debug('Hapoalim REST context did not show up within 15s, carrying on');
    });
  return page.evaluate(() => {
    if (window?.bnhpApp?.restContext) {
      return window.bnhpApp.restContext;
    }

    return 'nothing';
  });
}

/**
 * Runs `action`, which is expected to move the page to another URL (a click that submits a form,
 * as `Promise.all([waitForNavigation(), ...])` did), and waits for that. The URL wait starts
 * before the action, so a fast response cannot be missed, and 'commit' means a slow `load` does
 * not fail a navigation that has already happened; `settle` does the best-effort settling. If the
 * action fails, the URL wait is still pending (it ends at its own timeout) and its late rejection
 * is handled by `Promise.all`.
 */
async function navigateBy(page: Page, action: () => Promise<unknown>) {
  const from = new URL(page.url()).href;
  await Promise.all([
    page.waitForURL(url => url.href !== from, { timeout: STEP_TIMEOUT_MS, waitUntil: 'commit' }),
    action(),
  ]);
  await settle(page);
}

const OTP_INPUT = 'input[formcontrolname="code"]';
/**
 * The OTP dialog's submit button, matched only while the page still shows the code field (any
 * element that holds the field, the document included). The button sits in the dialog's footer,
 * not necessarily inside the field's `<form>`, so it is not scoped to the form; and a click still
 * retrying when the page moves on can never land on a `button.next` of the page that follows.
 */
const OTP_SUBMIT = `:has(${OTP_INPUT}) button.next`;
/**
 * How long the OTP form gets to submit itself before Enter is pressed (and as long again before
 * its button is clicked). Short: a late auto-submit still wins the race below, so pressing early
 * costs nothing, while every second here is a second of the run.
 */
const OTP_AUTO_SUBMIT_GRACE_MS = 1500;

/** Whether `promise` settles (either way) within `ms`. Clears its timer whatever happens. */
async function settlesWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const elapsed = new Promise<false>(resolve => {
    timer = setTimeout(() => resolve(false), ms);
  });
  try {
    return await Promise.race([
      promise.then(
        () => true,
        () => true,
      ),
      elapsed,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Types the code and waits for the page to leave the OTP screen. The form submits itself once the
 * code is complete: its button turns disabled and the page moves on to the landing page, so
 * clicking the button would wait for an enabled button that never comes (and, retrying, for one on
 * the next page). Only when the page has not moved within the grace period is the code submitted
 * by hand: Enter in the field, then, after another grace period, the button. The URL wait, started
 * before the first digit, decides the outcome either way.
 */
async function submitOtp(page: Page, otp: string) {
  const from = new URL(page.url()).href;
  const left = page.waitForURL(url => url.href !== from, {
    timeout: STEP_TIMEOUT_MS,
    waitUntil: 'commit',
  });
  // If typing fails, `left` runs on to its own timeout; this handles that late rejection. Awaiting
  // `left` below still sees it.
  left.catch(() => {});

  await fillField(page, OTP_INPUT, otp);

  if (await settlesWithin(left, OTP_AUTO_SUBMIT_GRACE_MS)) {
    console.debug('Hapoalim OTP form submitted itself');
  } else {
    // Enter in the code field first, as the Puppeteer version did (its click, by position, did
    // nothing on a disabled button). The field is gone from the page that follows, so a press
    // still retrying when the page moves on presses nothing there. A late auto-submit can win
    // while the press or the click below waits; then their rejection reaches `Promise.race`,
    // which handles it.
    console.debug(
      `Hapoalim OTP form did not submit itself within ${OTP_AUTO_SUBMIT_GRACE_MS}ms, pressing Enter`,
    );
    await Promise.race([left, first(page, OTP_INPUT).press('Enter', { timeout: STEP_TIMEOUT_MS })]);
    if (!(await settlesWithin(left, OTP_AUTO_SUBMIT_GRACE_MS))) {
      console.debug(
        `Hapoalim OTP form still there ${OTP_AUTO_SUBMIT_GRACE_MS}ms after Enter, clicking its button`,
      );
      await Promise.race([left, clickElement(page, OTP_SUBMIT).then(() => left)]);
    }
  }
  await left;
  await settle(page);
}

async function businessLogin(
  credentials: HapoalimCredentials,
  page: Page,
  otpCallback?: () => Promise<string>,
) {
  const BASE_URL = 'https://biz2.bankhapoalim.co.il/ng-portals/auth/he/biz-login/authenticate';
  await page.goto(BASE_URL, { timeout: GOTO_TIMEOUT_MS });

  await waitVisible(page, '.submit-btn');

  await fillField(page, '#user-code', credentials.userCode);
  await fillField(page, '#password', credentials.password);

  await clickElement(page, '.submit-btn');

  // wait for the OTP screen before asking for the code, so the input is there
  // by the time we type it in
  await waitVisible(page, OTP_INPUT);

  // No Playwright wait is pending here: the user may take minutes to answer.
  let otp: string;
  if (otpCallback) {
    otp = await otpCallback();
  } else {
    otp = await promptInput('Enter the code you got in SMS:');
  }

  await submitOtp(page, otp);
}

async function personalLogin(credentials: HapoalimCredentials, page: Page) {
  const BASE_URL = 'https://login.bankhapoalim.co.il/ng-portals/auth/he/';
  await page.goto(BASE_URL, { timeout: GOTO_TIMEOUT_MS });

  const userCode: string = credentials.userCode;
  const password: string = credentials.password;

  await waitVisible(page, '.login-btn');

  await fillField(page, '#userCode', userCode);
  await fillField(page, '#password', password);

  await navigateBy(page, () => clickElement(page, '.login-btn'));
  return 0;
}

async function replacePassword(
  previousCredentials: HapoalimCredentials,
  page: Page,
  otpCallback?: () => Promise<string>,
) {
  await waitVisible(page, '#buttonAction');

  // No Playwright wait is pending here: the user may take minutes to answer.
  let newPassword: string;
  if (otpCallback) {
    newPassword = await otpCallback();
  } else {
    newPassword = await promptInput('Enter your new wanted password:');
  }

  await fillField(page, '[name="oldpassword"]', previousCredentials.password);
  await fillField(page, '[name="newpassword"]', newPassword);
  await fillField(page, '[name="newpassword2"]', newPassword);

  // The page that follows is the one with the link to the home page, whichever URL it has, so the
  // link is the outcome (started before Enter is pressed). `fill` left the focus on the last field.
  await Promise.all([
    waitVisible(page, '#linkToHomePage'),
    first(page, '[name="newpassword2"]').press('Enter', { timeout: STEP_TIMEOUT_MS }),
  ]);

  await navigateBy(page, () => clickElement(page, '#linkToHomePage'));

  return 0;
}

export async function hapoalim(
  page: Page,
  credentials: HapoalimCredentials,
  options?: HapoalimOptions,
) {
  if (options?.isBusiness) {
    await businessLogin(credentials, page, options.otpCallback);
  } else {
    await personalLogin(credentials, page);
  }

  let result = await readRestContext(page);

  // Example replace password url:
  // https://biz2.bankhapoalim.co.il/ABOUTTOEXPIRE/START?flow=ABOUTTOEXPIRE&state=START&expiredDate=11122020
  if (result === 'nothing') {
    if (page.url().search('ABOUTTOEXPIRE') === -1) {
      return 'Unknown Error';
    }

    await replacePassword(credentials, page, options?.otpCallback);

    // The context read above was 'nothing'; the page the password change leads to publishes the
    // real one.
    result = await readRestContext(page);
    if (result === 'nothing') {
      return 'Unknown Error';
    }
  }
  const apiSiteUrl = `https://${
    options?.isBusiness ? 'biz2' : 'login'
  }.bankhapoalim.co.il/${result.slice(1)}`;

  const now = new Date();
  const startMonth = options?.duration ?? 12;
  const startDate = new Date(now.getFullYear(), now.getMonth() - startMonth, now.getDate() + 1);
  const startDateString = startDate.toISOString().substr(0, 10).replace(/-/g, '');
  const endDateString = new Date().toISOString().substr(0, 10).replace(/-/g, '');
  // TODO: https://www.npmjs.com/package/node-fetch-cookies

  const toYyyymmdd = (date: Date) =>
    `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
  /** The mytrade API takes its date range as ddMMyyyy, unlike the yyyyMMdd used elsewhere. */
  const toMytradeDateString = (date: Date) =>
    `${String(date.getDate()).padStart(2, '0')}${String(date.getMonth() + 1).padStart(2, '0')}${date.getFullYear()}`;

  /**
   * Opens a sibling tab on the "mytrade" SPA, runs `work` with a `call` that fetches from that tab
   * on its session, and closes the tab when `work` settles, whichever way.
   *
   * That API is only served to callers running on the mytrade SPA's own page, and the session key
   * it wants is minted server-side when the SPA boots — so the tab has to load the SPA and the key
   * has to be listened for before navigating (see captureMytradeSession). Booting costs a tab and
   * a page load, so a caller that makes many calls makes them all inside one `work`.
   *
   * Only the boot is retried, in a fresh tab, and only when the SPA made no API call in time. A
   * failure inside `work` is never retried.
   */
  async function withMytradeSession<T>(work: (call: MytradeCall) => Promise<T>): Promise<T> {
    const session = await openMytradeSession();
    try {
      return await work(session.call);
    } finally {
      await session.close();
    }
  }

  /** Boots the mytrade SPA in a sibling tab and returns a `call` on its session; see above. */
  async function openMytradeSession(): Promise<{
    call: MytradeCall;
    tab: Page;
    close: () => Promise<void>;
  }> {
    for (let attempt = 1; ; attempt++) {
      // A tab of the logged-in context, so it shares the session cookies. `openScraperTab` returns
      // it with its user-agent override sent, so the SPA's first request is not headless.
      const tradePage = await openScraperTab(page.context());
      let booted = false;
      try {
        let mytradeSession: MytradeSession;
        try {
          // The listener is attached before navigating. The real signal that the SPA is up is the
          // captured session, not a quiet network, so the load only has to reach DOMContentLoaded.
          // Both start together, so neither can reject unobserved if the other fails first.
          [mytradeSession] = await Promise.all([
            captureMytradeSession(tradePage),
            // Same origin as every other call; only the REST context is dropped, since the
            // SPA is served from the site root rather than under it.
            tradePage.goto(`${new URL(apiSiteUrl).origin}/mytrade/app`, {
              waitUntil: 'domcontentloaded',
              timeout: GOTO_TIMEOUT_MS,
            }),
          ]);
        } catch (error) {
          if (!(error instanceof MytradeSessionTimeoutError)) throw error;
          // Where the tab ended up tells a slow SPA from a redirect (to a login page, say).
          const location = describeTabLocation(tradePage);
          if (attempt >= MYTRADE_BOOT_ATTEMPTS) {
            throw new MytradeSessionTimeoutError(
              `${error.message} Tried ${attempt} tabs; the last one was at ${location}.`,
              { cause: error },
            );
          }
          console.warn(
            `The mytrade SPA made no API call in time (tab at ${location}); trying a fresh tab.`,
          );
          continue;
        }
        const session = mytradeSession;
        booted = true;
        return {
          tab: tradePage,
          call: <TResult>(url: string, method: 'GET' | 'POST') =>
            fetchPoalimMytradeWithinPage<TResult>(tradePage, url, session, method),
          close: () => tradePage.close(),
        };
      } finally {
        if (!booted) await tradePage.close();
      }
    }
  }

  /**
   * The mytrade session the single calls share. Booting the SPA takes a tab and a page load (and
   * up to 30 seconds per try), so it is booted once per scraper and kept, not once per call: the
   * securities info and every executions page of every account go through the same one. Calls
   * are run one at a time, as they were. A session that dies on the way (an error body saying so,
   * or a closed tab) is booted again and the call retried, once; a call that throws otherwise
   * closes the tab, so the next call starts on a fresh one. The tab closes with the browser.
   */
  let sharedMytrade: ReturnType<typeof openMytradeSession> | null = null;
  let mytradeQueue: Promise<unknown> = Promise.resolve();

  /** Runs one "mytrade" API call on the shared session. */
  function fetchFromMytrade<TResult>(url: string, method: 'GET' | 'POST'): Promise<TResult | null> {
    const run = async (): Promise<TResult | null> => {
      for (let attempt = 1; ; attempt++) {
        const booting = (sharedMytrade ??= openMytradeSession());
        let session: Awaited<typeof booting>;
        try {
          session = await booting;
        } catch (error) {
          if (sharedMytrade === booting) sharedMytrade = null;
          throw error;
        }
        const restart = () => {
          if (sharedMytrade === booting) sharedMytrade = null;
          void session.close().catch(() => undefined);
        };
        try {
          const data = await session.call<TResult>(url, method);
          if (attempt === 1 && isMytradeSessionError(data)) {
            restart();
            continue;
          }
          return data;
        } catch (error) {
          // A failed call leaves the tab in an unknown state: the next call boots a fresh one.
          const closed = session.tab.isClosed();
          restart();
          if (attempt === 1 && closed) continue;
          throw error;
        }
      }
    };
    const result = mytradeQueue.then(run, run);
    mytradeQueue = result.catch(() => undefined);
    return result;
  }

  /**
   * mytrade signals failure in the response body rather than by status code, in two
   * shapes. Returns a human-readable message, or null when the payload looks healthy.
   */
  function describeMytradeError(data: unknown): string | null {
    const record = data as Record<string, unknown>;

    if (record['messageCode'] === 0 && record['severity'] === 'E') {
      return 'Data seems unreachable. Is the account active?';
    }

    // e.g. { Exception: { "-ExceptionType": "InvalidSessionException", Message, SessionKey } }
    const exception = record['Exception'] as Record<string, string> | undefined;
    if (exception) {
      return `Poalim mytrade error${
        exception['-ExceptionType'] ? ` (${exception['-ExceptionType']})` : ''
      }: ${exception['Message'] ?? 'unknown'}`;
    }

    return null;
  }

  /**
   * Whether a mytrade error body says the SPA's session itself is no longer valid. Of the shapes
   * `describeMytradeError` knows, only `InvalidSessionException` says that; every other error is
   * about the one request.
   */
  function isMytradeSessionError(data: unknown): boolean {
    const exception = (data as Record<string, unknown> | null)?.['Exception'] as
      Record<string, unknown> | undefined;
    return exception?.['-ExceptionType'] === 'InvalidSessionException';
  }

  return {
    getAccountsData: async (): Promise<{
      data: HapoalimAccountData | null;
      isValid: boolean | null;
      errors?: unknown;
    }> => {
      const accountDataUrl = `${apiSiteUrl}/general/accounts`;
      const getAccountsFunction = fetchGetWithinPage<HapoalimAccountData>(page, accountDataUrl);
      if (options?.validateSchema) {
        const data = await getAccountsFunction;
        const validation = HapoalimAccountDataSchema.safeParse(data);
        return {
          data: validation.data ?? null,
          isValid: validation.success,
          errors: validation.success ? null : validation.error.issues,
        };
      }

      return { data: await getAccountsFunction, isValid: null };
    },
    getILSTransactions: async (account: {
      bankNumber: number;
      branchNumber: number;
      accountNumber: number;
    }): Promise<{
      data: HapoalimILSTransactions | null;
      isValid: boolean | null;
      errors?: unknown;
    }> => {
      const fullAccountNumber = `${account.bankNumber}-${account.branchNumber}-${account.accountNumber}`;
      const ILSCheckingTransactionsUrl = `${apiSiteUrl}/current-account/transactions?accountId=${fullAccountNumber}&numItemsPerPage=200&retrievalEndDate=${endDateString}&retrievalStartDate=${startDateString}&sortCode=1`;
      const getIlsTransactionsFunction = fetchPoalimXSRFWithinPage<HapoalimILSTransactions>(
        page,
        ILSCheckingTransactionsUrl,
        '/current-account/transactions',
      );
      if (options?.validateSchema || options?.getTransactionsDetails) {
        const data = await getIlsTransactionsFunction;

        if (options?.getTransactionsDetails && data != null) {
          for (const transaction of data?.transactions ?? []) {
            if (transaction.pfmDetails) {
              /* let a = */ await fetchPoalimXSRFWithinPage(
                page,
                ILSCheckingTransactionsUrl,
                transaction.pfmDetails,
              );
              // TODO: create schema and make this attribute string / object for inputing data
            }
            if (transaction.details) {
              /*let b = */ await fetchPoalimXSRFWithinPage(
                page,
                ILSCheckingTransactionsUrl,
                transaction.details,
              );
              // TODO: create schema and make this attribute string / object for inputing data
            }
          }
          if (!options?.validateSchema) {
            return { data, isValid: null };
          }
        }

        if (!data) {
          console.log(`No ILS data found for account ${fullAccountNumber}`);
          return {
            data,
            isValid: true,
          };
        }
        const validation = HapoalimILSTransactionsSchema.safeParse(data);
        return {
          data: validation.data ?? null,
          isValid: validation.success,
          errors: validation.success ? null : validation.error.issues,
        };
      }

      return { data: await getIlsTransactionsFunction, isValid: null };
    },
    getForeignTransactions: async <T extends boolean>(
      account: {
        bankNumber: number;
        branchNumber: number;
        accountNumber: number;
      },
      isBusiness: T = true as T,
    ): Promise<{
      data: HapoalimForeignTransactionsBusiness | HapoalimForeignTransactionsPersonal | null;
      isValid: boolean | null;
      errors?: unknown;
      /** Set when the window was cut to what the bank serves, saying what was not read */
      historyNote?: string;
    }> => {
      /**
       * The URL includes optional "type" query param.
       * Setting it to "business" changes the response type.
       * Since accounter uses the business-specific fields,
       * the non-business option is commented out
       *  */
      const fullAccountNumber = `${account.bankNumber}-${account.branchNumber}-${account.accountNumber}`;
      // A start the bank does not serve empties the whole statement, so it is moved up instead
      const foreignWindow = clampForeignTransactionsStart(startDate);
      const foreignStartString = foreignWindow.clampedFrom
        ? toYyyymmdd(foreignWindow.startDate)
        : startDateString;
      const historyNote = foreignWindow.clampedFrom
        ? `the bank serves foreign currency transactions for the last ${FOREIGN_TRANSACTIONS_HISTORY_MONTHS} months: transactions before ${foreignStartString} were not read`
        : undefined;
      const foreignTransactionsUrl = `${apiSiteUrl}/foreign-currency/transactions?accountId=${fullAccountNumber}${
        isBusiness ? '&type=business' : ''
      }&view=details&retrievalEndDate=${endDateString}&retrievalStartDate=${foreignStartString}&currencyCodeList=19,27,51,100,140,248&detailedAccountTypeCodeList=142&lang=he`;
      const note = historyNote ? { historyNote } : {};
      const getForeignTransactionsFunction = fetchGetWithinPage<ForeignTransactionsSchema<T>>(
        page,
        foreignTransactionsUrl,
      );
      if (options?.validateSchema) {
        const data = await getForeignTransactionsFunction;
        if (
          data &&
          (data as unknown as Record<string, unknown>)['messageCode'] === 0 &&
          (data as unknown as Record<string, unknown>)['severity'] === 'E'
        ) {
          return {
            data,
            errors: 'Data seems unreachable. Is the account active?',
            isValid: false,
            ...note,
          };
        }
        if (isBusiness) {
          const validation = HapoalimForeignTransactionsBusinessSchema.safeParse(data);
          return {
            data: validation.data ?? null,
            isValid: validation.success,
            errors: validation.success ? null : validation.error.issues,
            ...note,
          };
        }
        const validation = HapoalimForeignTransactionsPersonalSchema.safeParse(data);
        return {
          data: validation.data ?? null,
          isValid: validation.success,
          errors: validation.success ? null : validation.error.issues,
          ...note,
        };
      }

      return { data: await getForeignTransactionsFunction, isValid: null, ...note };
    },
    getForeignSwiftTransactions: async (account: {
      bankNumber: number;
      branchNumber: number;
      accountNumber: number;
    }): Promise<{
      data: SwiftTransactions | null;
      isValid: boolean | null;
      errors?: unknown;
    }> => {
      const fullAccountNumber = `${account.bankNumber}-${account.branchNumber}-${account.accountNumber}`;
      const foreignSwiftTransactionsUrl = `${apiSiteUrl}/foreign-trade/swiftTransactions?accountId=${fullAccountNumber}&endDate=${endDateString}&startDate=20190501`;
      const getForeignSwiftTransactionsFunction = fetchGetWithinPage<SwiftTransactions>(
        page,
        foreignSwiftTransactionsUrl,
      );
      if (options?.validateSchema) {
        const data = await getForeignSwiftTransactionsFunction;
        if (
          data &&
          (data as unknown as Record<string, unknown>)['messageCode'] === 0 &&
          (data as unknown as Record<string, unknown>)['severity'] === 'E'
        ) {
          return {
            data,
            errors: 'Data seems unreachable. Is the account active?',
            isValid: false,
          };
        }
        const validation = SwiftTransactionsSchema.safeParse(data);
        return {
          data: validation.data ?? null,
          isValid: validation.success,
          errors: validation.error,
        };
      }

      return { data: await getForeignSwiftTransactionsFunction, isValid: null };
    },
    getForeignSwiftTransaction: async (
      account: {
        bankNumber: number;
        branchNumber: number;
        accountNumber: number;
      },
      transferCatenatedId: string,
      dataOriginCode: number,
    ): Promise<{
      data: SwiftTransaction | null;
      isValid: boolean | null;
      errors?: unknown;
    }> => {
      const fullAccountNumber = `${account.bankNumber}-${account.branchNumber}-${account.accountNumber}`;
      const foreignSwiftTransactionUrl = `${apiSiteUrl}/foreign-trade/swiftTransactions/${transferCatenatedId}?accountId=${fullAccountNumber}&dataOriginCode=${dataOriginCode}&lang=he`;
      const getForeignSwiftTransactionFunction = fetchGetWithinPage<SwiftTransaction>(
        page,
        foreignSwiftTransactionUrl,
      );
      if (options?.validateSchema) {
        const data = await getForeignSwiftTransactionFunction;
        if (
          data &&
          (data as unknown as Record<string, unknown>)['messageCode'] === 0 &&
          (data as unknown as Record<string, unknown>)['severity'] === 'E'
        ) {
          return {
            data,
            errors: 'Data seems unreachable. Is the account active?',
            isValid: false,
          };
        }
        const validation = SwiftTransactionSchema.safeParse(data);
        return {
          data,
          isValid: validation.success,
          errors: validation.error,
        };
      }

      return { data: await getForeignSwiftTransactionFunction, isValid: null };
    },
    /**
     * Outgoing foreign-currency transfer orders sent from the account in the date window, with
     * the beneficiary's name. The statement row of a transfer carries only the reference typed
     * when it was sent; this list (and `getForeignTransferOrder` for one order in full) is where
     * the bank says who was paid.
     */
    getForeignTransferOrders: async (
      account: {
        bankNumber: number;
        branchNumber: number;
        accountNumber: number;
      },
      range?: { fromDate: Date; toDate: Date },
    ): Promise<{
      data: HapoalimForeignTransferOrders | null;
      isValid: boolean | null;
      errors?: unknown;
      truncated?: string;
    }> => {
      const fullAccountNumber = `${account.bankNumber}-${account.branchNumber}-${account.accountNumber}`;
      const window = range ? clampTransferOrdersWindow(range.fromDate, range.toDate) : null;
      const from = window ? toYyyymmdd(window.fromDate) : startDateString;
      const to = window ? toYyyymmdd(window.toDate) : endDateString;
      const historyNote = window?.clampedFrom
        ? `the bank keeps transfer orders for ${TRANSFER_ORDERS_HISTORY_YEARS} years: orders before ${from} were not read`
        : undefined;
      if (window && window.fromDate > window.toDate) {
        // the whole window is older than the bank keeps: nothing to ask for
        return { data: null, isValid: true, ...(historyNote ? { truncated: historyNote } : {}) };
      }
      const firstPageUrl = `${apiSiteUrl}/foreign-trade/v3/transfersStatus?accountId=${fullAccountNumber}&offset=0&limit=50&startDate=${from}&endDate=${to}&lang=he`;

      const fetched = await fetchAllTransferOrders(params => {
        if (!params) {
          return fetchGetWithinPage<HapoalimForeignTransferOrders>(page, firstPageUrl);
        }
        const url = new URL(firstPageUrl);
        url.searchParams.set('offset', params.offset);
        if (params.limit) {
          url.searchParams.set('limit', params.limit);
        }
        return fetchGetWithinPage<HapoalimForeignTransferOrders>(page, url.toString());
      });
      const { firstPage, orders } = fetched;
      // what was left unread: pages the bank did not serve, or years it no longer keeps
      const truncated = [fetched.truncated, historyNote].filter(Boolean).join('; ') || undefined;

      // No content (204) means no orders in the window
      const data = firstPage
        ? ({
            ...firstPage,
            metadata: { ...firstPage.metadata, links: {} },
            transfersStatus: orders,
          } as HapoalimForeignTransferOrders)
        : null;

      if (options?.validateSchema) {
        if (
          data &&
          (data as unknown as Record<string, unknown>)['messageCode'] === 0 &&
          (data as unknown as Record<string, unknown>)['severity'] === 'E'
        ) {
          return {
            data,
            errors: 'Data seems unreachable. Is the account active?',
            isValid: false,
          };
        }
        if (!data) {
          return { data: null, isValid: true, ...(truncated ? { truncated } : {}) };
        }
        const validation = HapoalimForeignTransferOrdersSchema.safeParse(data);
        return {
          data: validation.data ?? null,
          isValid: validation.success,
          errors: validation.error,
          ...(truncated ? { truncated } : {}),
        };
      }

      return { data, isValid: null, ...(truncated ? { truncated } : {}) };
    },
    /**
     * One outgoing foreign-currency transfer order in full: the beneficiary's address, bank, SWIFT
     * and account (IBAN), the payment details sent with it, the debit account and the fee terms.
     */
    getForeignTransferOrder: async (
      account: {
        bankNumber: number;
        branchNumber: number;
        accountNumber: number;
      },
      orderNumber: number,
    ): Promise<{
      data: HapoalimForeignTransferOrder | null;
      isValid: boolean | null;
      errors?: unknown;
    }> => {
      const fullAccountNumber = `${account.bankNumber}-${account.branchNumber}-${account.accountNumber}`;
      const orderUrl = `${apiSiteUrl}/foreign-trade/v3/orders/${orderNumber}?accountId=${fullAccountNumber}&lang=he`;
      const data = await fetchGetWithinPage<HapoalimForeignTransferOrder>(page, orderUrl);
      if (options?.validateSchema) {
        const validation = HapoalimForeignTransferOrderSchema.safeParse(data);
        return {
          data: validation.data ?? null,
          isValid: validation.success,
          errors: validation.error,
        };
      }
      return { data, isValid: null };
    },
    /**
     * The account's saved foreign-transfer beneficiaries (`foreign-trade/beneficiaries`). The list
     * is not paged and has no date window. No content means no beneficiaries are saved.
     */
    getForeignTransferBeneficiaries: async (account: {
      bankNumber: number;
      branchNumber: number;
      accountNumber: number;
    }): Promise<{
      data: HapoalimForeignTransferBeneficiaries | null;
      isValid: boolean | null;
      errors?: unknown;
    }> => {
      const fullAccountNumber = `${account.bankNumber}-${account.branchNumber}-${account.accountNumber}`;
      const url = `${apiSiteUrl}/foreign-trade/beneficiaries?accountId=${fullAccountNumber}&lang=he`;
      const data = await fetchGetWithinPage<HapoalimForeignTransferBeneficiaries>(page, url);
      if (options?.validateSchema) {
        if (!data) {
          return { data: null, isValid: true };
        }
        const validation = HapoalimForeignTransferBeneficiariesSchema.safeParse(data);
        return {
          data: validation.data ?? null,
          isValid: validation.success,
          errors: validation.error,
        };
      }
      return { data, isValid: null };
    },
    getDeposits: async (account: {
      bankNumber: number;
      branchNumber: number;
      accountNumber: number;
    }): Promise<{
      data: HapoalimDeposits | null;
      isValid: boolean | null;
      errors?: unknown;
    }> => {
      const fullAccountNumber = `${account.bankNumber}-${account.branchNumber}-${account.accountNumber}`;
      const depositsUrl = `${apiSiteUrl}/deposits-and-savings/deposits?accountId=${fullAccountNumber}&view=details&lang=he`;
      const getDepositsFunction = fetchGetWithinPage<HapoalimDeposits>(page, depositsUrl);
      if (options?.validateSchema) {
        const data = await getDepositsFunction;
        if (!data) {
          console.log(`No deposits data found for account ${fullAccountNumber}`);
          return {
            data,
            isValid: true,
          };
        }
        const validation = HapoalimDepositsSchema.safeParse(data);
        return {
          data: validation.data ?? null,
          isValid: validation.success,
          errors: validation.success ? null : validation.error.issues,
        };
      }

      return { data: await getDepositsFunction, isValid: null };
    },
    /**
     * Deposits tax events (interest realized per deposit event, paid out or capitalized,
     * and the tax charged / credited on it) from the deposits tax-collection screen.
     * Rows carry no account: callers stamp the requested account onto them.
     */
    getDepositsTaxCollection: async (
      account: {
        bankNumber: number;
        branchNumber: number;
        accountNumber: number;
      },
      range?: { fromDate: Date; toDate: Date },
    ): Promise<{
      data: HapoalimDepositsTaxCollection | null;
      isValid: boolean | null;
      errors?: unknown;
    }> => {
      const fullAccountNumber = `${account.bankNumber}-${account.branchNumber}-${account.accountNumber}`;
      const url = `${apiSiteUrl}/deposits-and-savings/taxCollection?view=savingsAndCurrentProducts&accountId=${fullAccountNumber}&startDate=${toYyyymmdd(range?.fromDate ?? startDate)}&endDate=${toYyyymmdd(range?.toDate ?? now)}&lang=he`;
      const data = await fetchPoalimXSRFGetWithinPage<HapoalimDepositsTaxCollection>(
        page,
        url,
        '/deposits-and-savings/tax-collection',
      );

      if (!options?.validateSchema) {
        return { data, isValid: null };
      }
      if (!data) {
        // 204: no deposit tax events in the window
        return { data, isValid: true };
      }
      const validation = HapoalimDepositsTaxCollectionSchema.safeParse(data);
      return {
        data: validation.data ?? null,
        isValid: validation.success,
        errors: validation.success ? null : validation.error.issues,
      };
    },
    /**
     * The detail of one deposits tax event (a row of `getDepositsTaxCollection`): the product it
     * belongs to, the bank's reference, the principal and currency, the interest in the deposit
     * currency, and the tax rate, exemption and amounts collected. The event is addressed the way
     * the list row is keyed: its executing date (yyyyMMdd, as the list returns it) and daily serial.
     */
    getDepositsTaxEventDetail: async (
      account: {
        bankNumber: number;
        branchNumber: number;
        accountNumber: number;
      },
      event: { executingDate: number; eventSerialNumber: number },
    ): Promise<{
      data: HapoalimDepositsTaxEventDetail | null;
      isValid: boolean | null;
      errors?: unknown;
    }> => {
      const fullAccountNumber = `${account.bankNumber}-${account.branchNumber}-${account.accountNumber}`;
      const url = `${apiSiteUrl}/deposits-and-savings/taxCollection?accountId=${fullAccountNumber}&eventSerialNumber=${event.eventSerialNumber}&executingDate=${event.executingDate}&view=savingsAndCurrentProducts&lang=he`;
      const data = await fetchPoalimXSRFGetWithinPage<HapoalimDepositsTaxEventDetail>(
        page,
        url,
        '/deposits-and-savings/tax-collection',
      );

      if (!options?.validateSchema) {
        return { data, isValid: null };
      }
      if (!data) {
        // 204: the bank has no detail for this event
        return { data, isValid: true };
      }
      const validation = HapoalimDepositsTaxEventDetailSchema.safeParse(data);
      return {
        data: validation.data ?? null,
        isValid: validation.success,
        errors: validation.success ? null : validation.error.issues,
      };
    },
    getForeignDeposits: async (account: {
      bankNumber: number;
      branchNumber: number;
      accountNumber: number;
    }): Promise<{
      data: HapoalimForeignDeposits | null;
      isValid: boolean | null;
      errors?: unknown;
    }> => {
      const fullAccountNumber = `${account.bankNumber}-${account.branchNumber}-${account.accountNumber}`;
      const depositsUrl = `${apiSiteUrl}/foreign-currency/revaluedDeposit?accountId=${fullAccountNumber}&lang=he`;
      const getDepositsFunction = fetchGetWithinPage<HapoalimForeignDeposits>(page, depositsUrl);
      if (options?.validateSchema) {
        const data = await getDepositsFunction;
        const validation = HapoalimForeignDepositsSchema.safeParse(data);
        return {
          data: validation.data ?? null,
          isValid: validation.success,
          errors: validation.success ? null : validation.error.issues,
        };
      }

      return { data: await getDepositsFunction, isValid: null };
    },
    /**
     * Static securities reference info from the "mytrade" portfolio app (`View.Meta`), and the
     * account's holdings (`View.Account.AccountPosition.Balance`). Open orders in the same
     * response are ignored.
     *
     * Validated in two tiers, like `getSecurityPrices` (see `HapoalimSecurityPricesResult`):
     * `isValid` is the strict verdict and `errors` lists every issue as a readable line, but
     * `data` is returned whenever the core schema passes, so a new field, or a changed field that
     * is not used, does not cost the response. `View.Account` is a unit of its own: when its
     * holdings cannot be read (a renamed `AccountPosition` or `Balance` key included), `data`
     * still carries `View.Meta`, with `View.Account: null`, never a partial or empty list. An
     * empty portfolio is an empty `Balance` list. `data` is null when a used field of `View.Meta`
     * is missing or of another type, and for an error body. See `HapoalimSecuritiesInfo` and
     * `validateSecuritiesInfo`.
     *
     * All of this holds only with `validateSchema: true`. Without it, `data` is the body exactly
     * as the bank sent it (`isValid: null`), typed as `HapoalimSecuritiesInfo` but unchecked:
     * `View.Account` is whatever came, and an empty account is not normalised.
     *
     * For the activity inside the portfolio see `getSecuritiesTransactions`.
     *
     * Unlike every other Poalim endpoint this one addresses the account as
     * `branch-account` (no bank number), and is only served to callers running
     * on the mytrade SPA's own page — so the request is issued from a
     * short-lived sibling tab sharing the logged-in browser context.
     */
    getSecuritiesInfo: async (account: {
      bankNumber: number;
      branchNumber: number;
      accountNumber: number;
    }): Promise<{
      data: HapoalimSecuritiesInfo | null;
      isValid: boolean | null;
      errors?: string[] | null;
    }> => {
      const tradeAccountNumber = `${account.branchNumber}-${account.accountNumber}`;
      const fields = [
        'EngName',
        'EngSymbol',
        'HebName',
        'HebSymbol',
        'Symbol',
        'ExpirationDate',
        'ItemType',
        'StockType',
        'IsEtf',
        'IsForeign',
        'CurrencyCode',
        'Exchange',
        'CreationEquityNum',
        'EquityType',
        'ContractType',
        'AllowedOrderDirection',
        'EquitySubType',
      ].join(',');
      const securitiesUrl = `${apiSiteUrl}/mytrade/api/v2/json2/account/view?account=${tradeAccountNumber}&fields=${fields}`;

      const data = await fetchFromMytrade<HapoalimSecuritiesInfo>(securitiesUrl, 'POST');

      if (!options?.validateSchema) {
        return { data, isValid: null };
      }

      if (!data) {
        console.log(`No securities info found for account ${tradeAccountNumber}`);
        return { data, isValid: true };
      }

      const error = describeMytradeError(data);
      if (error) {
        return { data: null, errors: [error], isValid: false };
      }

      return validateSecuritiesInfo(data);
    },
    /**
     * Executed activity inside the securities portfolio — buys, sells, dividend
     * and interest payments, redemptions and other corporate actions — from the
     * "mytrade" order executions history.
     *
     * Complements `getSecuritiesInfo`, which returns the static reference info
     * for the same portfolio. Same account addressing and same sibling-tab
     * mechanics; this endpoint is a GET and takes a ddMMyyyy date range, which
     * defaults to the scraper's configured `duration` window.
     *
     * The endpoint caps a response at 150 executions and returns the most recent
     * ones, with no flag saying it truncated — so a full page is requested again
     * with the window's ceiling pulled back to the oldest day that page reached,
     * until a short page proves the window is exhausted. The pages are merged into
     * one response, deduplicated on the ceiling day the rounds share.
     */
    getSecuritiesTransactions: async (
      account: {
        bankNumber: number;
        branchNumber: number;
        accountNumber: number;
      },
      range?: { fromDate: Date; toDate: Date },
    ): Promise<{
      data: HapoalimSecuritiesTransactions | null;
      isValid: boolean | null;
      errors?: unknown;
      truncated?: string;
    }> => {
      const tradeAccountNumber = `${account.branchNumber}-${account.accountNumber}`;

      const { firstPage, failedPage, executions, truncated } =
        await fetchAllExecutions<HapoalimSecuritiesTransactions>({
          fromDate: range?.fromDate ?? startDate,
          toDate: range?.toDate ?? now,
          label: `account ${tradeAccountNumber}`,
          isErrorPage: page => describeMytradeError(page) !== null,
          // The window is the same every round — only `pageState` moves. The cursor is
          // an opaque base64 blob, so it has to be URL-encoded rather than interpolated.
          fetchPage: ({ fromDate, toDate, pageState }) =>
            fetchFromMytrade<HapoalimSecuritiesTransactions>(
              `${apiSiteUrl}/mytrade/api/v2/json2/order/executions/history?account=${tradeAccountNumber}` +
                `&fromDate=${toMytradeDateString(fromDate)}&toDate=${toMytradeDateString(toDate)}` +
                (pageState ? `&pageState=${encodeURIComponent(pageState)}` : ''),
              'GET',
            ),
        });

      // Every round answers the same shape, so the first page carries the response
      // envelope and the merged executions replace its own. Its `PageState` is the
      // round-1 cursor, long spent — the merged object is not a page, so it is nulled
      // out; `truncated` is what says whether anything was left unfetched. A page with
      // no `Account` at all — an error payload — is passed through verbatim, for the
      // error branches below to report on.
      const data =
        firstPage && 'Account' in firstPage
          ? ({
              ...firstPage,
              Account: { ...firstPage.Account, Execution: executions, PageState: null },
            } as HapoalimSecuritiesTransactions)
          : firstPage;

      if (!options?.validateSchema) {
        return { data, isValid: null, ...(truncated ? { truncated } : {}) };
      }

      if (!data) {
        console.log(`No securities transactions found for account ${tradeAccountNumber}`);
        return { data, isValid: true, ...(truncated ? { truncated } : {}) };
      }

      // A failed round is reported whichever round it was: paging only got part of
      // the window, so the merged executions must not pass as the whole of it.
      const reportedPage = failedPage ?? firstPage;
      const error = describeMytradeError(reportedPage);
      if (error) {
        return { data: reportedPage, errors: error, isValid: false };
      }

      const validation = HapoalimSecuritiesTransactionsSchema.safeParse(data);
      return {
        data: validation.data ?? null,
        isValid: validation.success,
        // Paging that stopped early is not a validation failure — the rows fetched are
        // real and ingest is idempotent, so they upload and a later run backfills.
        ...(truncated ? { truncated } : {}),
        // The schema is strict enough that a raw issue list is unreadable: it
        // points at Account.Execution.37.TradeType without saying which row that
        // is. The helper names the security and trade date per issue.
        errors: validation.success
          ? null
          : describeSecuritiesTransactionsError(data, validation.error),
      };
    },
    /**
     * Market prices of securities from the "mytrade" market data API, for each target from its
     * `fromDate` to `toDate` (today by default, at call time):
     *
     * - `history`: one `market/history` response per target, holding every completed trading day
     *   in the range (today's unfinished day is never included). The whole range comes back at
     *   once: the endpoint neither pages nor caps.
     * - `table`: `market/table/page` responses for all the targets, in batches of
     *   `MYTRADE_TABLE_BATCH_SIZE`, holding each security's latest known price, its date (with an
     *   intraday time while today trades), currency and divider.
     *
     * Every call runs on one sibling tab and one mytrade session, one call at a time: the history
     * calls first, then the table batches. Each response has its own `{ data, isValid, errors }`,
     * so a failure on one security (an error in the body, a schema mismatch, or a history that
     * answers for another key) stays on its entry and the rest still come back. A body saying the
     * session is dead stops the run with `MytradeSessionEndedError`, and any thrown error (a page
     * or fetch failure) stops it too.
     *
     * Throws a `RangeError` before any request for an empty or repeated key, a key with
     * surrounding whitespace, an invalid date, or a `fromDate` after `toDate`. With no targets it
     * returns empty lists without opening a tab.
     */
    getSecurityPrices: async (
      targets: ReadonlyArray<SecurityPriceTarget>,
      priceOptions?: { toDate?: Date },
    ): Promise<HapoalimSecurityPricesResult> => {
      const marketUrl = `${apiSiteUrl}/mytrade/api/v2/json2/market`;
      return fetchSecurityPrices({
        targets,
        toDate: priceOptions?.toDate ?? new Date(),
        validateSchema: options?.validateSchema ?? false,
        describeError: describeMytradeError,
        isSessionError: isMytradeSessionError,
        withSession: work =>
          withMytradeSession(call =>
            work({
              fetchHistory: ({ key, fromDate, toDate }) =>
                call(
                  `${marketUrl}/history?key=${encodeURIComponent(key)}` +
                    `&fromDate=${toMytradeDateString(fromDate)}&toDate=${toMytradeDateString(toDate)}`,
                  'GET',
                ),
              fetchTable: keys =>
                call(
                  `${marketUrl}/table/page?securities=${keys.map(encodeURIComponent).join(',')}` +
                    `&fields=${MARKET_TABLE_FIELDS.join(',')}`,
                  'GET',
                ),
            }),
          ),
      });
    },
  };
}

export class HapoalimOptions {
  validateSchema?: boolean = false;
  isBusiness?: boolean = true;
  duration?: number = 12;
  getTransactionsDetails?: boolean = false;
  otpCallback?: () => Promise<string> = undefined;
}

class HapoalimPersonalCredentials {
  userCode: string = '';
  password: string = '';
}

class HapoalimBusinessCredentials extends HapoalimPersonalCredentials {}

export type HapoalimCredentials = HapoalimPersonalCredentials | HapoalimBusinessCredentials;
