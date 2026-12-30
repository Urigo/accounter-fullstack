import type { Page } from 'playwright';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inPageResponse } from '../../__tests__/helpers/in-page-response.js';
import { flush, trackUnhandledRejections, untrackedFn } from '../../__tests__/helpers/waiters.js';

vi.mock('../../utils/sleep.js', () => ({ sleep: vi.fn(async () => undefined) }));

import { sleep } from '../../utils/sleep.js';
import { discount } from '../discount.js';

const LOGIN_URL = 'https://start.telebank.co.il/login/#/LOGIN_PAGE_SME';
const API = 'https://start.telebank.co.il/Titan/gatewayAPI';
const ERROR_BANNER = '#general-error';
const CHANGE_PASSWORD_FORM = 'form[name="changePasswordForm"]';
const credentials = { ID: '123456789', password: 'secret' };

type Outcome = 'dashboard' | 'error' | 'password-change';

const ACCOUNT_RESPONSE = { UserAccountsData: { DefaultAccountNumber: '0123456' } };
const TRANSACTIONS_RESPONSE = {
  CurrentAccountLastTransactions: {
    LastTransactionsOrder: 'D',
    CurrentAccountInfo: {
      AccountBalance: 1234.5,
      AccountCurrencyCode: 'ILS',
      AccountCurrencyDescription: { Value: 'NIS', C: 'ILS' },
      CommissionFlag: 'N',
    },
    AdditionalTransactions: 'N',
    OperationEntry: [],
    FutureTransactionsBlock: { FutureTransactionStatus: 'N' },
    TotalFutureTransactionsBalance: 0,
    BalanceAfterOperationFrequency: 'D',
    TotalOperation: 0,
    TotalNumberFutureTransaction: 0,
  },
};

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
 * settles once the button is clicked: the dashboard URL, the error banner or the password-change
 * form (`timeout`: all of them time out). The waiters that lose reject after the winner settled
 * (one timer tick later), as Playwright's do when the page goes away, and so do all of them when
 * the click fails (`clickError`). The login waiters (`waitForURL` and the locators' `waitFor`) are
 * `untrackedFn`s, not `vi.fn`s: a spy marks the promises it returns as handled, which would hide a
 * loser that `discount` drops. Assert on their `recorder`. `evaluate` stands in for the in-page
 * `fetch` and answers by URL.
 */
function fakePage({
  outcome = 'dashboard' as Outcome | 'timeout',
  clickError = undefined as Error | undefined,
  accountResponse = ACCOUNT_RESPONSE as unknown,
  transactionsResponse = TRANSACTIONS_RESPONSE as unknown,
} = {}) {
  const calls: string[] = [];
  const clicked = deferred();
  const timeout = new Error('Timeout 30000ms exceeded.');

  /** A login waiter: it starts when called and settles after the click (see `fakePage`). */
  const loginWaiter = (name: Outcome) => {
    calls.push(`start ${name}`);
    return clicked.promise.then(async () => {
      if (outcome === 'timeout') {
        throw timeout;
      }
      if (!clickError && outcome === name) {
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
        return false;
      }),
      innerText: vi.fn(async () => 'Wrong ID or password'),
      fill: vi.fn(async (value: string) => void calls.push(`fill ${selector}=${value}`)),
      click: vi.fn(async () => {
        calls.push(`click ${selector}`);
        clicked.resolve();
        if (clickError) {
          throw clickError;
        }
      }),
      waitFor: untrackedFn(async (_options?: unknown): Promise<void> => {
        if (selector === ERROR_BANNER) {
          return loginWaiter('error');
        }
        if (selector === CHANGE_PASSWORD_FORM) {
          return loginWaiter('password-change');
        }
        calls.push(`waitFor ${selector}`);
      }),
    };
    return locator;
  }

  const page = {
    goto: vi.fn(async (url: string) => void calls.push(`goto ${url}`)),
    locator: vi.fn((selector: string) => {
      if (!locators.has(selector)) {
        locators.set(selector, makeLocator(selector));
      }
      return locators.get(selector)!;
    }),
    waitForURL: untrackedFn(async (_url: unknown, _options: unknown) => loginWaiter('dashboard')),
    waitForLoadState: vi.fn(async (state: string, _options: unknown) => {
      calls.push(`waitForLoadState ${state}`);
    }),
    evaluate: vi.fn(async (_fn: unknown, url: string) => {
      calls.push(`fetch ${url.replace(API, '')}`);
      return inPageResponse(
        url.includes('bsUserAccountsData') ? accountResponse : transactionsResponse,
      );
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

describe('discount: login flow', () => {
  it('opens the login page, fills the form, then starts the waiters and clicks, then settles', async () => {
    const { page, calls } = fakePage();

    await discount(page, credentials);

    expect(calls).toEqual([
      `goto ${LOGIN_URL}`,
      'waitFor #tzId',
      'fill #tzId=123456789',
      'fill #tzPassword=secret',
      // The waiters start before the click, so a fast response cannot be missed.
      'start dashboard',
      'start error',
      'start password-change',
      'click .sendBtn',
      'waitForLoadState load',
      'waitForLoadState networkidle',
      `isVisible ${CHANGE_PASSWORD_FORM}`,
    ]);
    expect(sleep).toHaveBeenCalledWith(3000);
  });

  it('waits with finite timeouts', async () => {
    const { page, mock, locator } = fakePage();

    await discount(page, credentials);

    expect(locator('#tzId').waitFor.recorder).toHaveBeenCalledWith({
      state: 'visible',
      timeout: 10_000,
    });
    expect(locator('.sendBtn').click).toHaveBeenCalledWith({ timeout: 10_000 });
    // 'commit': a slow `load` must not fail a login that has reached the dashboard URL.
    expect(mock.waitForURL.recorder).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 30_000,
      waitUntil: 'commit',
    });
    for (const selector of [ERROR_BANNER, CHANGE_PASSWORD_FORM]) {
      expect(locator(selector).waitFor.recorder).toHaveBeenCalledWith({
        state: 'visible',
        timeout: 30_000,
      });
    }
    expect(mock.waitForLoadState).toHaveBeenCalledWith('load', { timeout: 15_000 });
    expect(mock.waitForLoadState).toHaveBeenCalledWith('networkidle', { timeout: 15_000 });
  });

  it('recognises the dashboard by MY_ACCOUNT_HOMEPAGE anywhere in the URL', async () => {
    const { page, mock } = fakePage();

    await discount(page, credentials);

    const isDashboard = mock.waitForURL.recorder.mock.calls[0]![0] as (url: URL) => boolean;
    expect(isDashboard(new URL('https://start.telebank.co.il/apollo/#/MY_ACCOUNT_HOMEPAGE'))).toBe(
      true,
    );
    expect(isDashboard(new URL(LOGIN_URL))).toBe(false);
  });

  it('fills the one-time code too, before the click, when there is one', async () => {
    const { page, calls } = fakePage();

    await discount(page, { ...credentials, code: '4321' });

    const fillCode = calls.indexOf('fill #aidnum=4321');
    expect(fillCode).toBeGreaterThan(calls.indexOf('fill #tzPassword=secret'));
    expect(fillCode).toBeLessThan(calls.indexOf('click .sendBtn'));
  });

  it('does not touch the code field without a code', async () => {
    const { page, mock } = fakePage();

    await discount(page, credentials);

    expect(mock.locator).not.toHaveBeenCalledWith('#aidnum');
  });

  it('takes the first match of every selector', async () => {
    const { page, locator } = fakePage();

    await discount(page, { ...credentials, code: '4321' });

    for (const selector of [
      '#tzId',
      '#tzPassword',
      '#aidnum',
      '.sendBtn',
      ERROR_BANNER,
      CHANGE_PASSWORD_FORM,
    ]) {
      expect(locator(selector).first).toHaveBeenCalled();
    }
  });

  it('logs one debug line, and carries on, when the dashboard never finishes loading', async () => {
    const { page, mock } = fakePage();
    mock.waitForLoadState.mockRejectedValueOnce(new Error('Timeout 15000ms exceeded'));

    await expect(discount(page, credentials)).resolves.toBeDefined();

    expect(console.debug).toHaveBeenCalledWith(expect.stringContaining('finish loading'));
    expect(mock.waitForLoadState).toHaveBeenCalledWith('networkidle', { timeout: 15_000 });
  });

  it('logs one debug line, and carries on, when the dashboard never goes network-idle', async () => {
    const { page, mock } = fakePage();
    mock.waitForLoadState.mockImplementation(async (state: string) => {
      if (state === 'networkidle') {
        throw new Error('Timeout 15000ms exceeded');
      }
    });

    await expect(discount(page, credentials)).resolves.toBeDefined();

    expect(console.debug).toHaveBeenCalledWith(expect.stringContaining('network-idle'));
  });

  it('lets a navigation failure through, before the form is touched', async () => {
    const { page, mock } = fakePage();
    mock.goto.mockRejectedValueOnce(new Error('net::ERR_CONNECTION_RESET'));

    await expect(discount(page, credentials)).rejects.toThrow('net::ERR_CONNECTION_RESET');
    expect(mock.locator).not.toHaveBeenCalled();
  });

  it('lets a missing login form through as the raw timeout', async () => {
    const { page, locator } = fakePage();
    locator('#tzId').waitFor.mockImplementation(async () => {
      throw new Error('Timeout 10000ms exceeded.');
    });

    await expect(discount(page, credentials)).rejects.toThrow('Timeout 10000ms exceeded.');
  });

  it('lets a missing login button through as the raw timeout, not as "Login failed"', async () => {
    const { page, locator } = fakePage();
    locator('.sendBtn').click.mockRejectedValueOnce(new Error('Timeout 10000ms exceeded.'));

    await expect(discount(page, credentials)).rejects.toThrow(/^Timeout 10000ms exceeded\.$/);
  });
});

describe('discount: login errors', () => {
  it('fails with "Login failed" when the page shows the error banner, with its text as the cause', async () => {
    const { page, mock } = fakePage({ outcome: 'error' });

    const error = await discount(page, credentials).catch((e: unknown) => e);

    expect((error as Error).message).toBe('Login failed');
    expect(((error as Error).cause as Error).message).toBe(
      'The login page showed #general-error: Wrong ID or password',
    );
    expect(mock.evaluate).not.toHaveBeenCalled();
    expect(mock.waitForLoadState).not.toHaveBeenCalled();
  });

  it('still fails with "Login failed" when the banner text cannot be read', async () => {
    const { page, locator } = fakePage({ outcome: 'error' });
    locator(ERROR_BANNER).innerText.mockRejectedValueOnce(new Error(CLOSED));

    const error = await discount(page, credentials).catch((e: unknown) => e);

    expect((error as Error).message).toBe('Login failed');
    expect(((error as Error).cause as Error).message).toBe('The login page showed #general-error');
  });

  it('fails with "Password change required" when the form shows over the dashboard', async () => {
    const { page, locator, mock } = fakePage({ outcome: 'dashboard' });
    locator(CHANGE_PASSWORD_FORM).isVisible.mockResolvedValueOnce(true);

    await expect(discount(page, credentials)).rejects.toThrow(/^Password change required$/);

    // Checked after the dashboard settled, and before any data call.
    expect(mock.waitForLoadState).toHaveBeenCalledWith('networkidle', { timeout: 15_000 });
    expect(mock.evaluate).not.toHaveBeenCalled();
  });

  it('fails with "Password change required" when the change-password form shows up', async () => {
    const { page } = fakePage({ outcome: 'password-change' });

    await expect(discount(page, credentials)).rejects.toThrow(/^Password change required$/);
  });

  it('wraps a login timeout as "Login failed", keeping the timeout as the cause', async () => {
    const { page } = fakePage({ outcome: 'timeout' });

    const error = await discount(page, credentials).catch((e: unknown) => e);

    expect((error as Error).message).toBe('Login failed');
    expect(((error as Error).cause as Error).message).toBe('Timeout 30000ms exceeded.');
  });
});

describe('discount: losing login waiters', () => {
  // The waiters that lose the race reject when the page goes away. They are `untrackedFn`s, so a
  // loser that `discount` does not handle is a real unhandled rejection, which the tracker reports.
  it.each(['dashboard', 'error', 'password-change'] as const)(
    'leaves no unhandled rejection when %s wins and the others fail afterwards',
    async outcome => {
      const unhandled = trackUnhandledRejections();
      const { page } = fakePage({ outcome });

      await discount(page, credentials).catch(() => {});

      await unhandled.expectNone();
    },
  );

  it('leaves no unhandled rejection when the click fails and every waiter fails after it', async () => {
    const unhandled = trackUnhandledRejections();
    const { page } = fakePage({ clickError: new Error('Timeout 10000ms exceeded.') });

    await expect(discount(page, credentials)).rejects.toThrow(/^Timeout 10000ms exceeded\.$/);

    await unhandled.expectNone();
  });
});

describe('discount: data calls', () => {
  it('fetches the account, then the month transactions, through the page after login', async () => {
    const { page, calls } = fakePage();
    const scraper = await discount(page, credentials);
    calls.length = 0;

    const result = await scraper.getMonthTransactions(new Date(2024, 0, 1));

    expect(calls).toHaveLength(2);
    expect(calls[0]).toBe(
      'fetch /userAccounts/bsUserAccountsData?FetchAccountsNickName=true&FirstTimeEntry=false',
    );
    expect(calls[1]).toMatch(
      /^fetch \/lastTransactions\/0123456\/Date\?.*FromDate=20240101&ToDate=20240201$/,
    );
    expect(result).toEqual({
      success: true,
      accountNumber: '0123456',
      balance: 1234.5,
      transactions: [],
    });
  });

  it('passes the url as the single evaluate argument', async () => {
    const { page, mock } = fakePage();
    const scraper = await discount(page, credentials);

    await scraper.getMonthTransactions(new Date(2024, 0, 1));

    expect(mock.evaluate).toHaveBeenCalledTimes(2);
    for (const args of mock.evaluate.mock.calls) {
      expect(args).toHaveLength(2);
      expect(args[1]).toEqual(expect.stringContaining(API));
    }
  });

  it('walks every month from startDate to now in getTransactions', async () => {
    const { page, mock } = fakePage();
    const now = new Date();
    const startDate = new Date(now.getFullYear(), now.getMonth() - 2, 1);
    const scraper = await discount(page, credentials, { startDate });

    const months = await scraper.getTransactions();

    expect(months).toHaveLength(3);
    // one account call and one transactions call per month
    expect(mock.evaluate).toHaveBeenCalledTimes(6);
  });

  it('fails when the account response does not match the schema, before the transactions call', async () => {
    const { page, mock } = fakePage({ accountResponse: { nope: true } });
    const scraper = await discount(page, credentials);

    await expect(scraper.getMonthTransactions(new Date(2024, 0, 1))).rejects.toThrow(
      'Failed to parse response',
    );
    expect(mock.evaluate).toHaveBeenCalledTimes(1);
  });

  it('fails when a no-content account response comes back', async () => {
    const { page } = fakePage({ accountResponse: null });
    const scraper = await discount(page, credentials);

    await expect(scraper.getMonthTransactions(new Date(2024, 0, 1))).rejects.toThrow(
      'Failed to parse response',
    );
  });

  it('fails when the transactions response does not match the schema', async () => {
    const { page, mock } = fakePage({ transactionsResponse: { nope: true } });
    const scraper = await discount(page, credentials);

    await expect(scraper.getMonthTransactions(new Date(2024, 0, 1))).rejects.toThrow(
      'Failed to parse response',
    );
    expect(mock.evaluate).toHaveBeenCalledTimes(2);
  });

  it('fails when the in-page fetch itself fails, and makes no transactions call', async () => {
    const { page, mock } = fakePage();
    const scraper = await discount(page, credentials);
    mock.evaluate.mockClear();
    mock.evaluate.mockRejectedValueOnce(new Error('Failed to fetch'));

    await expect(scraper.getMonthTransactions(new Date(2024, 0, 1))).rejects.toThrow(
      'Failed to fetch',
    );
    expect(mock.evaluate).toHaveBeenCalledTimes(1);
  });
});
