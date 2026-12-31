import type { Page } from 'playwright';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ilsStatement, ilsTransaction } from '../../__tests__/helpers/ils-statement.js';
import { failedAnswer, inPageResponse, webPageAnswer } from '../../__tests__/helpers/in-page-response.js';
import { flush, trackUnhandledRejections, untrackedFn } from '../../__tests__/helpers/waiters.js';

const readline = vi.hoisted(() => ({ createInterface: vi.fn() }));
vi.mock('node:readline/promises', () => readline);
vi.mock('../../utils/playwright-browser.js', () => ({
  openScraperTab: vi.fn(async (context: { newPage(): Promise<unknown> }) => context.newPage()),
}));

import { openScraperTab } from '../../utils/playwright-browser.js';
import { MytradePageClosedError, MytradeSessionTimeoutError } from '../../utils/fetch.js';
import { hapoalim } from '../hapoalim.js';

const BIZ = 'https://biz2.bankhapoalim.co.il';
const PERSONAL = 'https://login.bankhapoalim.co.il';
const BUSINESS_LOGIN_URL = `${BIZ}/ng-portals/auth/he/biz-login/authenticate`;
const PERSONAL_LOGIN_URL = `${PERSONAL}/ng-portals/auth/he/`;
const BIZ_HOME_URL = `${BIZ}/portalserver/HomePage`;
const EXPIRING_URL = `${BIZ}/ABOUTTOEXPIRE/START?flow=ABOUTTOEXPIRE&state=START&expiredDate=11122020`;
const OTP_INPUT = 'input[formcontrolname="code"]';
/** The OTP dialog's button, while the code field is there: the fallback when it does not submit itself. */
const OTP_SUBMIT = `:has(${OTP_INPUT}) button.next`;
const credentials = { userCode: 'USER1', password: 'secret' };
const account = { bankNumber: 12, branchNumber: 345, accountNumber: 678901 };

const CLOSED = 'Target page, context or browser has been closed';

/** A promise settled from outside. */
function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(res => {
    resolve = res;
  });
  return { promise, resolve };
}

/** The selectors whose click or key press submits a form, so the page navigates. */
const SUBMITTING = new Set([OTP_SUBMIT, '.login-btn', '#linkToHomePage']);

const cookies = [{ name: 'XSRF-TOKEN', value: 'poalim-token', domain: '.bankhapoalim.co.il' }];

/**
 * A fake mytrade tab (a page of the same context). `goto` makes the SPA issue its first API call,
 * carrying the session headers, unless `emitSession` is false. `evaluate` stands in for the
 * in-page `fetch` and answers with `response`, or with what `respond` returns for the request's
 * URL when it is given. `closeAfterGoto` lets the page load reach DOMContentLoaded with no API call
 * and then closes the tab, as a browser that goes away during the SPA's boot does.
 */
function fakeTab({
  emitSession = true,
  closeAfterGoto = false,
  gotoError = undefined as Error | undefined,
  evaluateError = undefined as Error | undefined,
  response = { Account: { Execution: [], PageState: null } } as unknown,
  respond = undefined as ((url: string) => unknown) | undefined,
} = {}) {
  const listeners = { request: new Set<(request: unknown) => void>(), close: new Set<() => void>() };
  let url = 'about:blank';
  let closed = false;
  const closeNow = () => {
    closed = true;
    for (const listener of [...listeners.close]) {
      listener();
    }
  };
  const tab = {
    isClosed: () => closed,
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
      if (closeAfterGoto) {
        // After the load has resolved: only the session capture is still waiting.
        void Promise.resolve().then(closeNow);
        return null;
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
    evaluate: vi.fn(async (_fn: unknown, arg: unknown) => {
      if (evaluateError) {
        throw evaluateError;
      }
      return inPageResponse(respond ? respond((arg as { url: string }).url) : response);
    }),
    close: vi.fn(async () => {
      closeNow();
    }),
  };
  return tab;
}

/**
 * A fake Playwright page that records every call in order. Navigations are modelled like
 * Playwright's: `waitForURL` starts when called and settles once a submitting element is clicked
 * (see `SUBMITTING`), moving `url()` on to the next of `nextUrls`. When that click fails, the URL
 * wait rejects after the click did (one timer tick later), as Playwright's does when the page goes
 * away. `navigation: 'timeout'` makes the URL wait time out instead.
 *
 * The OTP form submits itself as the bank's does: typing the code settles the pending URL wait,
 * with no click. `otpAutoSubmit: false` turns that off, so only a click on its button does it, or
 * Enter in the code field with `otpEnterSubmits: true`.
 * `typeError` makes typing into a field fail; for the code field the URL wait then rejects after
 * it, like after a failed click.
 *
 * `#linkToHomePage` is waited for as the outcome of Enter on the replace-password form, and
 * rejects after a failed key press the same way. `evaluate` runs the in-page function against a
 * stubbed `window` when it takes no argument (the REST context lookup) and otherwise stands in for
 * the in-page `fetch`. `pending()` is the number of waits that have started and not settled.
 * `mock.waitForURL` and `linkWaitFor` are the two waits that can lose a race: `untrackedFn`s, not
 * `vi.fn`s (a spy marks the promises it returns as handled, which would hide a waiter the code
 * under test drops). Assert on their `recorder`.
 */
function fakePage({
  restContexts = ['/ServerServices'] as unknown[],
  nextUrls = [BIZ_HOME_URL] as string[],
  navigation = 'ok' as 'ok' | 'timeout',
  clickError = undefined as { selector: string; error: Error } | undefined,
  otpAutoSubmit = true,
  otpEnterSubmits = false,
  typeError = undefined as { selector: string; error: Error } | undefined,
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
  const track = <T>(promise: Promise<T>) => {
    pendingCount += 1;
    return promise.finally(() => {
      pendingCount -= 1;
    });
  };

  const waitForURL = untrackedFn((_predicate: unknown, _options: unknown) => {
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
  });
  const linkWaitFor = untrackedFn((_options: unknown) => {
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
  });

  const locators = new Map<string, ReturnType<typeof makeLocator>>();
  function makeLocator(selector: string) {
    const locator = {
      first: vi.fn(() => locator),
      isVisible: vi.fn(async () => false),
      pressSequentially: vi.fn(async (value: string, _options: unknown) => {
        calls.push(`type ${selector}=${value}`);
        const failure = typeError?.selector === selector ? typeError.error : undefined;
        if (selector === OTP_INPUT && (otpAutoSubmit || failure)) {
          navs.pop()?.resolve(failure ? false : navigation === 'timeout' ? 'timeout' : true);
        }
        if (failure) {
          throw failure;
        }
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
        if (selector === OTP_INPUT) {
          if (otpEnterSubmits) {
            navs.pop()?.resolve(navigation === 'timeout' ? 'timeout' : true);
          }
          return;
        }
        linkPressed.resolve(!pressError);
        if (pressError) {
          throw pressError;
        }
      }),
      waitFor: (selector === '#linkToHomePage'
        ? linkWaitFor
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
    isClosed: vi.fn(() => false),
    locator: vi.fn((selector: string) => {
      if (!locators.has(selector)) {
        locators.set(selector, makeLocator(selector));
      }
      return locators.get(selector)!;
    }),
    waitForURL,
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
      return inPageResponse(dataResponse);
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
      // The URL wait starts before the first digit: the form submits itself on the last one.
      'start waitForURL',
      `type ${OTP_INPUT}=123456`,
      'waitForLoadState load',
      'waitForFunction restContext',
      'evaluate restContext',
    ]);
    // The user's 5 minutes must not run against a pending Playwright timeout.
    expect(pendingDuringCallback).toBe(0);
  });

  it('lets the form submit itself: no click and no Enter', async () => {
    const { page, mock, locator } = fakePage();

    await hapoalim(page, credentials, { ...business, otpCallback: async () => '1' });

    // The button is disabled while the form submits and then gone, so a click would only hang.
    expect(mock.locator).not.toHaveBeenCalledWith(OTP_SUBMIT);
    expect(mock.locator).not.toHaveBeenCalledWith('button.next');
    expect(locator(OTP_INPUT).press).not.toHaveBeenCalled();
  });

  it('presses Enter in the code field when the form has not submitted itself after 1.5s', async () => {
    vi.useFakeTimers();
    const { page, calls, locator } = fakePage({ otpAutoSubmit: false, otpEnterSubmits: true });

    const login = hapoalim(page, credentials, { ...business, otpCallback: async () => '123456' });
    await vi.advanceTimersByTimeAsync(1499);
    expect(locator(OTP_INPUT).press).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(locator(OTP_INPUT).press).toHaveBeenCalledWith('Enter', { timeout: 30_000 });
    expect(locator(OTP_INPUT).first).toHaveBeenCalled();
    await vi.runAllTimersAsync();
    await expect(login).resolves.not.toBe('Unknown Error');

    // Enter was enough: the button is never clicked.
    expect(calls).not.toContain(`click ${OTP_SUBMIT}`);
    const at = (entry: string) => calls.indexOf(entry);
    expect(at('start waitForURL')).toBeLessThan(at(`type ${OTP_INPUT}=123456`));
    expect(at(`press ${OTP_INPUT} Enter`)).toBeLessThan(at('waitForLoadState load'));
    // The grace timers are cleared, not left behind.
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clicks the dialog\'s button when the form is still there 1.5s after Enter', async () => {
    vi.useFakeTimers();
    const { page, calls, locator } = fakePage({ otpAutoSubmit: false });

    const login = hapoalim(page, credentials, { ...business, otpCallback: async () => '123456' });
    await vi.advanceTimersByTimeAsync(1500);
    expect(locator(OTP_INPUT).press).toHaveBeenCalledWith('Enter', { timeout: 30_000 });
    await vi.advanceTimersByTimeAsync(1499);
    expect(locator(OTP_SUBMIT).click).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(locator(OTP_SUBMIT).click).toHaveBeenCalledWith({ timeout: 30_000 });
    expect(locator(OTP_SUBMIT).first).toHaveBeenCalled();
    await vi.runAllTimersAsync();
    await expect(login).resolves.not.toBe('Unknown Error');

    const at = (entry: string) => calls.indexOf(entry);
    expect(at(`press ${OTP_INPUT} Enter`)).toBeLessThan(at(`click ${OTP_SUBMIT}`));
    expect(at(`click ${OTP_SUBMIT}`)).toBeLessThan(at('waitForLoadState load'));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('carries on when the form submits itself while Enter still waits for the field', async () => {
    vi.useFakeTimers();
    const unhandled = trackUnhandledRejections();
    const fake = fakePage({ otpAutoSubmit: false });
    // The late auto-submit: the page moves on, then the key press, which never found the field
    // again, times out. An `untrackedFn`, so a rejection nobody handles is reported.
    const field = fake.locator(OTP_INPUT) as unknown as { press: unknown };
    field.press = untrackedFn(async (_key: string, _options: unknown) => {
      await fake.locator('.login-btn').click({}); // settles the pending URL wait
      await flush();
      throw new Error('Timeout 30000ms exceeded.');
    });

    const login = hapoalim(fake.page, credentials, { ...business, otpCallback: async () => '1' });
    await vi.runAllTimersAsync();

    await expect(login).resolves.not.toBe('Unknown Error');
    expect(fake.locator(OTP_SUBMIT).click).not.toHaveBeenCalled();
    vi.useRealTimers();
    await unhandled.expectNone();
  });

  it('carries on when the form submits itself while the fallback click still waits for the button', async () => {
    vi.useFakeTimers();
    const unhandled = trackUnhandledRejections();
    const fake = fakePage({ otpAutoSubmit: false });
    // The late auto-submit: the page moves on, then the click, which never found an enabled
    // button, times out. An `untrackedFn`, so a click rejection nobody handles is reported.
    const button = fake.locator(OTP_SUBMIT) as unknown as { click: unknown };
    button.click = untrackedFn(async (_options: unknown) => {
      fake.calls.push(`click ${OTP_SUBMIT}`);
      await fake.locator('.login-btn').click({}); // settles the pending URL wait
      await flush();
      throw new Error('Timeout 30000ms exceeded.');
    });

    const login = hapoalim(fake.page, credentials, { ...business, otpCallback: async () => '1' });
    await vi.runAllTimersAsync();

    await expect(login).resolves.not.toBe('Unknown Error');
    vi.useRealTimers();
    await unhandled.expectNone();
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
    // 'commit': a slow `load` must not fail a navigation that has reached its URL.
    expect(mock.waitForURL.recorder).toHaveBeenCalledWith(expect.any(Function), {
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
    ]) {
      expect(locator(selector).first).toHaveBeenCalled();
    }
  });

  it('treats any other URL as the outcome of the submit, and the same URL as not yet', async () => {
    const { page, mock } = fakePage();
    await hapoalim(page, credentials, { ...business, otpCallback: async () => '1' });

    const moved = mock.waitForURL.recorder.mock.calls[0]![0] as (url: URL) => boolean;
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
    expect(locator(OTP_SUBMIT).click).not.toHaveBeenCalled();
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
    expect(mock.waitForURL.recorder).toHaveBeenCalledWith(expect.any(Function), {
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
  // The URL wait that loses to a failing click rejects when the page goes away. The waits are
  // `untrackedFn`s, so a rejection `hapoalim` does not handle is reported by the tracker.
  it('leaves no unhandled rejection when the fallback OTP click fails', async () => {
    vi.useFakeTimers();
    const unhandled = trackUnhandledRejections();
    const { page } = fakePage({
      otpAutoSubmit: false,
      clickError: { selector: OTP_SUBMIT, error: new Error('Timeout 30000ms exceeded.') },
    });

    const login = hapoalim(page, credentials, { ...business, otpCallback: async () => '1' });
    // oxlint-disable-next-line vitest/valid-expect -- attached before the clock moves, awaited below
    const outcome = expect(login).rejects.toThrow(/^Timeout 30000ms exceeded\.$/);
    await vi.runAllTimersAsync();
    await outcome;
    vi.useRealTimers();
    await unhandled.expectNone();
  });

  it('leaves no unhandled rejection when typing the code fails', async () => {
    const unhandled = trackUnhandledRejections();
    const { page } = fakePage({
      typeError: { selector: OTP_INPUT, error: new Error('Timeout 30000ms exceeded.') },
    });

    await expect(
      hapoalim(page, credentials, { ...business, otpCallback: async () => '1' }),
    ).rejects.toThrow(/^Timeout 30000ms exceeded\.$/);
    await unhandled.expectNone();
  });

  it('leaves no unhandled rejection when the personal submit click fails', async () => {
    const unhandled = trackUnhandledRejections();
    const { page } = fakePage({
      clickError: { selector: '.login-btn', error: new Error('Timeout 30000ms exceeded.') },
    });

    await expect(hapoalim(page, credentials)).rejects.toThrow(/^Timeout 30000ms exceeded\.$/);
    await unhandled.expectNone();
  });

  it('leaves no unhandled rejection when Enter fails on the replace-password form', async () => {
    const unhandled = trackUnhandledRejections();
    const { page } = fakePage({
      restContexts: [null],
      nextUrls: [EXPIRING_URL],
      pressError: new Error('Timeout 30000ms exceeded.'),
    });

    await expect(
      hapoalim(page, credentials, { ...business, otpCallback: async () => 'x' }),
    ).rejects.toThrow(/^Timeout 30000ms exceeded\.$/);
    await unhandled.expectNone();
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
    expect(linkWaitFor.recorder).toHaveBeenCalledWith({ state: 'visible', timeout: 30_000 });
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

describe('hapoalim: two-tier REST getters', () => {
  const login = async (dataResponse: unknown) => {
    const { page } = fakePage({ dataResponse });
    const scraper = await hapoalim(page, credentials, {
      ...business,
      otpCallback: async () => '1',
      validateSchema: true,
    });
    if (scraper === 'Unknown Error') throw new Error('unexpected');
    return scraper;
  };

  it('returns no data for the unreachable error body of the ILS statement, describing it', async () => {
    const scraper = await login({ messageCode: 0, severity: 'E' });

    await expect(scraper.getILSTransactions(account)).resolves.toEqual({
      data: null,
      isValid: false,
      errors: ['Data seems unreachable. Is the account active?'],
    });
  });

  it('returns no data for the unreachable error body of the foreign statement, keeping its history note', async () => {
    const scraper = await login({ messageCode: 0, severity: 'E' });

    const result = await scraper.getForeignTransactions(account, false);

    expect(result).toMatchObject({
      data: null,
      isValid: false,
      errors: ['Data seems unreachable. Is the account active?'],
    });
  });

  it('returns no data and readable lines for an ILS statement the core cannot read', async () => {
    const scraper = await login({ transactions: 'none' });

    const result = await scraper.getILSTransactions(account);

    expect(result.data).toBeNull();
    expect(result.isValid).toBe(false);
    expect(result.errors).toContain(
      'transactions: Invalid input: expected array, received string',
    );
  });
  it('returns the unreachable error body of transfer orders and beneficiaries as no data', async () => {
    const scraper = await login({ messageCode: 0, severity: 'E' });
    const unreachable = {
      data: null,
      isValid: false,
      errors: ['Data seems unreachable. Is the account active?'],
    };

    await expect(scraper.getForeignTransferOrder(account, 101)).resolves.toEqual(unreachable);
    await expect(scraper.getForeignTransferBeneficiaries(account)).resolves.toEqual(unreachable);
  });

  it('still reports the unreachable error body when it comes with a failed status', async () => {
    const scraper = await login(failedAnswer(500, { messageCode: 0, severity: 'E' }));
    const unreachable = {
      data: null,
      isValid: false,
      errors: ['Data seems unreachable. Is the account active?'],
    };

    await expect(scraper.getILSTransactions(account)).resolves.toEqual(unreachable);
    await expect(scraper.getForeignTransferBeneficiaries(account)).resolves.toEqual(unreachable);
  });

  it('rejects any other failure, naming the request and its status', async () => {
    const failed = await login(failedAnswer(500, { message: 'Internal error' }));
    await expect(failed.getAccountsData()).rejects.toThrow(
      'GET /ServerServices/general/accounts failed with status 500',
    );
    await expect(failed.getILSTransactions(account)).rejects.toThrow(
      'POST /ServerServices/current-account/transactions failed with status 500',
    );

    const expired = await login(webPageAnswer());
    await expect(expired.getForeignTransactions(account, false)).rejects.toThrow(
      'the session may have expired',
    );
  });

  it('gives no data for the one transfer order the bank fails to show, so the others are kept', async () => {
    const scraper = await login(failedAnswer(500, { message: 'Internal error' }));

    await expect(scraper.getForeignTransferOrder(account, 101)).resolves.toEqual({
      data: null,
      isValid: false,
      errors: ['GET /ServerServices/foreign-trade/v3/orders/101 failed with status 500'],
    });
  });

  it('keeps the transfer orders already read when a later page fails', async () => {
    const { page, mock } = fakePage();
    const scraper = await hapoalim(page, credentials, {
      ...business,
      otpCallback: async () => '1',
    });
    if (scraper === 'Unknown Error') throw new Error('unexpected');
    const order = { orderNumber: 101 };
    mock.evaluate
      .mockResolvedValueOnce(
        inPageResponse({
          metadata: { links: { next: '/transfersStatus?offset=50&limit=50' } },
          transfersStatus: [order],
        }),
      )
      .mockResolvedValueOnce(inPageResponse(failedAnswer(500, { message: 'Internal error' })));

    const result = await scraper.getForeignTransferOrders(account);

    expect(result.data?.transfersStatus).toEqual([order]);
    expect(result.truncated).toContain('later orders were not fetched');
  });

  it('returns no data for a foreign statement with no content, saying so', async () => {
    const scraper = await login(null);

    const result = await scraper.getForeignTransactions(account, false);

    expect(result).toMatchObject({
      data: null,
      isValid: false,
      errors: ['the bank returned no content'],
    });
  });

  it('returns readable lines when the foreign deposits fail their schema', async () => {
    const scraper = await login({ list: 'none' });

    const result = await scraper.getForeignDeposits(account);

    expect(result.data).toBeNull();
    expect(result.isValid).toBe(false);
    expect(Array.isArray(result.errors)).toBe(true);
    expect(result.errors?.every(line => typeof line === 'string')).toBe(true);
    expect(result.errors?.length).toBeGreaterThan(0);
  });

  it('returns readable lines when the deposits fail their schema', async () => {
    const scraper = await login({ list: 'none' });

    const result = await scraper.getDeposits(account);

    expect(result.data).toBeNull();
    expect(result.isValid).toBe(false);
    expect(result.errors?.every(line => typeof line === 'string')).toBe(true);
    expect(result.errors?.length).toBeGreaterThan(0);
  });
});

describe('hapoalim: the ILS statement of a range', () => {
  const row = (eventDate: number, serialNumber: number, overrides: Record<string, unknown> = {}) => ({
    ...ilsTransaction,
    eventDate,
    serialNumber,
    ...overrides,
  });

  type Answer = (window: { from: string; to: string }) => unknown;

  /** A signed-in scraper whose bank answers each request by its first and last day. */
  const login = async (answer: Answer, options: Record<string, unknown> = {}) => {
    const { page, mock } = fakePage();
    const scraper = await hapoalim(page, credentials, {
      ...business,
      otpCallback: async () => '1',
      validateSchema: true,
      ...options,
    });
    if (scraper === 'Unknown Error') throw new Error('unexpected');
    const asked: string[] = [];
    mock.evaluate.mockImplementation(async (_fn: unknown, arg: unknown) => {
      const { url, extraHeaders } = arg as { url: string; extraHeaders: Record<string, string> };
      const query = new URL(url).searchParams;
      const window = {
        from: query.get('retrievalStartDate')!,
        to: query.get('retrievalEndDate')!,
      };
      if (extraHeaders['pageUuid'] !== '/current-account/transactions') {
        asked.push(`details ${extraHeaders['pageUuid']}`);
        return inPageResponse({});
      }
      asked.push(`${window.from}-${window.to}`);
      const body = answer(window);
      if (body instanceof Error) throw body;
      return inPageResponse(body);
    });
    return { scraper, asked, page: mock };
  };

  const halfAYear = { fromDate: new Date(2026, 0, 1), toDate: new Date(2026, 5, 30) };
  /** The two windows `halfAYear` is read in, the newest first. */
  const [NEWER, OLDER] = ['20260330-20260630', '20260101-20260329'];

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 11, 15, 12), toFake: ['Date'] });
  });

  it('asks for the first and the last day of the range, by the local calendar', async () => {
    const { scraper, asked } = await login(() => ilsStatement([row(20_260_215, 1)]));

    await scraper.getILSTransactions(account, {
      fromDate: new Date(2026, 1, 10, 0, 30),
      toDate: new Date(2026, 2, 10, 23, 30),
    });

    expect(asked).toEqual(['20260210-20260310']);
  });

  it('asks for the duration of the scraper, up to today, without a range', async () => {
    const { scraper, asked } = await login(() => ilsStatement([row(20_261_101, 1)]), { duration: 3 });

    await scraper.getILSTransactions(account);

    expect(asked).toEqual(['20260916-20261215']);
  });

  it('reads a long range in windows and returns one statement', async () => {
    const { scraper, asked } = await login(({ to }) =>
      ilsStatement(to === '20260630' ? [row(20_260_601, 1)] : [row(20_260_301, 2), row(20_260_110, 1)]),
    );

    const result = await scraper.getILSTransactions(account, halfAYear);

    expect(asked).toEqual([NEWER, OLDER]);
    expect(result.data!.transactions.map(({ eventDate }) => eventDate)).toEqual([
      20_260_601, 20_260_301, 20_260_110,
    ]);
    expect(result).toMatchObject({ isValid: true, errors: null });
    expect(result.truncated).toBeUndefined();
  });

  it.each([
    [
      'a failed request',
      failedAnswer(500, { message: 'Internal error' }),
      'POST /ServerServices/current-account/transactions failed with status 500',
    ],
    ['a lost connection', new Error('page.evaluate: TypeError: Failed to fetch'), 'page.evaluate: TypeError: Failed to fetch'],
    [
      'the unreachable error body',
      { messageCode: 0, severity: 'E' },
      'Data seems unreachable. Is the account active?',
    ],
    [
      'a row the core cannot read',
      ilsStatement([row(20_260_110, 1, { transactionType: 'PENDING' })]),
      expect.stringContaining('transactions[0].transactionType: Invalid option'),
    ],
  ])('names the days it lost to %s, and keeps the rest', async (_, older, why) => {
    const { scraper } = await login(({ to }) =>
      to === '20260630' ? ilsStatement([row(20_260_601, 1)]) : older,
    );

    const result = await scraper.getILSTransactions(account, halfAYear);

    expect(result.data!.transactions).toHaveLength(1);
    const [days, reason] = result.truncated!.split(' not read in full: ');
    expect(days).toBe('2026-01-01 to 2026-03-29');
    expect(reason).toEqual(why);
  });

  it('fails when the page closes on the way, for no later request can work', async () => {
    const { scraper, page } = await login(({ to }) => {
      if (to === '20260630') return ilsStatement([row(20_260_601, 1)]);
      page.isClosed.mockReturnValue(true);
      return new Error(`page.evaluate: ${CLOSED}`);
    });

    await expect(scraper.getILSTransactions(account, halfAYear)).rejects.toThrow(CLOSED);
  });

  it('names what changed shape in any of the answers', async () => {
    const { scraper } = await login(({ to }) =>
      ilsStatement(
        to === '20260630'
          ? [row(20_260_601, 1, { newerField: 'x' })]
          : [row(20_260_301, 1, { olderField: 'x' })],
      ),
    );

    const result = await scraper.getILSTransactions(account, halfAYear);

    expect(result.isValid).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining('newerField: unrecognized key'),
        expect.stringContaining('olderField: unrecognized key'),
      ]),
    );
    expect(result.data!.transactions).toHaveLength(2);
  });

  it('is valid without data when the bank has no content for any day', async () => {
    const { scraper } = await login(() => null);

    await expect(scraper.getILSTransactions(account, halfAYear)).resolves.toEqual({
      data: null,
      isValid: true,
    });
  });

  it('returns the answers unchecked without `validateSchema`, details requested', async () => {
    const { scraper, asked } = await login(
      ({ to }) =>
        ilsStatement(
          to === '20260630'
            ? [{ eventDate: 20_260_601, serialNumber: 1, pfmDetails: '/pfm/1', details: '/details/1' }]
            : [{ eventDate: 20_260_301, serialNumber: 1 }],
        ),
      { validateSchema: false, getTransactionsDetails: true },
    );

    const result = await scraper.getILSTransactions(account, halfAYear);

    expect(result.isValid).toBeNull();
    expect(result.data!.transactions).toHaveLength(2);
    expect(asked).toEqual([NEWER, OLDER, 'details /pfm/1', 'details /details/1']);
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

  it('boots the SPA once and keeps its tab for the next calls', async () => {
    const tab = fakeTab();
    const fake = fakePage({ tabs: [tab] });
    const scraper = await login(fake);

    await scraper.getSecuritiesInfo(account);
    await scraper.getSecuritiesInfo(account);

    expect(fake.context.newPage).toHaveBeenCalledTimes(1);
    expect(tab.goto).toHaveBeenCalledTimes(1);
    expect(tab.evaluate).toHaveBeenCalledTimes(2);
    expect(tab.close).not.toHaveBeenCalled();
  });

  it('boots a fresh session, and retries once, when the body says the session ended', async () => {
    const ended = { Exception: { '-ExceptionType': 'InvalidSessionException', Message: 'x' } };
    const stale = fakeTab({ response: ended });
    const fresh = fakeTab({ response: { Account: {} } });
    const fake = fakePage({ tabs: [stale, fresh] });
    const scraper = await login(fake);

    await expect(scraper.getSecuritiesInfo(account)).resolves.toEqual({
      data: { Account: {} },
      isValid: null,
    });
    expect(stale.close).toHaveBeenCalledTimes(1);
    expect(fresh.evaluate).toHaveBeenCalledTimes(1);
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

  it('retries in a fresh tab when the SPA makes no API call in time, and uses the second', async () => {
    const silent = fakeTab({ emitSession: false });
    const working = fakeTab({ response: { Account: {} } });
    const fake = fakePage({ tabs: [silent, working] });
    const scraper = await login(fake);
    // After the login, whose fake waits use real timers.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const result = scraper.getSecuritiesInfo(account);
    await vi.advanceTimersByTimeAsync(30_000);

    await expect(result).resolves.toEqual({ data: { Account: {} }, isValid: null });
    expect(silent.close).toHaveBeenCalledTimes(1);
    expect(silent.evaluate).not.toHaveBeenCalled();
    expect(working.close).not.toHaveBeenCalled();
    expect(working.evaluate).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`tab at ${BIZ}/mytrade/app`));
    warn.mockRestore();
  });

  it('closes both tabs, and fails saying where the last one was, when the SPA never makes an API call', async () => {
    const tabs = [fakeTab({ emitSession: false }), fakeTab({ emitSession: false })];
    const fake = fakePage({ tabs: [...tabs] });
    const scraper = await login(fake);
    // After the login, whose fake waits use real timers.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const result = scraper.getSecuritiesInfo(account);
    // oxlint-disable-next-line vitest/valid-expect -- attached before the clock moves, awaited below
    const failure = expect(result).rejects.toThrow(
      new RegExp(
        `Timed out waiting for the mytrade SPA.*Tried 2 tabs; the last one was at ${BIZ}/mytrade/app\\.`,
      ),
    );
    await vi.advanceTimersByTimeAsync(60_000);
    await failure;

    expect(fake.context.newPage).toHaveBeenCalledTimes(2);
    for (const tab of tabs) expect(tab.close).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it.each(['getSecuritiesInfo', 'getSecuritiesTransactions'] as const)(
    '%s fails at once, as a closed target, when the tab closes during the boot, and does not retry it',
    async getter => {
      const tab = fakeTab({ closeAfterGoto: true });
      const fake = fakePage({ tabs: [tab, fakeTab()] });
      const scraper = await login(fake);
      // After the login, whose fake waits use real timers. No time is advanced: the call has to
      // settle on the close, not at the capture's 30-second timeout.
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const tracker = trackUnhandledRejections();

      const error = await scraper[getter](account).catch((e: unknown) => e);

      // In Playwright's words, so the scraper-app stops the scrape as for any closed browser.
      expect(error).toBeInstanceOf(MytradePageClosedError);
      expect((error as Error).message).toMatch(new RegExp(`^${CLOSED}: `));
      expect(fake.context.newPage).toHaveBeenCalledTimes(1);
      expect(tab.off).toHaveBeenCalledWith('request', expect.any(Function));
      expect(vi.getTimerCount()).toBe(0);
      // The tracker waits on real timers.
      vi.useRealTimers();
      await tracker.expectNone();
    },
  );

  it('fails a boot that timed out with the tabs still open as an ordinary error, not a closed target', async () => {
    const tabs = [fakeTab({ emitSession: false }), fakeTab({ emitSession: false })];
    const fake = fakePage({ tabs: [...tabs] });
    const scraper = await login(fake);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const result = scraper.getSecuritiesInfo(account).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(60_000);
    const error = await result;

    expect(error).toBeInstanceOf(MytradeSessionTimeoutError);
    expect(error).not.toBeInstanceOf(MytradePageClosedError);
    expect((error as Error).message).not.toContain(CLOSED);
    warn.mockRestore();
  });

  it('does not retry a page load that fails', async () => {
    const tab = fakeTab({ gotoError: new Error('net::ERR_CONNECTION_RESET'), emitSession: false });
    const fake = fakePage({ tabs: [tab] });
    const scraper = await login(fake);

    await expect(scraper.getSecuritiesInfo(account)).rejects.toThrow('net::ERR_CONNECTION_RESET');

    expect(fake.context.newPage).toHaveBeenCalledTimes(1);
  });

  it('closes the tab, and rethrows, when the in-page fetch fails', async () => {
    const tab = fakeTab({ evaluateError: new Error('Failed to fetch') });
    const fake = fakePage({ tabs: [tab] });
    const scraper = await login(fake);

    await expect(scraper.getSecuritiesInfo(account)).rejects.toThrow('Failed to fetch');

    expect(tab.close).toHaveBeenCalledTimes(1);
  });

  describe('getSecuritiesInfo validation', () => {
    const meta = { '-AsOfDate': '2026-01-08T18:00:00+02:00', Security: [] };
    const row = {
      EquityNumber: '99000001',
      BaseRate: 100,
      LastRate: 100,
      MorningNV: 10,
      MorningVL: 1000,
      OnlineNV: 10,
      OnlineVL: 1000,
      OnlineNisVL: 4000,
      AvailableNV: 10,
      AveragePrice: 90,
      MorningAveragePrice: 90,
      AveragePriceVL: 900,
      IsAdjustedAvgPrice: false,
      CurrencyCode: 'USD',
      Source: 'FN',
      SubAccount: '0',
      DelayInMin: 0,
      ProfitLoss: 100,
      LienNv: 0,
      LoanNv: 0,
      Key: null,
      ExpiryDate: null,
      ValueDate: null,
      Product: null,
      Group: null,
      BaseRateChangePercentage: 1,
      Rating: null,
      RatingVL: null,
      SubAccountName: null,
      AveragePriceProfitLoss: 115.5,
      AveragePriceProfitLossNis: 400,
      AveragePriceProfitLossPercentage: 12.22,
      OnlinePercentage: 100,
    };
    const view = (balance: unknown) => ({
      View: { Meta: meta, Account: { AccountPosition: { Balance: [balance] } } },
    });

    it('returns the data of a holding with an unknown field, flagged invalid, naming it', async () => {
      const raw = view({ ...row, NewField: 1 });
      const fake = fakePage({ tabs: [fakeTab({ response: raw })] });
      const scraper = await login(fake, { validateSchema: true });

      const result = await scraper.getSecuritiesInfo(account);

      expect(result).toEqual({
        data: raw,
        isValid: false,
        errors: ['View.Account.AccountPosition.Balance[0].NewField: unrecognized key'],
      });
    });

    it('returns valid data with no errors for a full holding', async () => {
      const fake = fakePage({ tabs: [fakeTab({ response: view(row) })] });
      const scraper = await login(fake, { validateSchema: true });

      await expect(scraper.getSecuritiesInfo(account)).resolves.toEqual({
        data: view(row),
        isValid: true,
        errors: null,
      });
    });

    it('keeps Meta and nulls View.Account for a holding with a numeric EquityNumber', async () => {
      const raw = {
        View: {
          Meta: meta,
          Account: { AccountPosition: { Balance: [{ ...row, EquityNumber: 99000001 }] } },
        },
      };
      const fake = fakePage({ tabs: [fakeTab({ response: raw })] });
      const scraper = await login(fake, { validateSchema: true });

      const result = await scraper.getSecuritiesInfo(account);

      expect(result.isValid).toBe(false);
      expect(result.data).toEqual({ View: { Meta: raw.View.Meta, Account: null } });
      expect(result.errors).toEqual([
        'View.Account: the holdings could not be read, so View.Account is null and this response carries no holdings.',
        'View.Account.AccountPosition.Balance[0].EquityNumber: Invalid input: expected string, received number',
      ]);
    });

    it('returns no data for an error body, describing it', async () => {
      const fake = fakePage({
        tabs: [fakeTab({ response: { Exception: { '-ExceptionType': 'SomeException', Message: 'demo' } } })],
      });
      const scraper = await login(fake, { validateSchema: true });

      await expect(scraper.getSecuritiesInfo(account)).resolves.toEqual({
        data: null,
        isValid: false,
        errors: ['Poalim mytrade error (SomeException): demo'],
      });
    });
  });

  it('returns no data for an error page of the executions, describing it', async () => {
    const fake = fakePage({
      tabs: [fakeTab({ response: { Exception: { '-ExceptionType': 'SomeException', Message: 'demo' } } })],
    });
    const scraper = await login(fake, { validateSchema: true });

    await expect(scraper.getSecuritiesTransactions(account)).resolves.toEqual({
      data: null,
      isValid: false,
      errors: ['Poalim mytrade error (SomeException): demo'],
    });
  });

  it('returns no data for executions missing a required field, in readable lines', async () => {
    const execution = { Security: '99000001', TradeDate: '2026-01-05T00:00:00.0000000+02:00' };
    const fake = fakePage({
      tabs: [fakeTab({ response: { Account: { Execution: [execution], PageState: null } } })],
    });
    const scraper = await login(fake, { validateSchema: true });

    const result = await scraper.getSecuritiesTransactions(account);

    expect(result.data).toBeNull();
    expect(result.isValid).toBe(false);
    expect(result.errors?.some(line => line.includes('TradeType: '))).toBe(true);
    expect(result.errors?.some(line => /(\w+): \1: /.test(line))).toBe(false);
  });

  it.each([
    ['renamed', { Executions: [], PageState: null }],
    ['not a list', { Execution: { Row: {} }, PageState: null }],
  ])(
    'returns no data, rather than an empty list, when the execution list is %s',
    async (_label, firstAccount) => {
      const fake = fakePage({ tabs: [fakeTab({ response: { Account: firstAccount } })] });
      const scraper = await login(fake, { validateSchema: true });

      const result = await scraper.getSecuritiesTransactions(account);

      expect(result.data).toBeNull();
      expect(result.isValid).toBe(false);
    },
  );

  it('reads a first page with nothing but its cursor as no activity', async () => {
    const fake = fakePage({ tabs: [fakeTab({ response: { Account: { PageState: null } } })] });
    const scraper = await login(fake, { validateSchema: true });

    const result = await scraper.getSecuritiesTransactions(account);

    expect(result).toMatchObject({ data: { Account: { Execution: [] } }, isValid: true });
  });

  it('GETs every page of executions on one tab', async () => {
    const pages = [
      { Account: { Execution: [], PageState: 'cursor+/=' } },
      { Account: { Execution: [], PageState: null } },
    ];
    const tab = fakeTab({ respond: () => pages.shift() });
    const fake = fakePage({ tabs: [tab] });
    const scraper = await login(fake);

    await scraper.getSecuritiesTransactions(account);

    expect(fake.context.newPage).toHaveBeenCalledTimes(1);
    expect(tab.evaluate).toHaveBeenCalledTimes(2);
    for (const call of tab.evaluate.mock.calls) {
      expect(call[1]).toMatchObject({ method: 'GET' });
    }
    expect((tab.evaluate.mock.calls[1]![1] as { url: string }).url).toContain(
      '&pageState=cursor%2B%2F%3D',
    );
  });
});

describe('hapoalim: security prices', () => {
  // Demo keys only.
  const KEY_A = '99000001';
  const KEY_B = '99000002';
  const MARKET = `${BIZ}/ServerServices/mytrade/api/v2/json2/market`;
  const targets = [
    { key: KEY_A, fromDate: new Date(2026, 0, 1) },
    { key: KEY_B, fromDate: new Date(2026, 0, 5) },
  ];
  const toDate = new Date(2026, 0, 8);

  /** Answers like the market API: a history for the key asked for, a table for the keys asked for. */
  const market = (url: string) => {
    const params = new URL(url).searchParams;
    if (url.startsWith(`${MARKET}/history?`)) {
      return {
        History: {
          '-AsOfDate': '2026-01-08T18:00:00+02:00',
          '-Key': params.get('key'),
          '-LastDayBaseRate': 0,
          '-LastDayLockRate': 0,
          '-FirstDayBaseRate': 0,
          '-FirstDayLockRate': 0,
          '-AverageNIS': 0,
          '-AverageTurnover': 0,
          '-Yield': 0,
          '-StandardDeviation': 0,
        },
      };
    }
    if (url.startsWith(`${MARKET}/table/page?`)) {
      const keys = params.get('securities')!.split(',');
      return {
        Table: {
          '-AsOfDate': '2026-01-08T13:52:00+02:00',
          '-Total': keys.length,
          Security: keys.map(key => ({ '-Key': key })),
        },
      };
    }
    throw new Error(`unexpected request ${url}`);
  };

  const login = async (fake: ReturnType<typeof fakePage>) => {
    const scraper = await hapoalim(fake.page, credentials, {
      ...business,
      validateSchema: true,
      otpCallback: async () => '1',
    });
    if (scraper === 'Unknown Error') throw new Error('unexpected');
    return scraper;
  };

  const requestsOf = (tab: ReturnType<typeof fakeTab>) =>
    tab.evaluate.mock.calls.map(([, arg]) => arg as { url: string; method: string });

  it('boots one tab and makes every call from it with GET, then closes it once', async () => {
    const tab = fakeTab({ respond: market });
    const fake = fakePage({ tabs: [tab] });
    const scraper = await login(fake);

    const result = await scraper.getSecurityPrices(targets, { toDate });

    expect(fake.context.newPage).toHaveBeenCalledTimes(1);
    expect(tab.goto).toHaveBeenCalledTimes(1);
    expect(tab.close).toHaveBeenCalledTimes(1);
    expect(requestsOf(tab)).toEqual([
      expect.objectContaining({
        url: `${MARKET}/history?key=${KEY_A}&fromDate=01012026&toDate=08012026`,
        method: 'GET',
        headers: expect.objectContaining({ session: 'server-issued-key' }),
      }),
      expect.objectContaining({
        url: `${MARKET}/history?key=${KEY_B}&fromDate=05012026&toDate=08012026`,
        method: 'GET',
      }),
      expect.objectContaining({
        url: `${MARKET}/table/page?securities=${KEY_A},${KEY_B}&fields=LastKnownRate,LastKnownRateDate,CurrencyDivider,CurrencyCode,ItemType`,
        method: 'GET',
      }),
    ]);
    expect(result.history.map(({ key, isValid }) => ({ key, isValid }))).toEqual([
      { key: KEY_A, isValid: true },
      { key: KEY_B, isValid: true },
    ]);
    expect(result.table).toHaveLength(1);
    expect(result.table[0]).toMatchObject({ keys: [KEY_A, KEY_B], isValid: true });
  });

  it('defaults toDate to the day of the call', async () => {
    const tab = fakeTab({ respond: market });
    const fake = fakePage({ tabs: [tab] });
    const scraper = await login(fake);
    const today = new Date();
    const ddmmyyyy = `${String(today.getDate()).padStart(2, '0')}${String(today.getMonth() + 1).padStart(2, '0')}${today.getFullYear()}`;

    await scraper.getSecurityPrices([{ key: KEY_A, fromDate: new Date(2026, 0, 1) }]);

    expect(requestsOf(tab)[0]?.url).toContain(`&toDate=${ddmmyyyy}`);
  });

  it('opens no tab when there is nothing to fetch', async () => {
    const fake = fakePage();
    const scraper = await login(fake);

    await expect(scraper.getSecurityPrices([])).resolves.toEqual({ history: [], table: [] });
    expect(fake.context.newPage).not.toHaveBeenCalled();
  });

  it('opens no tab for bad input', async () => {
    const fake = fakePage();
    const scraper = await login(fake);

    await expect(
      scraper.getSecurityPrices([...targets, targets[0]!], { toDate }),
    ).rejects.toThrow(RangeError);
    expect(fake.context.newPage).not.toHaveBeenCalled();
  });

  it('retries the boot in a fresh tab and makes every call from the second', async () => {
    const silent = fakeTab({ emitSession: false });
    const working = fakeTab({ respond: market });
    const fake = fakePage({ tabs: [silent, working] });
    const scraper = await login(fake);
    // After the login, whose fake waits use real timers.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const result = scraper.getSecurityPrices(targets, { toDate });
    await vi.advanceTimersByTimeAsync(30_000);
    await result;

    expect(silent.evaluate).not.toHaveBeenCalled();
    expect(silent.close).toHaveBeenCalledTimes(1);
    expect(working.evaluate).toHaveBeenCalledTimes(3);
    expect(working.close).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`tab at ${BIZ}/mytrade/app`));
    warn.mockRestore();
  });

  it('closes the tab, and rethrows, when a fetch fails mid-run, without retrying it', async () => {
    let calls = 0;
    const tab = fakeTab({
      respond: url => {
        calls += 1;
        if (calls === 2) throw new Error('Failed to fetch');
        return market(url);
      },
    });
    const fake = fakePage({ tabs: [tab] });
    const scraper = await login(fake);

    await expect(scraper.getSecurityPrices(targets, { toDate })).rejects.toThrow(
      'Failed to fetch',
    );

    expect(tab.evaluate).toHaveBeenCalledTimes(2);
    expect(tab.close).toHaveBeenCalledTimes(1);
    expect(fake.context.newPage).toHaveBeenCalledTimes(1);
  });

  it('stops at a dead session, closing the tab, and makes no further calls', async () => {
    const tab = fakeTab({
      respond: () => ({
        Exception: { '-ExceptionType': 'InvalidSessionException', Message: 'demo' },
      }),
    });
    const fake = fakePage({ tabs: [tab] });
    const scraper = await login(fake);

    await expect(scraper.getSecurityPrices(targets, { toDate })).rejects.toThrow(
      /session ended.*history of key 99000001.*InvalidSessionException/,
    );

    expect(tab.evaluate).toHaveBeenCalledTimes(1);
    expect(tab.close).toHaveBeenCalledTimes(1);
  });

  it('keeps going past an error that is about one security', async () => {
    const tab = fakeTab({
      respond: url =>
        url.includes(`key=${KEY_A}`)
          ? { Exception: { '-ExceptionType': 'SomeException', Message: 'demo' } }
          : market(url),
    });
    const fake = fakePage({ tabs: [tab] });
    const scraper = await login(fake);

    const result = await scraper.getSecurityPrices(targets, { toDate });

    expect(result.history[0]).toMatchObject({
      key: KEY_A,
      data: null,
      isValid: false,
      errors: ['Poalim mytrade error (SomeException): demo'],
    });
    expect(result.history[1]).toMatchObject({ key: KEY_B, isValid: true });
    expect(result.table[0]).toMatchObject({ isValid: true });
  });

  it('records the "unreachable" error shape on its key and carries on', async () => {
    const tab = fakeTab({
      respond: url =>
        url.includes(`key=${KEY_A}`) ? { messageCode: 0, severity: 'E' } : market(url),
    });
    const fake = fakePage({ tabs: [tab] });
    const scraper = await login(fake);

    const result = await scraper.getSecurityPrices(targets, { toDate });

    expect(result.history[0]).toEqual({
      key: KEY_A,
      fromDate: targets[0]!.fromDate,
      toDate,
      data: null,
      isValid: false,
      errors: ['Data seems unreachable. Is the account active?'],
    });
    expect(result.history[1]).toMatchObject({ key: KEY_B, isValid: true });
    expect(result.table[0]).toMatchObject({ isValid: true });
    expect(tab.evaluate).toHaveBeenCalledTimes(3);
  });
});
