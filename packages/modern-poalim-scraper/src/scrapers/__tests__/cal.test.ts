import type { Page } from 'playwright';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inPageResponse, webPageAnswer } from '../../__tests__/helpers/in-page-response.js';
import { flush, trackUnhandledRejections, untrackedFn } from '../../__tests__/helpers/waiters.js';

const mocks = vi.hoisted(() => ({
  sleep: vi.fn(async () => undefined),
  // Most tests read once instead of polling for ten seconds; the polling ones switch this on.
  realPoll: false,
}));

vi.mock('../../utils/sleep.js', () => ({ sleep: mocks.sleep }));
vi.mock('../../helpers/waiting.js', async importOriginal => {
  const actual = await importOriginal<typeof import('../../helpers/waiting.js')>();
  return {
    waitUntil: async <T>(test: () => Promise<T>, description: string, ...rest: number[]) => {
      if (mocks.realPoll) {
        return actual.waitUntil(test, description, ...rest);
      }
      // A falsy result is a timeout, as with the real helper.
      const value = await test();
      if (!value) {
        throw new Error(description);
      }
      return value;
    },
  };
});

import { cal } from '../cal.js';

const credentials = { username: 'user', password: 'secret', last4Digits: '1234' };
const DASHBOARD = 'https://digital-web.cal-online.co.il/#/dashboard';
const TUTORIAL = 'https://digital-web.cal-online.co.il/#/site-tutorial';
const API =
  'https://api.cal-online.co.il/Transactions/api/transactionsDetails/getCardTransactionsDetails';
const X_SITE_ID = '09031987-273E-2311-906C-8AF85B17C8D9';

const transactionFields = {
  trnIntId: 't',
  trnNumaretor: 1,
  merchantName: 'Shop',
  trnPurchaseDate: '2026-01-02T00:00:00',
  trnAmt: 10,
  trnCurrencySymbol: '₪',
  trnType: 'regular',
  trnTypeCode: '5',
  debCrdDate: '2026-02-02T00:00:00',
  amtBeforeConvAndIndex: 10,
  debCrdCurrencySymbol: '₪',
  merchantAddress: '',
  merchantPhoneNo: '',
  branchCodeDesc: '',
  transCardPresentInd: true,
  curPaymentNum: 0,
  numOfPayments: 0,
  tokenInd: 0,
  walletProviderCode: 0,
  walletProviderDesc: '',
  tokenNumberPart4: '',
  cashAccountTrnAmt: 0,
  comments: [],
  chargeExternalToCardComment: '',
  transTypeCommentDetails: [],
  refundInd: false,
  isImmediateCommentInd: false,
  isImmediateHHKInd: false,
  isMargarita: false,
  isSpreadPaymenstAbroad: false,
  trnExacWay: 0,
  debitSpreadInd: false,
  onGoingTransactionsComment: '',
  earlyPaymentInd: false,
  merchantId: '',
  crdExtIdNumTypeCode: '',
  transSource: '',
  isAbroadTransaction: false,
};

const transaction = (trnIntId: string) => ({ ...transactionFields, trnIntId });
const immediateTransaction = (trnIntId: string) => ({
  ...transaction(trnIntId),
  immediateComments: [],
});

/** The bank's response for one card and month, with one regular and one immediate transaction. */
function monthResponse(statusCode = 1, regularId = 'regular', immediateId = 'immediate') {
  return {
    result: {
      blockedCardInd: false,
      bankAccounts: [
        {
          bankName: 'Bank',
          bankAccountNum: '1',
          currentBankAccountInd: true,
          debitDates: [
            {
              date: '2026-02-02',
              fromPurchaseDate: '',
              toPurchaseDate: '',
              choiceHHKDebit: 0,
              totalBasketAmount: 0,
              isChoiceRepaiment: false,
              fixDebitAmount: 0,
              totalDebits: [],
              transactions: [transaction(regularId)],
            },
          ],
          immidiateDebits: {
            totalDebits: [],
            debitDays: [
              {
                date: '2026-02-03',
                numOfTransactions: 1,
                totalDailyDebits: [],
                transactions: [immediateTransaction(immediateId)],
              },
            ],
          },
        },
      ],
    },
    statusDescription: statusCode === 1 ? 'OK' : 'Denied',
    statusCode,
    groupPid: 'g',
  };
}

type FakeLocator = ReturnType<typeof makeLocator>;

function makeLocator(name: string, calls: string[]) {
  const locator = {
    name,
    first: vi.fn(() => locator),
    filter: vi.fn((_options?: unknown) => locator),
    click: vi.fn(async (_options?: unknown) => void calls.push(`click ${name}`)),
    fill: vi.fn(async (_value: string, _options?: unknown) => void calls.push(`fill ${name}`)),
    waitFor: untrackedFn(
      async (options?: { state?: string; timeout?: number }): Promise<void> =>
        void calls.push(`waitFor ${name}${options?.state ? ` (${options.state})` : ''}`),
    ),
    isVisible: vi.fn(async () => false),
  };
  return locator;
}

const CLOSED = 'Target page, context or browser has been closed';

type Winner = 'url' | 'closeButton' | 'passwordForm' | 'timeout';

/**
 * A fake Playwright page. Locators are recorded by name: `page:<selector>` for the page and
 * `frame:<selector>` for the login iframe. `evaluate` answers both the session-storage reads (a
 * string argument) and the in-page `fetch` (an object argument).
 *
 * `winner` says which waiter of the post-login race settles (`timeout`: all of them time out). The
 * others reject one timer tick after it, as Playwright's do when the page goes away. The three
 * waiters (`waitForURL` and the two `waitFor`s) are `untrackedFn`s, not `vi.fn`s: a spy marks the
 * promises it returns as handled, which would hide a loser that the code under test drops. Assert on
 * their `recorder`.
 * `landing` is the URL once the race is won by `url` (the dashboard by default). `later` lists the
 * URL each further `waitForURL` call lands on (`undefined`: unchanged). `passwordFormVisible` is
 * what the password-change form's successive `isVisible()` calls answer (then `false`).
 */
function fakePage({
  authModule = { auth: { calConnectToken: 'tok' } } as unknown,
  init = { result: { cards: [{ cardUniqueId: 'card-1', last4Digits: '1234' }] } } as unknown,
  winner = 'url' as Winner,
  landing = undefined as string | undefined,
  later = [] as (string | undefined)[],
  passwordFormVisible = [] as boolean[],
  respond = (() => monthResponse()) as (body: Record<string, unknown>) => unknown,
} = {}) {
  const calls: string[] = [];
  const locators = new Map<string, FakeLocator>();
  const locatorOf = (name: string) => {
    let locator = locators.get(name);
    if (!locator) {
      locator = makeLocator(name, calls);
      locators.set(name, locator);
    }
    return locator;
  };

  const timeout = new Error('Timeout 30000ms exceeded.');
  /** One waiter of the post-login race. */
  const raceWaiter = async (me: Exclude<Winner, 'timeout'>) => {
    if (winner === me) {
      return;
    }
    if (winner === 'timeout') {
      throw timeout;
    }
    await flush();
    throw new Error(CLOSED);
  };
  locatorOf('page:button.btn-close').waitFor.mockImplementation(async options => {
    if (options?.state === 'detached') {
      calls.push('waitFor page:button.btn-close (detached)');
      return;
    }
    await raceWaiter('closeButton');
  });
  const passwordForm = locatorOf('page:form[name="changePasswordForm"]');
  passwordForm.waitFor.mockImplementation(() => raceWaiter('passwordForm'));
  passwordForm.isVisible.mockImplementation(async () => passwordFormVisible.shift() ?? false);

  const frameLocator = {
    first: vi.fn(() => frameLocator),
    locator: vi.fn((selector: string) => locatorOf(`frame:${selector}`)),
  };
  let currentUrl = 'https://www.cal-online.co.il/';
  let urlWaits = 0;
  const page = {
    goto: vi.fn(async (target: string, _options?: unknown) => void calls.push(`goto ${target}`)),
    locator: vi.fn((selector: string) => locatorOf(`page:${selector}`)),
    frameLocator: vi.fn((_selector: string) => frameLocator),
    url: vi.fn(() => currentUrl),
    waitForURL: untrackedFn(async (matcher: RegExp, _options?: unknown) => {
      calls.push(`waitForURL ${matcher.source}`);
      const nth = urlWaits++;
      if (nth === 0) {
        // The race's own waiter.
        if (winner === 'url') {
          currentUrl = landing ?? DASHBOARD;
        } else if (winner === 'timeout' && landing) {
          currentUrl = landing;
        }
        await raceWaiter('url');
        return;
      }
      currentUrl = later[nth - 1] ?? currentUrl;
    }),
    waitForLoadState: vi.fn(
      async (_state?: string, _options?: unknown): Promise<void> =>
        void calls.push('waitForLoadState'),
    ),
    evaluate: vi.fn(async (_fn: unknown, arg: string | { data: Record<string, unknown> }) => {
      if (typeof arg === 'string') {
        calls.push(`sessionStorage ${arg}`);
        const readModule = () => (typeof authModule === 'function' ? authModule() : authModule);
        const stored = arg === 'init' ? init : arg === 'auth-module' ? readModule() : null;
        return stored ? JSON.stringify(stored) : null;
      }
      calls.push('fetch');
      return inPageResponse(respond(arg.data));
    }),
  };
  locatorOf('frame:button[type="submit"]').click.mockImplementation(async () => {
    calls.push('click frame:button[type="submit"]');
    // The site navigates once the form is submitted.
    currentUrl = 'https://www.cal-online.co.il/#/logging-in';
  });
  return { page: page as unknown as Page, mock: page, frameLocator, locatorOf, calls };
}

/** What the page sees of the data calls: the in-page `fetch` arguments. */
const fetchArgs = (mock: ReturnType<typeof fakePage>['mock']) =>
  mock.evaluate.mock.calls
    .map(([, arg]) => arg)
    .filter(
      (
        arg,
      ): arg is {
        url: string;
        data: Record<string, string>;
        extraHeaders: Record<string, string>;
      } => typeof arg === 'object',
    );

beforeEach(() => {
  vi.clearAllMocks();
  mocks.realPoll = false;
  vi.spyOn(console, 'debug').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('cal: login through the iframe', () => {
  it('opens the site, the login overlay, the iframe form, then submits, in that order', async () => {
    const { page, calls } = fakePage();

    await cal(page, credentials);

    expect(calls.slice(0, 12)).toEqual([
      'goto https://www.cal-online.co.il/',
      'click page:#ccLoginDesktopBtn',
      'waitFor frame:#regular-login',
      'click frame:#regular-login',
      'fill frame:[formcontrolname="userName"]',
      'fill frame:[formcontrolname="password"]',
      'click frame:button[type="submit"]',
      'waitForURL dashboard|site-tutorial', // the race
      'waitForURL dashboard|site-tutorial', // the page itself
      'waitForLoadState',
      'sessionStorage auth-module',
      'sessionStorage init',
    ]);
  });

  it('finds the login form by the iframe element, not by a frame handle', async () => {
    const { page, mock, frameLocator } = fakePage();

    await cal(page, credentials);

    expect(mock.frameLocator).toHaveBeenCalledTimes(1);
    expect(mock.frameLocator).toHaveBeenCalledWith('iframe[src*="connect"]');
    expect(frameLocator.first).toHaveBeenCalled();
    // Nothing of the login form is looked up on the page itself.
    expect(mock.locator).not.toHaveBeenCalledWith('#regular-login');
    expect(mock.locator).not.toHaveBeenCalledWith('[formcontrolname="userName"]');
  });

  it('navigates with a load wait and a finite timeout', async () => {
    const { page, mock } = fakePage();

    await cal(page, credentials);

    expect(mock.goto).toHaveBeenCalledWith('https://www.cal-online.co.il/', {
      waitUntil: 'load',
      timeout: 60_000,
    });
  });

  it('fills the username and password into the form controls of the frame', async () => {
    const { page, locatorOf } = fakePage();

    await cal(page, credentials);

    expect(locatorOf('frame:[formcontrolname="userName"]').fill).toHaveBeenCalledWith('user', {
      timeout: 30_000,
    });
    expect(locatorOf('frame:[formcontrolname="password"]').fill).toHaveBeenCalledWith('secret', {
      timeout: 30_000,
    });
  });

  it('takes the first match of the form controls and the submit button', async () => {
    const { page, locatorOf } = fakePage();

    await cal(page, credentials);

    for (const selector of [
      '[formcontrolname="userName"]',
      '[formcontrolname="password"]',
      'button[type="submit"]',
    ]) {
      expect(locatorOf(`frame:${selector}`).first).toHaveBeenCalled();
    }
  });

  it('waits a second for the login tab to become clickable before clicking it', async () => {
    const { page, locatorOf } = fakePage();
    const order: string[] = [];
    locatorOf('frame:#regular-login').waitFor.mockImplementation(
      async () => void order.push('wait'),
    );
    mocks.sleep.mockImplementationOnce(async () => void order.push('sleep'));
    locatorOf('frame:#regular-login').click.mockImplementation(
      async () => void order.push('click'),
    );

    await cal(page, credentials);

    expect(mocks.sleep).toHaveBeenCalledWith(1000);
    expect(order).toEqual(['wait', 'sleep', 'click']);
  });

  it('waits for the dashboard or the tutorial with a finite timeout after submitting', async () => {
    const { page, mock } = fakePage();

    await cal(page, credentials);

    expect(mock.waitForURL.recorder).toHaveBeenCalledTimes(2);
    expect(mock.waitForURL.recorder).toHaveBeenNthCalledWith(1, /dashboard|site-tutorial/, {
      timeout: 30_000,
    });
    expect(mock.waitForURL.recorder).toHaveBeenNthCalledWith(2, /dashboard|site-tutorial/, {
      timeout: 30_000,
    });
  });

  it('gives the dashboard a best-effort network-idle wait before the final check', async () => {
    const { page, mock, locatorOf } = fakePage();

    await cal(page, credentials);

    expect(mock.waitForLoadState).toHaveBeenCalledWith('networkidle', { timeout: 15_000 });
    // One password-change check before the URL wait and one after the idle wait.
    expect(locatorOf('page:form[name="changePasswordForm"]').isVisible).toHaveBeenCalledTimes(2);
  });

  it('carries on, with one debug line, when the dashboard never goes network-idle', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const { page, mock } = fakePage();
    mock.waitForLoadState.mockRejectedValueOnce(new Error('Timeout 15000ms exceeded.'));

    await expect(cal(page, credentials)).resolves.toBeDefined();

    expect(
      debug.mock.calls.filter(([message]) => String(message).includes('network-idle')),
    ).toHaveLength(1);
  });

  it('looks for the close button among the visible ones only', async () => {
    const { page, locatorOf } = fakePage();

    await cal(page, credentials);

    expect(locatorOf('page:button.btn-close').filter).toHaveBeenCalledWith({ visible: true });
  });

  it('proceeds when the close button wins the race and the URL is the dashboard afterwards', async () => {
    const { page, locatorOf } = fakePage({ winner: 'closeButton', later: [DASHBOARD] });

    await expect(cal(page, credentials)).resolves.toBeDefined();
    expect(locatorOf('page:button.btn-close').click).not.toHaveBeenCalled();
  });

  it('closes the tutorial when the close button wins the race and the URL becomes the tutorial', async () => {
    const { page, locatorOf, calls } = fakePage({
      winner: 'closeButton',
      later: [TUTORIAL, DASHBOARD],
    });

    await cal(page, credentials);

    expect(locatorOf('page:button.btn-close').click).toHaveBeenCalledTimes(1);
    expect(calls.filter(call => /btn-close|waitForURL/.test(call))).toEqual([
      'waitForURL dashboard|site-tutorial',
      'waitForURL dashboard|site-tutorial',
      'click page:button.btn-close',
      'waitFor page:button.btn-close (detached)',
      'waitForURL dashboard',
    ]);
  });

  it('closes the tutorial, waits for it to go, then waits for the dashboard', async () => {
    const { page, locatorOf, calls } = fakePage({
      landing: TUTORIAL,
      later: [undefined, DASHBOARD],
    });

    await cal(page, credentials);

    expect(locatorOf('page:button.btn-close').click).toHaveBeenCalledTimes(1);
    expect(calls.filter(call => /btn-close|waitForURL/.test(call))).toEqual([
      'waitForURL dashboard|site-tutorial',
      'waitForURL dashboard|site-tutorial',
      'click page:button.btn-close',
      'waitFor page:button.btn-close (detached)',
      'waitForURL dashboard',
    ]);
  });

  it('recognises the tutorial by its URL, wherever the URL ends', async () => {
    const { page, locatorOf } = fakePage({
      landing: `${TUTORIAL}?step=1`,
      later: [undefined, DASHBOARD],
    });

    await cal(page, credentials);

    expect(locatorOf('page:button.btn-close').click).toHaveBeenCalledTimes(1);
  });

  it('leaves the tutorial alone when the dashboard opens directly', async () => {
    const { page, locatorOf } = fakePage();

    await cal(page, credentials);

    expect(locatorOf('page:button.btn-close').click).not.toHaveBeenCalled();
  });
});

describe('cal: losing post-login waiters', () => {
  // The waiters that lose the post-login race reject (one tick after the winner) when the page goes
  // away. They are `untrackedFn`s, so a loser that `cal` does not handle is a real unhandled
  // rejection, which the tracker reports.
  it.each(['url', 'closeButton', 'passwordForm'] as const)(
    'leaves no unhandled rejection when %s wins and the others fail afterwards',
    async winner => {
      const unhandled = trackUnhandledRejections();
      const { page, mock, locatorOf } = fakePage({
        winner,
        passwordFormVisible: winner === 'passwordForm' ? [true] : [],
        landing: DASHBOARD,
      });

      await cal(page, credentials).catch(() => {});

      // All three waiters started, and the losers really are still to reject.
      expect(mock.waitForURL.recorder).toHaveBeenCalled();
      expect(locatorOf('page:button.btn-close').waitFor.recorder).toHaveBeenCalledWith({
        state: 'visible',
        timeout: 30_000,
      });
      expect(locatorOf('page:form[name="changePasswordForm"]').waitFor.recorder).toHaveBeenCalled();
      await unhandled.expectNone();
    },
  );

  it('leaves no unhandled rejection when every waiter times out', async () => {
    const unhandled = trackUnhandledRejections();
    const { page } = fakePage({ winner: 'timeout' });

    await expect(cal(page, credentials)).rejects.toThrow('Login failed');

    await unhandled.expectNone();
  });
});

describe('cal: login errors', () => {
  it('throws "Password change required" as it is, not wrapped, when the form wins the race', async () => {
    const { page, mock } = fakePage({ winner: 'passwordForm', passwordFormVisible: [true] });

    const error = await cal(page, credentials).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('Password change required');
    expect((error as Error).cause).toBeUndefined();
    expect(mock.evaluate).not.toHaveBeenCalled();
  });

  it('throws "Password change required" when the form only shows after the dashboard URL', async () => {
    // Not there at the first check, there once the dashboard has settled.
    const { page, mock } = fakePage({ passwordFormVisible: [false, true] });

    const error = await cal(page, credentials).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('Password change required');
    expect((error as Error).cause).toBeUndefined();
    expect(mock.waitForLoadState).toHaveBeenCalledTimes(1);
    expect(mock.evaluate).not.toHaveBeenCalled();
  });

  it('wraps a login that never leaves the login page as "Login failed" with the cause', async () => {
    // A wrong password: nothing shows up at all.
    const { page, mock } = fakePage({ winner: 'timeout' });

    const error = await cal(page, credentials).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('Login failed');
    expect(((error as Error).cause as Error).message).toBe('Timeout 30000ms exceeded.');
    // No token or data call after a failed login.
    expect(mock.evaluate).not.toHaveBeenCalled();
  });

  it('wraps a failure while closing the tutorial as "Login failed"', async () => {
    const { page, locatorOf } = fakePage({ landing: TUTORIAL });
    const timeout = new Error('locator.click: Timeout 30000ms exceeded.');
    locatorOf('page:button.btn-close').click.mockRejectedValue(timeout);

    await expect(cal(page, credentials)).rejects.toMatchObject({
      message: 'Login failed',
      cause: timeout,
    });
  });

  it('carries on when the waits time out but the page is on the dashboard anyway', async () => {
    const { page } = fakePage({ winner: 'timeout', landing: DASHBOARD });

    await expect(cal(page, credentials)).resolves.toBeDefined();
  });

  it('lets a failure before the submit through as it is, not wrapped', async () => {
    const { page, mock, locatorOf } = fakePage();
    const timeout = new Error('locator.fill: Timeout 30000ms exceeded.');
    locatorOf('frame:[formcontrolname="userName"]').fill.mockRejectedValue(timeout);

    await expect(cal(page, credentials)).rejects.toBe(timeout);
    expect(locatorOf('frame:button[type="submit"]').click).not.toHaveBeenCalled();
    expect(mock.waitForURL.recorder).not.toHaveBeenCalled();
  });

  it('lets the login overlay failing to open through as it is', async () => {
    const { page, mock, locatorOf } = fakePage();
    const timeout = new Error('locator.click: Timeout 30000ms exceeded.');
    locatorOf('page:#ccLoginDesktopBtn').click.mockRejectedValue(timeout);

    await expect(cal(page, credentials)).rejects.toBe(timeout);
    expect(mock.frameLocator).not.toHaveBeenCalled();
  });

  it('lets a navigation failure through, before anything is clicked', async () => {
    const { page, mock, locatorOf } = fakePage();
    mock.goto.mockRejectedValueOnce(new Error('net::ERR_CONNECTION_RESET'));

    await expect(cal(page, credentials)).rejects.toThrow('net::ERR_CONNECTION_RESET');
    expect(locatorOf('page:#ccLoginDesktopBtn').click).not.toHaveBeenCalled();
  });
});

describe('cal: session capture', () => {
  it('sends the token of the session-storage auth module and the fixed site id with every call', async () => {
    const { page, mock } = fakePage({
      authModule: { auth: { calConnectToken: 'abc123' } },
    });
    const scraper = await cal(page, credentials);

    await scraper.getMonthTransactions('1234', new Date(2026, 1, 15));

    expect(fetchArgs(mock)).toEqual([
      {
        url: API,
        data: { cardUniqueId: 'card-1', month: '2', year: '2026' },
        extraHeaders: {
          Authorization: 'CALAuthScheme abc123',
          'X-Site-Id': X_SITE_ID,
          'Content-Type': 'application/json',
        },
      },
    ]);
  });

  it('reads the token and the cards from the page it logged in on', async () => {
    const { page, mock } = fakePage();

    await cal(page, credentials);

    const keys = mock.evaluate.mock.calls.map(([, arg]) => arg);
    expect(keys).toEqual(['auth-module', 'init']);
  });

  it("throws \"could not find 'auth-module' in session storage\" with a cause when there is no module", async () => {
    const { page, mock } = fakePage({ authModule: null });

    await expect(cal(page, credentials)).rejects.toMatchObject({
      message: "could not find 'auth-module' in session storage",
      cause: { message: 'get auth-module token in session storage' },
    });
    expect(fetchArgs(mock)).toEqual([]);
  });

  it('fails when the card list never appears in session storage', async () => {
    const { page } = fakePage({ init: null });

    await expect(cal(page, credentials)).rejects.toThrow('get init data in session storage');
  });

  describe('polling for the token (the real wait)', () => {
    it('succeeds when the token shows up on the second read', async () => {
      vi.useFakeTimers();
      mocks.realPoll = true;
      let reads = 0;
      // The module exists from the start; the token is written a moment later.
      const authModule = () => (++reads >= 2 ? { auth: { calConnectToken: 'late' } } : { auth: {} });
      const { page, mock } = fakePage({ authModule });

      const login = cal(page, credentials);
      await vi.advanceTimersByTimeAsync(1000);
      const scraper = await login;

      expect(reads).toBe(2);
      await scraper.getMonthTransactions('1234', new Date(2026, 1, 15));
      expect(fetchArgs(mock)[0]?.extraHeaders['Authorization']).toBe('CALAuthScheme late');
    });

    it('fails with a cause when the module exists but never gets a token', async () => {
      vi.useFakeTimers();
      mocks.realPoll = true;
      let reads = 0;
      const authModule = () => {
        reads++;
        return { auth: {} };
      };
      const { page, mock } = fakePage({ authModule });

      const result = cal(page, credentials).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(10_500);
      const error = await result;

      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe("could not find 'auth-module' in session storage");
      expect(((error as Error).cause as Error).message).toBe(
        'get auth-module token in session storage',
      );
      // It polled rather than reading once.
      expect(reads).toBeGreaterThan(5);
      expect(fetchArgs(mock)).toEqual([]);
    });
  });
});

describe('cal: data calls', () => {
  it('returns the regular and the immediate-debit transactions of a month', async () => {
    const { page } = fakePage();
    const scraper = await cal(page, credentials);

    const transactions = await scraper.getMonthTransactions('1234', new Date(2026, 1, 15));

    expect(transactions.map(t => t.trnIntId)).toEqual(['regular', 'immediate']);
  });

  it('asks for the 1-based month and the year as strings', async () => {
    const { page, mock } = fakePage();
    const scraper = await cal(page, credentials);

    await scraper.getMonthTransactions('1234', new Date(2025, 11, 31));

    expect(fetchArgs(mock)[0]?.data).toEqual({ cardUniqueId: 'card-1', month: '12', year: '2025' });
  });

  it('rejects a card whose last four digits are unknown', async () => {
    const { page, mock } = fakePage();
    const scraper = await cal(page, credentials);

    await expect(scraper.getMonthTransactions('9999', new Date())).rejects.toThrow(
      'Card ID not found for last 4 digits: 9999',
    );
    expect(fetchArgs(mock)).toEqual([]);
  });

  it('keeps the cards of each login to that scraper, not shared between accounts', async () => {
    const first = await cal(fakePage().page, credentials);
    const second = await cal(
      fakePage({
        init: { result: { cards: [{ cardUniqueId: 'other', last4Digits: '5678' }] } },
      }).page,
      credentials,
    );

    await expect(second.getMonthTransactions('1234', new Date())).rejects.toThrow(
      'Card ID not found for last 4 digits: 1234',
    );
    await expect(first.getMonthTransactions('5678', new Date())).rejects.toThrow(
      'Card ID not found for last 4 digits: 5678',
    );
  });

  it('walks every month from the start date back, for every card', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 3, 15));
    const { page, mock } = fakePage({
      init: {
        result: {
          cards: [
            { cardUniqueId: 'card-1', last4Digits: '1234' },
            { cardUniqueId: 'card-2', last4Digits: '5678' },
          ],
        },
      },
    });
    const scraper = await cal(page, credentials, { startDate: new Date(2026, 1, 1) });

    const transactions = await scraper.getTransactions();

    // April, March and February for each of the two cards, two transactions per call.
    expect(
      fetchArgs(mock).map(({ data }) => `${data['cardUniqueId']} ${data['year']}-${data['month']}`),
    ).toEqual([
      'card-1 2026-4',
      'card-1 2026-3',
      'card-1 2026-2',
      'card-2 2026-4',
      'card-2 2026-3',
      'card-2 2026-2',
    ]);
    expect(transactions).toHaveLength(12);
  });

  it('defaults to one year back', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 3, 15));
    const { page, mock } = fakePage();
    const scraper = await cal(page, credentials);

    await scraper.getTransactions();

    const months = fetchArgs(mock).map(({ data }) => `${data['year']}-${data['month']}`);
    expect(months).toHaveLength(13);
    expect(months[0]).toBe('2026-4');
    expect(months.at(-1)).toBe('2025-4');
  });
});

describe('cal: data call failures', () => {
  it("rejects with the bank's reason when it answers with a failure status", async () => {
    const { page } = fakePage({ respond: () => monthResponse(2) });
    const scraper = await cal(page, credentials);

    await expect(scraper.getMonthTransactions('1234', new Date())).rejects.toThrow(
      'Cal refused the request (status 2): Denied',
    );
  });

  it('says so when the failure has no result, instead of blaming the schema', async () => {
    const { page } = fakePage({
      respond: () => ({ statusCode: 5, statusDescription: null, result: null }),
    });
    const scraper = await cal(page, credentials);

    await expect(scraper.getMonthTransactions('1234', new Date())).rejects.toThrow(
      'Cal refused the request (status 5): no reason given',
    );
  });

  it('rejects when an expired session is sent to a web page', async () => {
    const { page } = fakePage({ respond: () => webPageAnswer() });
    const scraper = await cal(page, credentials);

    await expect(scraper.getMonthTransactions('1234', new Date())).rejects.toThrow(
      'answered with a web page instead of data; the session may have expired',
    );
  });

  it('throws "Failed to parse response" when the response does not match the schema', async () => {
    const { page } = fakePage({ respond: () => ({ unexpected: true }) });
    const scraper = await cal(page, credentials);

    await expect(scraper.getMonthTransactions('1234', new Date())).rejects.toThrow(
      'Failed to parse response',
    );
  });

  it('throws "Failed to parse response" for a no-content response', async () => {
    const { page } = fakePage({ respond: () => null });
    const scraper = await cal(page, credentials);

    await expect(scraper.getMonthTransactions('1234', new Date())).rejects.toThrow(
      'Failed to parse response',
    );
  });

  it('lets a failing in-page fetch through for a single month', async () => {
    const { page, mock } = fakePage();
    const scraper = await cal(page, credentials);
    mock.evaluate.mockRejectedValueOnce(new Error('Failed to fetch'));

    await expect(scraper.getMonthTransactions('1234', new Date())).rejects.toThrow(
      'Failed to fetch',
    );
  });

  it('fails, naming the card, when one of the cards cannot be read', async () => {
    const { page } = fakePage({
      init: {
        result: {
          cards: [
            { cardUniqueId: 'bad', last4Digits: '1111' },
            { cardUniqueId: 'good', last4Digits: '2222' },
          ],
        },
      },
      respond: body => {
        if (body['cardUniqueId'] === 'bad') {
          throw new Error('Failed to fetch');
        }
        return monthResponse();
      },
    });
    const scraper = await cal(page, credentials, { startDate: new Date() });

    await expect(scraper.getTransactions()).rejects.toThrow(
      'Failed to fetch the transactions of card 1111: Failed to fetch',
    );
  });
});
