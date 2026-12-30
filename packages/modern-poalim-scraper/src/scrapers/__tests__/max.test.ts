import { addMonths, format, startOfMonth } from 'date-fns';
import type { Page } from 'playwright';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inPageResponse } from '../../__tests__/helpers/in-page-response.js';
import { flush, trackUnhandledRejections, untrackedFn } from '../../__tests__/helpers/waiters.js';
import { max } from '../max.js';
import type { MaxTransaction } from '../types/max/get-transactions-for-month.js';

const LOGIN_URL = 'https://www.max.co.il/homepage/welcome';
const SUCCESS_URL = 'https://www.max.co.il/homepage/personal';
const PASSWORD_EXPIRED_URL = 'https://www.max.co.il/renew-password';
const API = 'https://onlinelcapi.max.co.il';
const INVALID_DETAILS = '#popupWrongDetails';
const LOGIN_ERROR = '#popupCardHoldersLoginError';
const PERSONAL_AREA = '.personal-area > a.go-to-personal-area';
const SUBMIT = '#login-password > app-user-login-form > form > div.button-wrapper > button';
const LOGIN_FORM = '#login-password.tab-pane.active app-user-login-form';
const credentials = { username: 'user', password: 'secret' };
/** Shaped like the bot protection's CAPTCHA page: a random path, its state in `ss*` parameters. */
const CHALLENGE_URL =
  'https://www.max.co.il/0123456789abcdef/?ssa=a&ssb=b&ssc=https%3A%2F%2Fwww.max.co.il%2F&ssi=c&ssk=botmanager_support@radware.com';
const SITE_ROOT = 'https://www.max.co.il/';
const ERROR_PAGE_URL = 'https://www.max.co.il/errornew?reason=http_error';

type Outcome = 'redirect' | 'invalid-details' | 'login-error';

const CATEGORIES_RESPONSE = {
  correlationID: 'c',
  rcDesc: null,
  result: [
    {
      color: '#fff',
      id: 1,
      image: { alt: 'food', url: 'https://example.com/food.png' },
      name: 'Food',
      roundImage: { alt: 'food', url: 'https://example.com/food-round.png' },
    },
  ],
  returnCode: 1,
};

/** A transaction as the API returns it, with the fields the scraper reads overridable. */
function transaction(overrides: Partial<MaxTransaction> = {}): MaxTransaction {
  return {
    actualPaymentAmount: 10,
    arn: null,
    cardIndex: 0,
    categoryId: 1,
    comments: '',
    discountKeyAmount: null,
    discountKeyRecType: null,
    isRegisterCh: false,
    isSpreadingAutorizationAllowed: false,
    issuerId: 1,
    merchantData: {
      address: null,
      coordinates: null,
      maxPhone: false,
      merchant: 'Shop',
      merchantCommercialName: null,
      merchantNumber: '1',
      merchantPhone: '',
      merchantTaxId: null,
    },
    merchantName: 'Shop',
    originalAmount: 10,
    originalCurrency: 'ILS',
    paymentCurrency: null,
    planName: 'רגילה',
    planTypeId: 5,
    promotionAmount: null,
    promotionClub: null,
    promotionType: null,
    purchaseDate: '2024-01-10T00:00:00',
    refIndex: 1,
    runtimeReference: { id: 'r', type: 1 },
    runtimeReferenceId: null,
    shortCardNumber: '1234',
    spreadTransactionByCampainInd: false,
    spreadTransactionByCampainNumber: null,
    tableType: 1,
    tag: null,
    uid: 'u',
    upSaleForTransactionResult: null,
    userIndex: 0,
    ...overrides,
  };
}

function transactionsResponse(transactions: MaxTransaction[] | null) {
  return {
    correlationID: 'c',
    rcDesc: null,
    returnCode: 1,
    result: transactions && {
      barsGraphDetailsResult: { monthlySummary: [], isShowExchangeRemark: false },
      cancelDenialData: {
        cancelDenialTitle: '',
        cancelDenialSubTitle: '',
        cancelDenialInfo: '',
        cancelDenialReasons: [],
        cancelDenialNotValidText: '',
        cancelDenialBtnText: '',
        cancelDenialLinkText: '',
        successTitle: '',
        successSubTitle: '',
        successBtnText: '',
        successBlockedTitle: '',
        successBlockedSubTitle: '',
        successBlockedInfo: '',
        successBlockedLinkText: '',
        successBlockedBtnText: '',
        successBlockedBtnTextMobile: '',
        successBlockedPhoneNumber: '',
        failTitle: '',
        failSubTitle: '',
        failBtnText: '',
        failLinkText: '',
        noCbkIdFailSubTitle: '',
        noCbkIdBtnText: '',
        createClaimSubTitle: '',
        createClaimLinkText: '',
        createClaimBtnText: '',
      },
      categories: [],
      dealTrackResult: {
        registerText: '',
        registerTitle: '',
        successText: '',
        successTitle: '',
        successLinkText: '',
      },
      fixedCharges: [],
      info: { date: null, userIndex: 0 },
      isEZCountUser: false,
      isMyMAXCardsFiltered: false,
      monthlyBillingTransactionsData: { monthlyBillingDataList: [] },
      passiveOffers: null,
      totalCycle: [],
      transactions,
      upSaleFixedCharge: { isShowUpSaleFixedCharge: false, upSaleFixedChargeText: '' },
      validityDate: '2024-01-01',
    },
  };
}

/** Lets the microtasks and timers queued so far run, so late rejections have a chance to surface. */

const CLOSED = 'Target page, context or browser has been closed';

/** A promise settled from outside. */
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(res => {
    resolve = res;
  });
  return { promise, resolve };
}

/**
 * A fake Playwright page that records every call in order. `outcome` says which login waiter
 * settles once the submit button is clicked: the final URL (`redirect`, after which `url()` says
 * `finalUrl`) or one of the two error popups (which is then visible; `timeout`: all of them time
 * out). `alsoVisible` lists selectors visible besides, and `urlAfterLoad` is where the page has
 * moved to once `waitForLoadState('load')` has returned. The waiters that
 * lose reject after the winner settled (one timer tick later), as Playwright's do when the page
 * goes away, and so do all of them when the click fails (`clickError`). The login waiters
 * (`waitForURL` and the locators' `waitFor`) are `untrackedFn`s, not `vi.fn`s: a spy marks the
 * promises it returns as handled, which would hide a loser that `max` drops. Assert on their
 * `recorder`. `evaluate` stands in for the in-page `fetch` and answers by URL.
 */
function fakePage({
  outcome = 'redirect' as Outcome | 'timeout',
  finalUrl = SUCCESS_URL,
  clickError = undefined as Error | undefined,
  alsoVisible = [] as string[],
  urlAfterLoad = undefined as string | undefined,
  gotoStatus = 200 as number | null,
  transactionsByMonth = (_month: string): MaxTransaction[] | null => [],
  categoriesResponse = CATEGORIES_RESPONSE as unknown,
  /**
   * The bot protection's CAPTCHA shows instead of the welcome page: it is then `solved` (the page
   * moves to the site root), never solved (`unsolved`: the wait times out), or shows `again` on
   * the next visit after being solved.
   */
  challenge = undefined as 'solved' | 'unsolved' | 'again' | undefined,
  /** The CAPTCHA shows part-way through the login, while the menu is being opened. */
  challengeOnPrivate = false,
  /**
   * The challenge starts on the site's error page, on the way to the CAPTCHA (`leads-to-captcha`),
   * or stays there (`stays`).
   */
  viaErrorPage = undefined as 'leads-to-captcha' | 'stays' | undefined,
} = {}) {
  const calls: string[] = [];
  const clicked = deferred();
  const timeout = new Error('Timeout 20000ms exceeded.');
  let currentUrl = LOGIN_URL;
  const visible = new Set(alsoVisible);
  // What `waitForURL` was given: like Playwright, the fake times out when it does not match.
  let urlMatcher: (url: URL) => boolean = () => true;
  let challengesLeft = challenge === undefined ? 0 : challenge === 'again' ? 2 : 1;

  /** A login waiter: it starts when called and settles after the click (see `fakePage`). */
  const loginWaiter = (name: Outcome) => {
    calls.push(`start ${name}`);
    return clicked.promise.then(async () => {
      if (outcome === 'redirect' && !clickError) {
        currentUrl = finalUrl;
      }
      if (outcome === 'timeout' || (outcome === 'redirect' && !urlMatcher(new URL(finalUrl)))) {
        throw timeout;
      }
      if (!clickError && outcome === name) {
        if (name !== 'redirect') {
          visible.add(name === 'invalid-details' ? INVALID_DETAILS : LOGIN_ERROR);
        }
        return undefined;
      }
      // Reject after the winner (if any) has settled and the race has taken its value.
      await flush();
      throw new Error(CLOSED);
    });
  };

  const locators = new Map<string, ReturnType<typeof makeLocator>>();
  function makeLocator(selector: string) {
    const locator = {
      first: vi.fn(() => locator),
      isVisible: vi.fn(async () => {
        calls.push(`isVisible ${selector}`);
        return visible.has(selector);
      }),
      fill: vi.fn(async (value: string) => void calls.push(`fill ${selector}=${value}`)),
      // `element.click()` run in the page: no mouse, so nothing on top of the element can take it.
      evaluate: vi.fn(async (fn: (element: unknown) => unknown) => {
        calls.push(`domClick ${selector}`);
        if (selector === '#private' && challengeOnPrivate) {
          currentUrl = CHALLENGE_URL;
          throw new Error('Timeout 30000ms exceeded.');
        }
        fn({ click: () => {} });
      }),
      click: vi.fn(async () => {
        calls.push(`click ${selector}`);
        if (selector === SUBMIT) {
          clicked.resolve();
          if (clickError) {
            throw clickError;
          }
        }
      }),
      waitFor: untrackedFn(async (_options?: unknown): Promise<void> => {
        if (selector === INVALID_DETAILS) {
          return loginWaiter('invalid-details');
        }
        if (selector === LOGIN_ERROR) {
          return loginWaiter('login-error');
        }
        calls.push(`waitFor ${selector}`);
        if (selector === PERSONAL_AREA && challengesLeft > 0) {
          challengesLeft--;
          currentUrl = viaErrorPage ? ERROR_PAGE_URL : CHALLENGE_URL;
          throw new Error('Timeout 30000ms exceeded.');
        }
      }),
    };
    return locator;
  }

  const page = {
    goto: vi.fn(async (url: string, _options: unknown) => {
      calls.push(`goto ${url}`);
      currentUrl = url;
      return gotoStatus === null ? null : { status: () => gotoStatus };
    }),
    url: vi.fn(() => currentUrl),
    locator: vi.fn((selector: string) => {
      if (!locators.has(selector)) {
        locators.set(selector, makeLocator(selector));
      }
      return locators.get(selector)!;
    }),
    addLocatorHandler: vi.fn(async (locator: unknown, _handler: unknown) => {
      const selector = [...locators].find(([, candidate]) => candidate === locator)?.[0];
      calls.push(`addLocatorHandler ${selector}`);
    }),
    waitForURL: untrackedFn(async (matcher: (url: URL) => boolean, _options: unknown) => {
      if (currentUrl === ERROR_PAGE_URL) {
        // Waiting for a CAPTCHA already on its way from the error page.
        calls.push('wait for the CAPTCHA to arrive');
        if (!matcher(new URL(CHALLENGE_URL)) || matcher(new URL(ERROR_PAGE_URL))) {
          throw new Error('the matcher does not tell the CAPTCHA page from the error page');
        }
        if (viaErrorPage === 'stays') throw new Error('Timeout 10000ms exceeded.');
        currentUrl = CHALLENGE_URL;
        return;
      }
      if (currentUrl === CHALLENGE_URL) {
        // Waiting for the person: the matcher must tell the CAPTCHA page from the site root.
        calls.push('wait for the CAPTCHA to be solved');
        if (matcher(new URL(CHALLENGE_URL)) || !matcher(new URL(SITE_ROOT))) {
          throw new Error('the matcher does not tell the CAPTCHA page from the site');
        }
        if (challenge === 'unsolved') throw new Error('Timeout 300000ms exceeded.');
        currentUrl = SITE_ROOT;
        return;
      }
      urlMatcher = matcher;
      return loginWaiter('redirect');
    }),
    waitForLoadState: vi.fn(async (state: string, _options: unknown) => {
      calls.push(`waitForLoadState ${state}`);
      if (urlAfterLoad) {
        currentUrl = urlAfterLoad;
      }
    }),
    evaluate: vi.fn(async (_fn: unknown, url: string): Promise<unknown> => {
      calls.push(`fetch ${url.replace(API, '')}`);
      if (url.includes('getCategories')) {
        return inPageResponse(categoriesResponse);
      }
      const date = /"date":"(\d{4}-\d{2}-\d{2})"/.exec(url)?.[1] ?? '';
      const transactions = transactionsByMonth(date);
      return inPageResponse(transactionsResponse(transactions));
    }),
  };
  return {
    page: page as unknown as Page,
    mock: page,
    locator: (selector: string) => page.locator(selector),
    calls,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'debug').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('max: login flow', () => {
  it('opens the login page, opens the form, fills it, then starts the waiters and clicks submit, then settles', async () => {
    const { page, calls } = fakePage();

    await max(page, credentials);

    expect(calls).toEqual([
      `goto ${LOGIN_URL}`,
      'addLocatorHandler #closePopup',
      `waitFor ${PERSONAL_AREA}`,
      // The menu is opened with DOM clicks, each once its link is visible.
      `waitFor ${PERSONAL_AREA}`,
      `domClick ${PERSONAL_AREA}`,
      'waitFor #private',
      'domClick #private',
      'waitFor #login-password-link',
      'domClick #login-password-link',
      `waitFor ${LOGIN_FORM}`,
      'fill #user-name=user',
      'fill #password=secret',
      // The waiters start before the click, so a fast response cannot be missed.
      'start redirect',
      'start invalid-details',
      'start login-error',
      `click ${SUBMIT}`,
      'waitForLoadState load',
    ]);
  });

  it('opens the login menu with element.click(), never the mouse, which what lies on top could take', async () => {
    const { page, locator } = fakePage();

    await max(page, credentials);

    for (const selector of [PERSONAL_AREA, '#private', '#login-password-link']) {
      expect(locator(selector).click).not.toHaveBeenCalled();
      expect(locator(selector).evaluate).toHaveBeenCalledWith(expect.any(Function), undefined, {
        timeout: 30_000,
      });
    }
  });

  it('navigates until domcontentloaded', async () => {
    const { page, mock } = fakePage();

    await max(page, credentials);

    expect(mock.goto).toHaveBeenCalledWith(LOGIN_URL, { waitUntil: 'domcontentloaded' });
  });

  it('registers a handler that closes the site popup, before the form is opened', async () => {
    const { page, mock, calls, locator } = fakePage();

    await max(page, credentials);

    expect(mock.addLocatorHandler).toHaveBeenCalledTimes(1);
    expect(calls.indexOf('addLocatorHandler #closePopup')).toBeLessThan(
      calls.indexOf(`domClick ${PERSONAL_AREA}`),
    );
    const [popup, handler] = mock.addLocatorHandler.mock.calls[0]!;
    expect(popup).toBe(locator('#closePopup'));

    // Playwright calls the handler with the popup whenever it shows up.
    await (handler as (popup: unknown) => Promise<void>)(popup);
    expect(locator('#closePopup').click).toHaveBeenCalledWith({ timeout: 30_000 });
  });

  it('never clicks the popup itself: only the handler does', async () => {
    const { page, calls } = fakePage();

    await max(page, credentials);

    expect(calls).not.toContain('click #closePopup');
    expect(calls).not.toContain('isVisible #closePopup');
  });

  it('waits with finite timeouts', async () => {
    const { page, mock, locator } = fakePage();

    await max(page, credentials);

    expect(locator(PERSONAL_AREA).waitFor.recorder).toHaveBeenCalledWith({
      state: 'visible',
      timeout: 30_000,
    });
    expect(locator(LOGIN_FORM).waitFor.recorder).toHaveBeenCalledWith({
      state: 'visible',
      timeout: 30_000,
    });
    for (const selector of [PERSONAL_AREA, '#private', '#login-password-link']) {
      expect(locator(selector).waitFor.recorder).toHaveBeenCalledWith({
        state: 'visible',
        timeout: 30_000,
      });
      expect(locator(selector).evaluate).toHaveBeenCalledWith(expect.any(Function), undefined, {
        timeout: 30_000,
      });
    }
    expect(locator(SUBMIT).click).toHaveBeenCalledWith({ timeout: 30_000 });
    expect(locator('#user-name').fill).toHaveBeenCalledWith('user', { timeout: 30_000 });
    expect(locator('#password').fill).toHaveBeenCalledWith('secret', { timeout: 30_000 });
    // 'commit': a slow `load` must not fail a login that has reached its final URL.
    expect(mock.waitForURL.recorder).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 20_000,
      waitUntil: 'commit',
    });
    for (const selector of [INVALID_DETAILS, LOGIN_ERROR]) {
      expect(locator(selector).waitFor.recorder).toHaveBeenCalledWith({
        state: 'visible',
        timeout: 20_000,
      });
    }
    expect(mock.waitForLoadState).toHaveBeenCalledWith('load', { timeout: 15_000 });
    // Not `networkidle`: the original never waited for it.
    expect(mock.waitForLoadState).not.toHaveBeenCalledWith('networkidle', expect.anything());
  });

  it('takes the first match of every selector', async () => {
    const { page, locator } = fakePage();

    await max(page, credentials);

    for (const selector of [
      '#closePopup',
      PERSONAL_AREA,
      '#private',
      '#login-password-link',
      LOGIN_FORM,
      '#user-name',
      '#password',
      SUBMIT,
      INVALID_DETAILS,
      LOGIN_ERROR,
    ]) {
      expect(locator(selector).first).toHaveBeenCalled();
    }
  });

  it('recognises only the dashboard and the renew-password page as final URLs, ignoring case', async () => {
    const { page, mock } = fakePage();

    await max(page, credentials);

    const isFinal = mock.waitForURL.recorder.mock.calls[0]![0];
    expect(isFinal(new URL(SUCCESS_URL))).toBe(true);
    expect(isFinal(new URL(PASSWORD_EXPIRED_URL))).toBe(true);
    expect(isFinal(new URL(SUCCESS_URL.toUpperCase()))).toBe(true);
    expect(isFinal(new URL(LOGIN_URL))).toBe(false);
    expect(isFinal(new URL('https://www.max.co.il/'))).toBe(false);
    // Same page: a trailing slash, a query and a hash do not matter.
    expect(isFinal(new URL(`${SUCCESS_URL}/`))).toBe(true);
    expect(isFinal(new URL(`${SUCCESS_URL}?next=1#top`))).toBe(true);
    expect(isFinal(new URL(`${PASSWORD_EXPIRED_URL}/?next=1`))).toBe(true);
    expect(isFinal(new URL(`${SUCCESS_URL}/other`))).toBe(false);
  });

  it('logs one debug line, and carries on, when the dashboard never finishes loading', async () => {
    const { page, mock } = fakePage();
    mock.waitForLoadState.mockRejectedValueOnce(new Error('Timeout 15000ms exceeded'));

    await expect(max(page, credentials)).resolves.toBeDefined();

    expect(console.debug).toHaveBeenCalledWith(expect.stringContaining('finish loading'));
  });

  it('accepts a navigation that returns no response (same url, hash change)', async () => {
    const { page } = fakePage({ gotoStatus: null });

    await expect(max(page, credentials)).resolves.toBeDefined();
  });

  it('fails when the login page does not answer with 200, before the form is touched', async () => {
    const { page, mock } = fakePage({ gotoStatus: 503 });

    await expect(max(page, credentials)).rejects.toThrow(
      `Error while trying to navigate to url ${LOGIN_URL}`,
    );
    expect(mock.locator).not.toHaveBeenCalled();
  });

  it('lets a navigation failure through, before the form is touched', async () => {
    const { page, mock } = fakePage();
    mock.goto.mockRejectedValueOnce(new Error('net::ERR_CONNECTION_RESET'));

    await expect(max(page, credentials)).rejects.toThrow('net::ERR_CONNECTION_RESET');
    expect(mock.locator).not.toHaveBeenCalled();
  });

  it('lets a missing element through as the raw timeout, before anything is filled', async () => {
    const { page, locator } = fakePage();
    locator('#private').evaluate.mockRejectedValueOnce(new Error('Timeout 30000ms exceeded.'));

    await expect(max(page, credentials)).rejects.toThrow(/^Timeout 30000ms exceeded\.$/);
    expect(locator('#user-name').fill).not.toHaveBeenCalled();
  });

  it('lets a missing submit button through as the raw timeout, not as a login error', async () => {
    const { page, locator } = fakePage();
    locator(SUBMIT).click.mockRejectedValueOnce(new Error('Timeout 30000ms exceeded.'));

    await expect(max(page, credentials)).rejects.toThrow(/^Timeout 30000ms exceeded\.$/);
  });

  it('fails without credentials', async () => {
    const { page, mock } = fakePage();

    await expect(max(page, undefined as never)).rejects.toThrow('missing credentials or page');
    expect(mock.goto).not.toHaveBeenCalled();
  });
});

describe('max: login errors', () => {
  it('fails with INVALID_PASSWORD when the wrong-details popup shows, before any data call', async () => {
    const { page, mock } = fakePage({ outcome: 'invalid-details' });

    await expect(max(page, credentials)).rejects.toThrow(
      /^Login failed with INVALID_PASSWORD error$/,
    );
    expect(mock.evaluate).not.toHaveBeenCalled();
    expect(mock.waitForLoadState).not.toHaveBeenCalled();
  });

  it('fails with UNKNOWN_ERROR when the login-error popup shows', async () => {
    const { page } = fakePage({ outcome: 'login-error' });

    await expect(max(page, credentials)).rejects.toThrow(
      /^Login failed with UNKNOWN_ERROR error$/,
    );
  });

  it('fails with "Change password" when the login ends on the renew-password page', async () => {
    const { page, mock } = fakePage({ finalUrl: PASSWORD_EXPIRED_URL });

    await expect(max(page, credentials)).rejects.toThrow(/^Change password$/);
    expect(mock.evaluate).not.toHaveBeenCalled();
  });

  it('fails with "Change password" when the site sends the signed-in user there while the dashboard loads', async () => {
    const { page, mock } = fakePage({ urlAfterLoad: PASSWORD_EXPIRED_URL });

    await expect(max(page, credentials)).rejects.toThrow(/^Change password$/);
    expect(mock.evaluate).not.toHaveBeenCalled();
  });

  it('reads the page state, not the race: both popups visible is a wrong-details failure whoever won', async () => {
    const { page } = fakePage({ outcome: 'login-error', alsoVisible: [INVALID_DETAILS] });

    await expect(max(page, credentials)).rejects.toThrow(
      /^Login failed with INVALID_PASSWORD error$/,
    );
  });

  it('fails with UNKNOWN_ERROR, keeping the timeout as the cause, when the page moved to an unexpected URL', async () => {
    // The fake's `waitForURL` applies the matcher, so this goes through the real timeout path.
    const { page, mock } = fakePage({ finalUrl: 'https://www.max.co.il/somewhere-else' });

    const error = await max(page, credentials).catch((e: unknown) => e);

    expect((error as Error).message).toBe('Login failed with UNKNOWN_ERROR error');
    expect((((error as Error).cause as Error).cause as Error).message).toBe(
      'Timeout 20000ms exceeded.',
    );
    expect(mock.evaluate).not.toHaveBeenCalled();
  });

  it.each(['https://www.max.co.il', 'https://www.max.co.il/'])(
    'reports a timeout, not UNKNOWN_ERROR, when the page is back on the site root (%s)',
    async finalUrl => {
      const { page } = fakePage({ finalUrl });

      await expect(max(page, credentials)).rejects.toThrow(
        `waiting for redirect from ${LOGIN_URL}`,
      );
    },
  );

  it.each([`${SUCCESS_URL}?tab=1`, `${SUCCESS_URL}/overview`, `${SUCCESS_URL}/`])(
    'still succeeds when the URL becomes %s after the dashboard loads',
    async urlAfterLoad => {
      const { page } = fakePage({ urlAfterLoad });

      await expect(max(page, credentials)).resolves.toBeDefined();
    },
  );

  it('wraps a login failure: logs it and rethrows a new error keeping the original as the cause', async () => {
    const { page } = fakePage({ outcome: 'invalid-details' });

    const error = await max(page, credentials).catch((e: unknown) => e);

    expect((error as Error).message).toBe('Login failed with INVALID_PASSWORD error');
    expect(((error as Error).cause as Error).message).toBe(
      'Login failed with INVALID_PASSWORD error',
    );
    expect(console.error).toHaveBeenCalledWith(expect.any(Error));
  });

  it('wraps a login timeout as "waiting for redirect from <url>", keeping the timeout as the cause', async () => {
    const { page, mock } = fakePage({ outcome: 'timeout' });

    const error = await max(page, credentials).catch((e: unknown) => e);

    expect((error as Error).message).toBe(`waiting for redirect from ${LOGIN_URL}`);
    // Playwright's timeout is the cause of the login error, which `max` wraps once more.
    const loginError = (error as Error).cause as Error;
    expect(loginError.message).toBe(`waiting for redirect from ${LOGIN_URL}`);
    expect((loginError.cause as Error).message).toBe('Timeout 20000ms exceeded.');
    expect(mock.evaluate).not.toHaveBeenCalled();
  });
});

describe('max: bot-protection CAPTCHA', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
  });

  it('fails at once, saying what to do, in a headless browser', async () => {
    const { page, mock, calls } = fakePage({ challenge: 'solved' });

    await expect(max(page, credentials)).rejects.toThrow(
      /bot protection is blocking the login page.*"Show browser"/,
    );

    expect(mock.waitForURL.recorder).not.toHaveBeenCalled();
    expect(calls.some(call => call.startsWith('fill'))).toBe(false);
  });

  it('waits for a person to solve it in a browser with a window, then reopens the welcome page and logs in', async () => {
    const { page, mock, calls } = fakePage({ challenge: 'solved' });

    await max(page, credentials, { headless: false });

    expect(calls.slice(0, 6)).toEqual([
      `goto ${LOGIN_URL}`,
      'addLocatorHandler #closePopup',
      `waitFor ${PERSONAL_AREA}`,
      'wait for the CAPTCHA to be solved',
      `goto ${LOGIN_URL}`,
      `waitFor ${PERSONAL_AREA}`,
    ]);
    expect(mock.waitForURL.recorder.mock.calls[0]![1]).toEqual({ timeout: 5 * 60_000 });
    expect(calls).toContain(`click ${SUBMIT}`);
    expect(console.info).toHaveBeenCalledWith(expect.stringContaining('solve it in the browser'));
  });

  it('names the CAPTCHA, not the step it interrupted, when it shows part-way through the login', async () => {
    const { page } = fakePage({ challengeOnPrivate: true });

    await expect(max(page, credentials)).rejects.toThrow(
      "Max's bot protection showed a CAPTCHA part-way through the login. Try again later.",
    );
  });

  it('recognises the CAPTCHA still on its way from the error page, in a headless browser', async () => {
    const { page, calls } = fakePage({ challenge: 'solved', viaErrorPage: 'leads-to-captcha' });

    await expect(max(page, credentials)).rejects.toThrow(
      /bot protection is blocking the login page.*"Show browser"/,
    );
    expect(calls).toContain('wait for the CAPTCHA to arrive');
  });

  it('counts the error page as blocked even when no CAPTCHA follows, in a headless browser', async () => {
    const { page } = fakePage({ challenge: 'solved', viaErrorPage: 'stays' });

    await expect(max(page, credentials)).rejects.toThrow(/bot protection is blocking the login page/);
  });

  it('waits for the CAPTCHA to arrive from the error page, then for a person, with a window', async () => {
    const { page, calls } = fakePage({ challenge: 'solved', viaErrorPage: 'leads-to-captcha' });

    await max(page, credentials, { headless: false });

    expect(calls.slice(2, 7)).toEqual([
      `waitFor ${PERSONAL_AREA}`,
      'wait for the CAPTCHA to arrive',
      'wait for the CAPTCHA to be solved',
      `goto ${LOGIN_URL}`,
      `waitFor ${PERSONAL_AREA}`,
    ]);
    expect(calls).toContain(`click ${SUBMIT}`);
  });

  it('says so when the error page leads to no CAPTCHA, with a window', async () => {
    const { page } = fakePage({ challenge: 'solved', viaErrorPage: 'stays' });

    await expect(max(page, credentials, { headless: false })).rejects.toThrow(
      "Max's bot protection sent the browser to the site's error page instead of the login page. Try again later.",
    );
  });

  it('fails when nobody solves it in time', async () => {
    const { page, calls } = fakePage({ challenge: 'unsolved' });

    await expect(max(page, credentials, { headless: false })).rejects.toThrow(
      "Max's CAPTCHA was not solved within 5 minutes.",
    );

    expect(calls.some(call => call.startsWith('fill'))).toBe(false);
  });

  it('gives up when the CAPTCHA shows again after it was solved', async () => {
    const { page, calls } = fakePage({ challenge: 'again' });

    await expect(max(page, credentials, { headless: false })).rejects.toThrow(
      /showed its CAPTCHA again after it was solved/,
    );

    expect(calls.filter(call => call === 'wait for the CAPTCHA to be solved')).toHaveLength(1);
  });
});

describe('max: losing login waiters', () => {
  // The waiters that lose the race reject when the page goes away. They are `untrackedFn`s, so a
  // loser that `max` does not handle is a real unhandled rejection, which the tracker reports.
  it.each(['redirect', 'invalid-details', 'login-error'] as const)(
    'leaves no unhandled rejection when %s wins and the others fail afterwards',
    async outcome => {
      const unhandled = trackUnhandledRejections();
      const { page, mock, locator } = fakePage({ outcome });

      await max(page, credentials).catch(() => {});

      // All three waiters started, and the losers do reject: after the winner has settled.
      expect(mock.waitForURL.recorder).toHaveBeenCalledTimes(1);
      expect(locator(INVALID_DETAILS).waitFor.recorder).toHaveBeenCalledTimes(1);
      expect(locator(LOGIN_ERROR).waitFor.recorder).toHaveBeenCalledTimes(1);
      await unhandled.expectNone();
    },
  );

  it('leaves no unhandled rejection when the click fails and every waiter fails after it', async () => {
    const unhandled = trackUnhandledRejections();
    const { page } = fakePage({ clickError: new Error('Timeout 30000ms exceeded.') });

    await expect(max(page, credentials)).rejects.toThrow(/^Timeout 30000ms exceeded\.$/);

    await unhandled.expectNone();
  });

  it('leaves no unhandled rejection when every waiter times out', async () => {
    const unhandled = trackUnhandledRejections();
    const { page } = fakePage({ outcome: 'timeout' });

    await max(page, credentials).catch(() => {});

    await unhandled.expectNone();
  });
});

describe('max: data calls', () => {
  const monthStart = (offset: number) => startOfMonth(addMonths(new Date(), offset));
  const monthKey = (offset: number) => `${format(monthStart(offset), 'yyyy-MM')}-01`;

  it('loads the categories first, then one transactions call per month, through the page', async () => {
    const { page, calls } = fakePage();
    const scraper = await max(page, credentials, {
      startDate: monthStart(-1),
      futureMonthsToScrape: 1,
    });
    calls.length = 0;

    await scraper.getTransactions();

    expect(calls).toHaveLength(3);
    expect(calls[0]).toBe('fetch /api/contents/getCategories');
    expect(calls.slice(1).sort()).toEqual(
      [monthKey(-1), monthKey(0)].map(
        date =>
          `fetch /api/registered/transactionDetails/getTransactionsAndGraphs?filterData={"userIndex":-1,"cardIndex":-1,"monthView":true,"date":"${date}","dates":{"startDate":"0","endDate":"0"},"bankAccount":{"bankAccountIndex":-1,"cards":null}}&firstCallCardIndex=-1`,
      ),
    );
  });

  it('passes the url as the single evaluate argument', async () => {
    const { page, mock } = fakePage();
    const scraper = await max(page, credentials, {
      startDate: monthStart(0),
      futureMonthsToScrape: 1,
    });

    await scraper.getTransactions();

    expect(mock.evaluate).toHaveBeenCalledTimes(2);
    for (const args of mock.evaluate.mock.calls) {
      expect(args).toHaveLength(2);
      expect(args[1]).toEqual(expect.stringContaining(API));
    }
  });

  it.each([
    { futureMonthsToScrape: null, months: 3, label: 'two future months by default' },
    { futureMonthsToScrape: 0, months: 1, label: 'no future months' },
    { futureMonthsToScrape: 4, months: 5, label: 'four future months' },
  ])(
    'fetches from startDate to now plus $label',
    async ({ futureMonthsToScrape, months }) => {
      const { page, mock } = fakePage();
      const scraper = await max(page, credentials, {
        startDate: monthStart(-1),
        ...(futureMonthsToScrape === null ? {} : { futureMonthsToScrape }),
      });

      await scraper.getTransactions();

      // the categories call and one call per month
      expect(mock.evaluate).toHaveBeenCalledTimes(1 + months);
    },
  );

  it('never reaches back more than three years before today', async () => {
    const { page, mock } = fakePage();
    const scraper = await max(page, credentials, {
      startDate: new Date(2000, 0, 1),
      futureMonthsToScrape: 0,
    });

    await scraper.getTransactions();

    // 36 months back, the current month excluded because it is the (exclusive) last month
    expect(mock.evaluate).toHaveBeenCalledTimes(1 + 36);
  });

  it('groups the transactions by card, sorts them by date and shifts installments', async () => {
    const { page } = fakePage({
      transactionsByMonth: date =>
        date === monthKey(0)
          ? [
              transaction({ uid: 'b', shortCardNumber: '1111', purchaseDate: '2024-03-10T00:00:00' }),
              transaction({ uid: 'a', shortCardNumber: '1111', purchaseDate: '2024-02-10T00:00:00' }),
              transaction({
                uid: 'i',
                shortCardNumber: '2222',
                planName: 'תשלומים',
                planTypeId: 2,
                comments: 'תשלום 3 מתוך 12',
                purchaseDate: '2024-01-15T00:00:00',
              }),
              // A summary row has no plan: it is not a transaction.
              transaction({ uid: 'summary', planName: '', shortCardNumber: '3333' }),
            ]
          : [],
    });
    const scraper = await max(page, credentials, {
      startDate: monthStart(0),
      futureMonthsToScrape: 1,
    });

    const accounts = await scraper.getTransactions();

    expect(accounts.map(account => account.accountNumber).sort()).toEqual(['1111', '2222']);
    const byCard = Object.fromEntries(accounts.map(account => [account.accountNumber, account.txns]));
    expect(byCard['1111']!.map(txn => txn.uid)).toEqual(['a', 'b']);
    // The third installment lands two months after the first.
    expect(new Date(byCard['2222']![0]!.purchaseDate).getMonth()).toBe(2);
  });

  it('returns no accounts when the API has no result', async () => {
    const { page } = fakePage({ transactionsByMonth: () => null });
    const scraper = await max(page, credentials, {
      startDate: monthStart(0),
      futureMonthsToScrape: 1,
    });

    await expect(scraper.getTransactions()).resolves.toEqual([]);
  });

  it('fails when the categories response does not match the schema, before any month is fetched', async () => {
    const { page, mock } = fakePage({ categoriesResponse: { nope: true } });
    const scraper = await max(page, credentials);

    await expect(scraper.getTransactions()).rejects.toThrow('Failed to parse response');
    expect(mock.evaluate).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalled();
  });

  it('fails when a transactions response does not match the schema', async () => {
    const { page, mock } = fakePage();
    const scraper = await max(page, credentials, {
      startDate: monthStart(0),
      futureMonthsToScrape: 1,
    });
    mock.evaluate.mockImplementation(async (_fn: unknown, url: string) =>
      inPageResponse(url.includes('getCategories') ? CATEGORIES_RESPONSE : { nope: true }),
    );

    await expect(scraper.getTransactions()).rejects.toThrow('Failed to parse response');
  });

  it('fails with the in-page fetch error, logged, when a call fails', async () => {
    const { page, mock } = fakePage();
    const scraper = await max(page, credentials);
    mock.evaluate.mockRejectedValueOnce(new Error(CLOSED));

    const error = await scraper.getTransactions().catch((e: unknown) => e);

    expect((error as Error).message).toBe(CLOSED);
    expect(((error as Error).cause as Error).message).toBe(CLOSED);
    expect(console.error).toHaveBeenCalled();
  });

  it('fails on a transaction of an unknown plan type', async () => {
    const { page } = fakePage({
      transactionsByMonth: () => [transaction({ planName: 'unheard of', planTypeId: 99 })],
    });
    const scraper = await max(page, credentials, {
      startDate: monthStart(0),
      futureMonthsToScrape: 1,
    });

    await expect(scraper.getTransactions()).rejects.toThrow('Unknown transaction type unheard of');
  });
});
