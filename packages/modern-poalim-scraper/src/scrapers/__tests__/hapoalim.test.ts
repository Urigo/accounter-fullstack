import type { Page } from 'playwright';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const readline = vi.hoisted(() => ({ createInterface: vi.fn() }));
vi.mock('node:readline/promises', () => readline);
vi.mock('../../utils/playwright-browser.js', () => ({
  openScraperTab: vi.fn(async (context: { newPage(): Promise<unknown> }) => context.newPage()),
}));

import { openScraperTab } from '../../utils/playwright-browser.js';
import { hapoalim } from '../hapoalim.js';

const BIZ = 'https://biz2.bankhapoalim.co.il';
const PERSONAL = 'https://login.bankhapoalim.co.il';
const BUSINESS_LOGIN_URL = `${BIZ}/ng-portals/auth/he/biz-login/authenticate`;
const PERSONAL_LOGIN_URL = `${PERSONAL}/ng-portals/auth/he/`;
const BIZ_HOME_URL = `${BIZ}/portalserver/HomePage`;
const EXPIRING_URL = `${BIZ}/ABOUTTOEXPIRE/START?flow=ABOUTTOEXPIRE&state=START&expiredDate=11122020`;
const OTP_INPUT = 'input[formcontrolname="code"]';
const credentials = { userCode: 'USER1', password: 'secret' };
const account = { bankNumber: 12, branchNumber: 345, accountNumber: 678901 };

const CLOSED = 'Target page, context or browser has been closed';

/** Lets the microtasks and timers queued so far run, so late rejections have a chance to surface. */
const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/** A promise settled from outside. */
function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(res => {
    resolve = res;
  });
  return { promise, resolve };
}

/** The selectors whose click or key press submits a form, so the page navigates. */
const SUBMITTING = new Set(['button.next', '.login-btn', '#linkToHomePage']);

const cookies = [{ name: 'XSRF-TOKEN', value: 'poalim-token', domain: '.bankhapoalim.co.il' }];

/**
 * A fake mytrade tab (a page of the same context). `goto` makes the SPA issue its first API call,
 * carrying the session headers, unless `emitSession` is false. `evaluate` stands in for the
 * in-page `fetch` and answers with `response`.
 */
function fakeTab({
  emitSession = true,
  gotoError = undefined as Error | undefined,
  evaluateError = undefined as Error | undefined,
  response = { Account: { Execution: [], PageState: null } } as unknown,
} = {}) {
  const listeners = { request: new Set<(request: unknown) => void>(), close: new Set<() => void>() };
  let url = 'about:blank';
  const tab = {
    on: vi.fn((event: 'request' | 'close', listener: (arg?: unknown) => void) => {
      listeners[event].add(listener);
      return tab;
    }),
    off: vi.fn((event: 'request' | 'close', listener: (arg?: unknown) => void) => {
      listeners[event].delete(listener);
      return tab;
    }),
    url: () => url,
    context: () => ({ cookies: async () => cookies }),
    goto: vi.fn(async (target: string, _options: unknown) => {
      url = target;
      if (gotoError) {
        throw gotoError;
      }
      if (emitSession) {
        for (const listener of [...listeners.request]) {
          listener({
            url: () => `${BIZ}/mytrade/api/v2/json2/account/view`,
            headers: () => ({ session: 'server-issued-key', csession: '0.602' }),
          });
        }
      }
      return null;
    }),
    evaluate: vi.fn(async (_fn: unknown, _arg: unknown) => {
      if (evaluateError) {
        throw evaluateError;
      }
      return response;
    }),
    close: vi.fn(async () => {
      for (const listener of [...listeners.close]) {
        listener();
      }
    }),
  };
  return tab;
}

/**
 * A fake Playwright page that records every call in order. Navigations are modelled like
 * Playwright's: `waitForURL` starts when called and settles once a submitting element is clicked
 * (see `SUBMITTING`), moving `url()` on to the next of `nextUrls`. When that click fails, the URL
 * wait rejects after the click did (one timer tick later), as Playwright's does when the page goes
 * away: vitest fails the run on an unhandled rejection, so a waiter nobody handles shows up as a
 * failure. `navigation: 'timeout'` makes the URL wait time out instead.
 *
 * `#linkToHomePage` is waited for as the outcome of Enter on the replace-password form, and
 * rejects after a failed key press the same way. `evaluate` runs the in-page function against a
 * stubbed `window` when it takes no argument (the REST context lookup) and otherwise stands in for
 * the in-page `fetch`. `pending()` is the number of waits that have started and not settled.
 * `mock.waitForURL` and `linkWaitFor` are spies on the two waits that can lose a race.
 */
function fakePage({
  restContexts = ['/ServerServices'] as unknown[],
  nextUrls = [BIZ_HOME_URL] as string[],
  navigation = 'ok' as 'ok' | 'timeout',
  clickError = undefined as { selector: string; error: Error } | undefined,
  pressError = undefined as Error | undefined,
  tabs = [fakeTab()] as ReturnType<typeof fakeTab>[],
  dataResponse = { accounts: [] } as unknown,
} = {}) {
  const calls: string[] = [];
  const urls = [...nextUrls];
  // `restContexts[n]` is what the page publishes while the n-th wait for it runs; a falsy one never
  // shows up, so that wait times out.
  let reads = 0;
  let publishedContext: unknown = null;
  let currentUrl = 'about:blank';
  let pendingCount = 0;
  const navs: ReturnType<typeof deferred<boolean | 'timeout'>>[] = [];
  const linkPressed = deferred<boolean>();
  // vitest attaches handlers to the promises its mocks return (to record `settledResults`), which
  // would hide an unhandled rejection. So the two waits that can lose a race are plain functions,
  // and these spies only record how they were called.
  const waitForURL = vi.fn<(predicate: unknown, options: unknown) => void>();
  const linkWaitFor = vi.fn<(options: unknown) => void>();

  const track = <T>(promise: Promise<T>) => {
    pendingCount += 1;
    return promise.finally(() => {
      pendingCount -= 1;
    });
  };

  const locators = new Map<string, ReturnType<typeof makeLocator>>();
  function makeLocator(selector: string) {
    const locator = {
      first: vi.fn(() => locator),
      isVisible: vi.fn(async () => false),
      pressSequentially: vi.fn(async (value: string, _options: unknown) => {
        calls.push(`type ${selector}=${value}`);
      }),
      click: vi.fn(async (_options: unknown) => {
        calls.push(`click ${selector}`);
        const failure = clickError?.selector === selector ? clickError.error : undefined;
        if (SUBMITTING.has(selector)) {
          navs.pop()?.resolve(failure ? false : navigation === 'timeout' ? 'timeout' : true);
        }
        if (failure) {
          throw failure;
        }
      }),
      press: vi.fn(async (key: string, _options: unknown) => {
        calls.push(`press ${selector} ${key}`);
        linkPressed.resolve(!pressError);
        if (pressError) {
          throw pressError;
        }
      }),
      waitFor: (selector === '#linkToHomePage'
        ? (options: unknown) => {
            linkWaitFor(options);
            calls.push('start waitFor #linkToHomePage');
            return track(
              linkPressed.promise.then(async ok => {
                if (!ok) {
                  // Enter failed: reject after it did, as a waiter on a gone page does.
                  await flush();
                  throw new Error(CLOSED);
                }
              }),
            );
          }
        : vi.fn(async (_options: unknown): Promise<void> => {
            calls.push(`waitFor ${selector}`);
          })) as ReturnType<typeof vi.fn<(options: unknown) => Promise<void>>>,
    };
    return locator;
  }

  const page = {
    goto: vi.fn(async (url: string, _options: unknown) => {
      calls.push(`goto ${url}`);
      currentUrl = url;
      return null;
    }),
    url: () => currentUrl,
    locator: vi.fn((selector: string) => {
      if (!locators.has(selector)) {
        locators.set(selector, makeLocator(selector));
      }
      return locators.get(selector)!;
    }),
    waitForURL: (predicate: unknown, options: unknown) => {
      waitForURL(predicate, options);
      calls.push('start waitForURL');
      const nav = deferred<boolean | 'timeout'>();
      navs.push(nav);
      return track(
        nav.promise.then(async outcome => {
          if (outcome === true) {
            currentUrl = urls.shift() ?? currentUrl;
            return;
          }
          if (outcome === 'timeout') {
            throw new Error('Timeout 30000ms exceeded.');
          }
          // The click failed: reject after it did, as a waiter on a gone page does.
          await flush();
          throw new Error(CLOSED);
        }),
      );
    },
    waitForLoadState: vi.fn(async (state: string, _options: unknown) => {
      calls.push(`waitForLoadState ${state}`);
    }),
    waitForFunction: vi.fn(async (fn: () => unknown, _arg: unknown, _options: unknown) => {
      calls.push('waitForFunction restContext');
      // The context shows up while the wait runs, not before it.
      await flush();
      publishedContext = restContexts[reads++] ?? null;
      stubWindow();
      if (!fn()) {
        throw new Error('Timeout 15000ms exceeded.');
      }
    }),
    evaluate: vi.fn(async (fn: (arg?: unknown) => unknown, arg?: unknown) => {
      if (arg === undefined) {
        calls.push('evaluate restContext');
        stubWindow();
        return fn();
      }
      calls.push(`fetch ${typeof arg === 'string' ? arg : (arg as { url: string }).url}`);
      return dataResponse;
    }),
    context: () => context,
  };
  function stubWindow() {
    vi.stubGlobal('window', {
      bnhpApp: publishedContext ? { restContext: publishedContext } : {},
    });
  }
  const context = {
    newPage: vi.fn(async () => tabs.shift() ?? fakeTab()),
    cookies: vi.fn(async () => cookies),
  };

  return {
    page: page as unknown as Page,
    mock: { ...page, waitForURL },
    linkWaitFor,
    context,
    calls,
    pending: () => pendingCount,
    locator: (selector: string) => page.locator(selector),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'debug').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const business = { isBusiness: true };

describe('hapoalim: business login', () => {
  it('logs in, waits for the OTP screen, asks for the code, submits it, then settles and reads the REST context', async () => {
    const { page, calls, pending } = fakePage();
    let pendingDuringCallback = -1;
    const otpCallback = vi.fn(async () => {
      calls.push('otpCallback');
      pendingDuringCallback = pending();
      return '123456';
    });

    await hapoalim(page, credentials, { ...business, otpCallback });

    expect(calls).toEqual([
      `goto ${BUSINESS_LOGIN_URL}`,
      'waitFor .submit-btn',
      'type #user-code=USER1',
      'type #password=secret',
      'click .submit-btn',
      `waitFor ${OTP_INPUT}`,
      'otpCallback',
      `type ${OTP_INPUT}=123456`,
      // The URL wait starts before the click, so a fast response cannot be missed.
      'start waitForURL',
      'click button.next',
      'waitForLoadState load',
      'waitForFunction restContext',
      'evaluate restContext',
    ]);
    // The user's 5 minutes must not run against a pending Playwright timeout.
    expect(pendingDuringCallback).toBe(0);
  });

  it('submits once, with the button, and does not press Enter', async () => {
    const { page, locator } = fakePage();

    await hapoalim(page, credentials, { ...business, otpCallback: async () => '1' });

    expect(locator('button.next').click).toHaveBeenCalledTimes(1);
    expect(locator(OTP_INPUT).press).not.toHaveBeenCalled();
  });

  it('prompts on the terminal when there is no callback, and types the trimmed answer', async () => {
    const question = vi.fn(async () => '  654321 \n');
    const close = vi.fn();
    readline.createInterface.mockReturnValue({ question, close });
    Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
    try {
      const { page, calls } = fakePage();

      await hapoalim(page, credentials, business);

      expect(question).toHaveBeenCalledWith('Enter the code you got in SMS: ');
      expect(close).toHaveBeenCalled();
      expect(calls).toContain(`type ${OTP_INPUT}=654321`);
    } finally {
      Reflect.deleteProperty(process.stdin, 'isTTY');
    }
  });

  it('uses the callback instead of the prompt when there is one', async () => {
    const { page } = fakePage();

    await hapoalim(page, credentials, { ...business, otpCallback: async () => '111111' });

    expect(readline.createInterface).not.toHaveBeenCalled();
  });

  it('waits with finite timeouts: 60s for the first load, 30s per step, 15s for settling', async () => {
    const { page, mock, locator } = fakePage();

    await hapoalim(page, credentials, { ...business, otpCallback: async () => '1' });

    expect(mock.goto).toHaveBeenCalledWith(BUSINESS_LOGIN_URL, { timeout: 60_000 });
    for (const selector of ['.submit-btn', OTP_INPUT]) {
      expect(locator(selector).waitFor).toHaveBeenCalledWith({ state: 'visible', timeout: 30_000 });
    }
    expect(locator('#user-code').pressSequentially).toHaveBeenCalledWith('USER1', { timeout: 30_000 });
    expect(locator('#password').pressSequentially).toHaveBeenCalledWith('secret', { timeout: 30_000 });
    expect(locator(OTP_INPUT).pressSequentially).toHaveBeenCalledWith('1', { timeout: 30_000 });
    expect(locator('.submit-btn').click).toHaveBeenCalledWith({ timeout: 30_000 });
    expect(locator('button.next').click).toHaveBeenCalledWith({ timeout: 30_000 });
    // 'commit': a slow `load` must not fail a navigation that has reached its URL.
    expect(mock.waitForURL).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 30_000,
      waitUntil: 'commit',
    });
    expect(mock.waitForLoadState).toHaveBeenCalledWith('load', { timeout: 15_000 });
    expect(mock.waitForFunction).toHaveBeenCalledWith(expect.any(Function), undefined, {
      timeout: 15_000,
    });
  });

  it('does not wait for network idle, which a polling dashboard never reaches', async () => {
    const { page, mock } = fakePage();

    await hapoalim(page, credentials, { ...business, otpCallback: async () => '1' });

    expect(mock.waitForLoadState).not.toHaveBeenCalledWith('networkidle', expect.anything());
  });

  it('takes the first match of every selector', async () => {
    const { page, locator } = fakePage();

    await hapoalim(page, credentials, { ...business, otpCallback: async () => '1' });

    for (const selector of [
      '.submit-btn',
      '#user-code',
      '#password',
      OTP_INPUT,
      'button.next',
    ]) {
      expect(locator(selector).first).toHaveBeenCalled();
    }
  });

  it('treats any other URL as the outcome of the submit, and the same URL as not yet', async () => {
    const { page, mock } = fakePage();
    await hapoalim(page, credentials, { ...business, otpCallback: async () => '1' });

    const moved = mock.waitForURL.mock.calls[0]![0] as (url: URL) => boolean;
    expect(moved(new URL(BUSINESS_LOGIN_URL))).toBe(false);
    expect(moved(new URL(BIZ_HOME_URL))).toBe(true);
  });

  it('carries on, logging one debug line, when the page never finishes loading', async () => {
    const { page, mock } = fakePage();
    mock.waitForLoadState.mockRejectedValue(new Error('Timeout 15000ms exceeded'));

    await expect(
      hapoalim(page, credentials, { ...business, otpCallback: async () => '1' }),
    ).resolves.toBeDefined();

    expect(console.debug).toHaveBeenCalledWith(expect.stringContaining('finish loading'));
  });

  it('fails with the raw timeout when the OTP screen never shows, without asking for a code', async () => {
    const { page, locator } = fakePage();
    locator(OTP_INPUT).waitFor.mockRejectedValueOnce(new Error('Timeout 30000ms exceeded.'));
    const otpCallback = vi.fn(async () => '1');

    await expect(hapoalim(page, credentials, { ...business, otpCallback })).rejects.toThrow(
      'Timeout 30000ms exceeded.',
    );
    expect(otpCallback).not.toHaveBeenCalled();
  });

  it('fails when the callback fails, before the code is typed or anything is submitted', async () => {
    const { page, locator } = fakePage();
    const otpCallback = vi.fn(async (): Promise<string> => {
      throw new Error('OTP timed out');
    });

    await expect(hapoalim(page, credentials, { ...business, otpCallback })).rejects.toThrow(
      'OTP timed out',
    );
    expect(locator(OTP_INPUT).pressSequentially).not.toHaveBeenCalled();
    expect(locator('button.next').click).not.toHaveBeenCalled();
  });

  it('fails with the raw timeout when the code does not lead anywhere', async () => {
    const { page } = fakePage({ navigation: 'timeout' });

    await expect(
      hapoalim(page, credentials, { ...business, otpCallback: async () => '000000' }),
    ).rejects.toThrow('Timeout 30000ms exceeded.');
  });

  it('lets a navigation failure through, before the form is touched', async () => {
    const { page, mock } = fakePage();
    mock.goto.mockRejectedValueOnce(new Error('net::ERR_CONNECTION_RESET'));

    await expect(hapoalim(page, credentials, business)).rejects.toThrow(
      'net::ERR_CONNECTION_RESET',
    );
    expect(mock.locator).not.toHaveBeenCalled();
  });
});

describe('hapoalim: personal login', () => {
  it('fills the form, starts the URL wait before the click, then settles and reads the REST context', async () => {
    const { page, calls, mock } = fakePage();

    await hapoalim(page, credentials);

    expect(calls).toEqual([
      `goto ${PERSONAL_LOGIN_URL}`,
      'waitFor .login-btn',
      'type #userCode=USER1',
      'type #password=secret',
      'start waitForURL',
      'click .login-btn',
      'waitForLoadState load',
      'waitForFunction restContext',
      'evaluate restContext',
    ]);
    expect(mock.goto).toHaveBeenCalledWith(PERSONAL_LOGIN_URL, { timeout: 60_000 });
  });

  it('never asks for a code', async () => {
    const { page, locator } = fakePage();

    await hapoalim(page, credentials, { isBusiness: false, otpCallback: vi.fn() });

    expect(locator(OTP_INPUT).waitFor).not.toHaveBeenCalled();
    expect(readline.createInterface).not.toHaveBeenCalled();
  });

  it('waits with finite timeouts and takes the first match', async () => {
    const { page, mock, locator } = fakePage();

    await hapoalim(page, credentials);

    for (const selector of ['.login-btn', '#userCode', '#password']) {
      expect(locator(selector).first).toHaveBeenCalled();
    }
    expect(locator('.login-btn').waitFor).toHaveBeenCalledWith({ state: 'visible', timeout: 30_000 });
    expect(locator('#userCode').pressSequentially).toHaveBeenCalledWith('USER1', { timeout: 30_000 });
    expect(locator('.login-btn').click).toHaveBeenCalledWith({ timeout: 30_000 });
    expect(mock.waitForURL).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 30_000,
      waitUntil: 'commit',
    });
  });

  it('fails with the raw timeout on a wrong password (no navigation)', async () => {
    const { page } = fakePage({ navigation: 'timeout' });

    await expect(hapoalim(page, credentials)).rejects.toThrow('Timeout 30000ms exceeded.');
  });
});

describe('hapoalim: losing waiters', () => {
  // The URL wait that loses to a failing click rejects when the page goes away. Vitest fails the
  // run on an unhandled rejection, so these pass only if that rejection is handled.
  it('leaves no unhandled rejection when the business submit click fails', async () => {
    const { page } = fakePage({
      clickError: { selector: 'button.next', error: new Error('Timeout 30000ms exceeded.') },
    });

    await expect(
      hapoalim(page, credentials, { ...business, otpCallback: async () => '1' }),
    ).rejects.toThrow(/^Timeout 30000ms exceeded\.$/);
    await flush();
  });

  it('leaves no unhandled rejection when the personal submit click fails', async () => {
    const { page } = fakePage({
      clickError: { selector: '.login-btn', error: new Error('Timeout 30000ms exceeded.') },
    });

    await expect(hapoalim(page, credentials)).rejects.toThrow(/^Timeout 30000ms exceeded\.$/);
    await flush();
  });

  it('leaves no unhandled rejection when Enter fails on the replace-password form', async () => {
    const { page } = fakePage({
      restContexts: [null],
      nextUrls: [EXPIRING_URL],
      pressError: new Error('Timeout 30000ms exceeded.'),
    });

    await expect(
      hapoalim(page, credentials, { ...business, otpCallback: async () => 'x' }),
    ).rejects.toThrow(/^Timeout 30000ms exceeded\.$/);
    await flush();
  });
});

describe('hapoalim: password about to expire', () => {
  const run = (overrides: Parameters<typeof fakePage>[0] = {}) => {
    const fake = fakePage({
      restContexts: [null, '/NewContext'],
      nextUrls: [EXPIRING_URL, BIZ_HOME_URL],
      ...overrides,
    });
    const otpCallback = vi.fn(async () => {
      fake.calls.push(`otpCallback#${otpCallback.mock.calls.length}`);
      return otpCallback.mock.calls.length === 1 ? '123456' : 'NewPassw0rd';
    });
    return { ...fake, otpCallback };
  };

  it('takes the new password from the callback and replaces the old one', async () => {
    const { page, calls, otpCallback, pending } = run();
    let pendingDuringCallback = -1;
    otpCallback.mockImplementation(async () => {
      calls.push(`otpCallback#${otpCallback.mock.calls.length}`);
      pendingDuringCallback = pending();
      return otpCallback.mock.calls.length === 1 ? '123456' : 'NewPassw0rd';
    });

    const result = await hapoalim(page, credentials, { ...business, otpCallback });

    expect(result).not.toBe('Unknown Error');
    expect(calls.slice(calls.indexOf('evaluate restContext'))).toEqual([
      'evaluate restContext',
      'waitFor #buttonAction',
      'otpCallback#2',
      'type [name="oldpassword"]=secret',
      'type [name="newpassword"]=NewPassw0rd',
      'type [name="newpassword2"]=NewPassw0rd',
      // The outcome (the link) is waited for before Enter is pressed.
      'start waitFor #linkToHomePage',
      'press [name="newpassword2"] Enter',
      'start waitForURL',
      'click #linkToHomePage',
      'waitForLoadState load',
      // The context is read again from the page the password change led to.
      'waitForFunction restContext',
      'evaluate restContext',
    ]);
    expect(pendingDuringCallback).toBe(0);
  });

  it('calls the API under the NEW REST context after the password change', async () => {
    const { page, mock, otpCallback } = run();
    const scraper = await hapoalim(page, credentials, { ...business, otpCallback });
    if (scraper === 'Unknown Error') throw new Error('unexpected');
    mock.evaluate.mockClear();

    await scraper.getAccountsData();

    expect(mock.evaluate.mock.calls[0]![1]).toBe(`${BIZ}/NewContext/general/accounts`);
  });

  it('returns "Unknown Error" when the page after the password change has no REST context either', async () => {
    const { page, otpCallback } = run({ restContexts: [null, null] });

    await expect(hapoalim(page, credentials, { ...business, otpCallback })).resolves.toBe(
      'Unknown Error',
    );
  });

  it('prompts for the code and then the new password when there is no callback', async () => {
    const question = vi
      .fn<(message: string) => Promise<string>>()
      .mockResolvedValueOnce('123456')
      .mockResolvedValueOnce(' NewPassw0rd ');
    readline.createInterface.mockReturnValue({ question, close: vi.fn() });
    Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
    try {
      const { page, calls } = run();

      await hapoalim(page, credentials, business);

      expect(question.mock.calls.map(([message]) => message)).toEqual([
        'Enter the code you got in SMS: ',
        'Enter your new wanted password: ',
      ]);
      expect(calls).toContain('type [name="newpassword"]=NewPassw0rd');
    } finally {
      Reflect.deleteProperty(process.stdin, 'isTTY');
    }
  });

  it('waits with finite timeouts and takes the first match', async () => {
    const { page, locator, otpCallback, linkWaitFor } = run();

    await hapoalim(page, credentials, { ...business, otpCallback });

    for (const selector of [
      '#buttonAction',
      '[name="oldpassword"]',
      '[name="newpassword"]',
      '[name="newpassword2"]',
      '#linkToHomePage',
    ]) {
      expect(locator(selector).first).toHaveBeenCalled();
    }
    expect(locator('#buttonAction').waitFor).toHaveBeenCalledWith({
      state: 'visible',
      timeout: 30_000,
    });
    expect(linkWaitFor).toHaveBeenCalledWith({ state: 'visible', timeout: 30_000 });
    expect(locator('[name="newpassword2"]').press).toHaveBeenCalledWith('Enter', {
      timeout: 30_000,
    });
    expect(locator('#linkToHomePage').click).toHaveBeenCalledWith({ timeout: 30_000 });
  });

  it('does not replace anything on a URL without ABOUTTOEXPIRE', async () => {
    const { page, locator } = run({ restContexts: [null], nextUrls: [BIZ_HOME_URL] });

    await expect(
      hapoalim(page, credentials, { ...business, otpCallback: async () => '1' }),
    ).resolves.toBe('Unknown Error');

    expect(locator('#buttonAction').waitFor).not.toHaveBeenCalled();
  });
});

describe('hapoalim: Unknown Error', () => {
  it('returns "Unknown Error" when there is no REST context and the URL is not a password expiry', async () => {
    const { page, locator } = fakePage({ restContexts: [null] });

    await expect(hapoalim(page, credentials)).resolves.toBe('Unknown Error');

    expect(locator('#buttonAction').first).not.toHaveBeenCalled();
  });

  it('logs one debug line, and does not fail on the timeout itself, when the context never shows up', async () => {
    const { page, mock } = fakePage({ restContexts: [null] });

    await expect(hapoalim(page, credentials)).resolves.toBe('Unknown Error');

    expect(mock.waitForFunction).toHaveBeenCalledTimes(1);
    expect(console.debug).toHaveBeenCalledWith(expect.stringContaining('REST context'));
  });

  it('returns "Unknown Error" for an empty REST context too', async () => {
    const { page } = fakePage({ restContexts: [''] });

    await expect(hapoalim(page, credentials)).resolves.toBe('Unknown Error');
  });
});

describe('hapoalim: REST context that appears late', () => {
  it('waits for it before reading, and uses it', async () => {
    // The page publishes the context only while the wait runs: a read before it would find none.
    const { page, mock, calls } = fakePage({ restContexts: ['/LateContext'] });

    const scraper = await hapoalim(page, credentials);

    expect(scraper).not.toBe('Unknown Error');
    expect(calls.indexOf('waitForFunction restContext')).toBeLessThan(
      calls.indexOf('evaluate restContext'),
    );
    if (scraper === 'Unknown Error') throw new Error('unexpected');
    mock.evaluate.mockClear();
    await scraper.getAccountsData();
    expect(mock.evaluate.mock.calls[0]![1]).toBe(`${PERSONAL}/LateContext/general/accounts`);
  });
});

describe('hapoalim: data calls', () => {
  it('calls the API under the REST context of the business host, with the url as the only evaluate argument', async () => {
    const { page, mock } = fakePage({ dataResponse: { accounts: [1] } });
    const scraper = await hapoalim(page, credentials, { ...business, otpCallback: async () => '1' });
    if (scraper === 'Unknown Error') throw new Error('unexpected');
    mock.evaluate.mockClear();

    await expect(scraper.getAccountsData()).resolves.toEqual({
      data: { accounts: [1] },
      isValid: null,
    });

    expect(mock.evaluate).toHaveBeenCalledTimes(1);
    expect(mock.evaluate.mock.calls[0]).toHaveLength(2);
    expect(mock.evaluate.mock.calls[0]![1]).toBe(`${BIZ}/ServerServices/general/accounts`);
  });

  it('uses the personal host for a personal login', async () => {
    const { page, mock } = fakePage({ nextUrls: [`${PERSONAL}/portalserver/HomePage`] });
    const scraper = await hapoalim(page, credentials);
    if (scraper === 'Unknown Error') throw new Error('unexpected');

    await scraper.getAccountsData();

    expect(mock.evaluate.mock.calls.at(-1)![1]).toBe(`${PERSONAL}/ServerServices/general/accounts`);
  });

  it('reads the XSRF cookie of the page context and sends the token with an ILS transactions call', async () => {
    const { page, mock, context } = fakePage();
    const scraper = await hapoalim(page, credentials, { ...business, otpCallback: async () => '1' });
    if (scraper === 'Unknown Error') throw new Error('unexpected');
    mock.evaluate.mockClear();

    await scraper.getILSTransactions(account);

    expect(context.cookies).toHaveBeenCalled();
    const arg = mock.evaluate.mock.calls[0]![1] as unknown as {
      url: string;
      extraHeaders: Record<string, string>;
    };
    expect(mock.evaluate.mock.calls[0]).toHaveLength(2);
    expect(arg.url).toContain('/current-account/transactions?accountId=12-345-678901');
    expect(arg.extraHeaders).toMatchObject({
      'X-XSRF-TOKEN': 'poalim-token',
      pageUuid: '/current-account/transactions',
    });
  });
});

describe('hapoalim: mytrade securities', () => {
  const login = async (fake: ReturnType<typeof fakePage>, options = {}) => {
    const scraper = await hapoalim(fake.page, credentials, {
      ...business,
      otpCallback: async () => '1',
      ...options,
    });
    if (scraper === 'Unknown Error') throw new Error('unexpected');
    return scraper;
  };

  it('opens the sibling tab from the context of the page, not the browser', async () => {
    const tab = fakeTab();
    const fake = fakePage({ tabs: [tab] });
    const scraper = await login(fake);

    await scraper.getSecuritiesInfo(account);

    expect(openScraperTab).toHaveBeenCalledWith(fake.context);
    expect(fake.context.newPage).toHaveBeenCalledTimes(1);
    // A fake page has no `browser()`: using it would have thrown.
    expect(fake.mock).not.toHaveProperty('browser');
  });

  it('loads the SPA from the site root up to DOMContentLoaded, within a finite time', async () => {
    const tab = fakeTab();
    const fake = fakePage({ tabs: [tab] });
    const scraper = await login(fake);

    await scraper.getSecuritiesInfo(account);

    expect(tab.goto).toHaveBeenCalledWith(`${BIZ}/mytrade/app`, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
  });

  it('captures the session off the SPA\'s request and uses it, with the XSRF token, from the tab', async () => {
    const tab = fakeTab({ response: { Account: {} } });
    const fake = fakePage({ tabs: [tab] });
    const scraper = await login(fake);
    fake.mock.evaluate.mockClear();

    await expect(scraper.getSecuritiesInfo(account)).resolves.toEqual({
      data: { Account: {} },
      isValid: null,
    });

    // The fetch runs in the tab, with one object argument, not in the main page.
    expect(fake.mock.evaluate).not.toHaveBeenCalled();
    expect(tab.evaluate).toHaveBeenCalledTimes(1);
    expect(tab.evaluate.mock.calls[0]).toHaveLength(2);
    expect(tab.evaluate.mock.calls[0]![1]).toEqual({
      url: expect.stringContaining(
        `${BIZ}/ServerServices/mytrade/api/v2/json2/account/view?account=345-678901&fields=`,
      ),
      method: 'POST',
      headers: {
        'X-XSRF-TOKEN': 'poalim-token',
        session: 'server-issued-key',
        csession: '0.602',
        'Content-Type': 'application/json; charset=utf-8',
      },
    });
  });

  it('closes the tab after success', async () => {
    const tab = fakeTab();
    const fake = fakePage({ tabs: [tab] });
    const scraper = await login(fake);

    await scraper.getSecuritiesInfo(account);

    expect(tab.close).toHaveBeenCalledTimes(1);
  });

  it('closes the tab, and rethrows, when the page load fails; the capture rejects with no unhandled rejection', async () => {
    const tab = fakeTab({ gotoError: new Error('net::ERR_CONNECTION_RESET'), emitSession: false });
    const fake = fakePage({ tabs: [tab] });
    const scraper = await login(fake);

    await expect(scraper.getSecuritiesInfo(account)).rejects.toThrow('net::ERR_CONNECTION_RESET');
    await flush();

    expect(tab.close).toHaveBeenCalledTimes(1);
    // The capture's listeners are gone: it was settled by the close, not left to its timer.
    expect(tab.on).toHaveBeenCalledWith('request', expect.any(Function));
    expect(tab.off).toHaveBeenCalledWith('request', expect.any(Function));
  });

  it('closes the tab, and fails, when the SPA never makes an API call', async () => {
    const tab = fakeTab({ emitSession: false });
    const fake = fakePage({ tabs: [tab] });
    const scraper = await login(fake);
    // After the login, whose fake waits use real timers.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    const result = scraper.getSecuritiesInfo(account);
    const failure = expect(result).rejects.toThrow(/Timed out waiting for the mytrade SPA/);
    await vi.advanceTimersByTimeAsync(30_000);
    await failure;

    expect(tab.close).toHaveBeenCalledTimes(1);
  });

  it('closes the tab, and rethrows, when the in-page fetch fails', async () => {
    const tab = fakeTab({ evaluateError: new Error('Failed to fetch') });
    const fake = fakePage({ tabs: [tab] });
    const scraper = await login(fake);

    await expect(scraper.getSecuritiesInfo(account)).rejects.toThrow('Failed to fetch');

    expect(tab.close).toHaveBeenCalledTimes(1);
  });

  it('opens one tab per page of executions, GETs each, and closes each', async () => {
    const first = fakeTab({
      response: { Account: { Execution: [], PageState: 'cursor+/=' } },
    });
    const second = fakeTab({ response: { Account: { Execution: [], PageState: null } } });
    const fake = fakePage({ tabs: [first, second] });
    const scraper = await login(fake);

    await scraper.getSecuritiesTransactions(account);

    expect(fake.context.newPage).toHaveBeenCalledTimes(2);
    expect(first.close).toHaveBeenCalledTimes(1);
    expect(second.close).toHaveBeenCalledTimes(1);
    for (const tab of [first, second]) {
      expect(tab.evaluate.mock.calls[0]![1]).toMatchObject({ method: 'GET' });
    }
    expect((second.evaluate.mock.calls[0]![1] as { url: string }).url).toContain(
      '&pageState=cursor%2B%2F%3D',
    );
  });
});
