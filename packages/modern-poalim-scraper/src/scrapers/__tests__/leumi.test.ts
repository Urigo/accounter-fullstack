import type { Page } from 'playwright';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trackUnhandledRejections } from '../../__tests__/helpers/waiters.js';
import {
  callBroker,
  captureSessionId,
  getJson,
  LEUMI_BASE_URL,
  LEUMI_HOME_URL,
  validate,
} from '../leumi/broker.js';
import {
  foreignAccountActivitySchema,
  getForeignAccounts,
  getForeignTransactions,
  mapLeumiCurrencyLabel,
  parseLeumiAmount,
} from '../leumi/foreign-transactions.js';
import { leumi } from '../leumi/index.js';
import { attachToSignedInPage, LeumiLoginError, login } from '../leumi/login.js';
import {
  ilsTransactionSchema,
  ilsTransactionsResponseSchema,
  soStatusSchema,
} from '../leumi/schemas.js';

// The sign-in waits between typing attempts; the tests do not need the real pauses.
vi.mock('../../utils/sleep.js', () => ({ sleep: vi.fn(async () => undefined) }));

// Made-up values in the shape the bank sends. No real account data.
const ilsTransaction = {
  DateUTC: '2026-01-14T22:00:00.002Z',
  DateSO: '15/01/2026',
  Amount: -120.5,
  Credit: 0,
  Debit: 120.5,
  TransactionSign: false,
  Description: 'הוראת קבע',
  RunningBalance: 1000,
  EffectiveDateUTC: '2026-01-14T22:00:00.002Z',
  EffectiveDateSO: '15/01/2026',
  ReferenceNumberLong: 12_345,
  TypeInt: 4,
  AdditionalDescriptionIdentifier: false,
  AdditionalData: null,
  AdditionalActivityTypeInt: 0,
  SegmentationFlagInt: 0,
  ExtensionTypeCode: 0,
  CreditCardIndex: 0,
  Period: 1,
  IfLinkInt: 0,
  InvoiceStatus: null,
  CheckNumberLong: 12_345,
  FITID: '202601150012345',
  TrxIndex: 0,
};

const foreignActivity = {
  account: { value: '2', label: 'דולר ארה"ב ... 12345/67 094 דולר ארה"ב' },
  currencyLabel: 'דולר ארה"ב',
  currency: 'USD',
  asOfDate: '26/11/26',
  balance: '1,234.56',
  lastActionDate: '07/07/26',
  fromDate: '27/11/24',
  toDate: '26/11/26',
  headers: ['תאריך', 'תיאור', 'אסמכתא', 'חובה', 'זכות', 'יתרה'],
  transactions: [
    {
      date: '07/07/26',
      description: 'המרה-אינטרנט',
      reference: '700000001',
      debit: '10.00',
      credit: '',
      balance: '1,234.56',
    },
  ],
};

describe('leumi schemas', () => {
  it('accepts a shekel transaction in the shape the bank sends', () => {
    expect(ilsTransactionSchema.safeParse(ilsTransaction).success).toBe(true);
  });

  it('rejects a field the bank did not send before', () => {
    const result = ilsTransactionSchema.safeParse({ ...ilsTransaction, NewField: 1 });
    expect(result.success).toBe(false);
  });

  it('rejects a value in a field that was only ever null', () => {
    const result = ilsTransactionSchema.safeParse({ ...ilsTransaction, InvoiceStatus: 'PAID' });
    expect(result.success).toBe(false);
  });

  it('rejects a date that is not in the bank format', () => {
    const result = ilsTransactionSchema.safeParse({ ...ilsTransaction, DateSO: '2026-01-15' });
    expect(result.success).toBe(false);
  });

  it('accepts a shekel transactions response for a range with no booked transactions', () => {
    const emptyRange = {
      UserPreferenceItems: [],
      HistoryTransactionsItems: null,
      TodayTransactionsItems: null,
      SOStatus: { Status: true, SOStatusItem: null },
      TodayFlag: false,
      BalanceDisplay: 1000,
      BalanceIncludingToday: 1000,
      BalanceDelays: 0,
      BalanceIncludingDelays: 1000,
      TotalCredit: 0,
      AsOfDateUTC: '2026-01-14T22:00:00.002Z',
      RequestType: '',
    };
    expect(ilsTransactionsResponseSchema.safeParse(emptyRange).success).toBe(true);
  });

  it('accepts both an empty and a "no data" status', () => {
    expect(soStatusSchema.safeParse({ Status: true, SOStatusItem: null }).success).toBe(true);
    expect(
      soStatusSchema.safeParse({
        Status: true,
        SOStatusItem: [
          { Code: 2, Message: 'NO DATA', ResourceID: 'NoDataInfo', GlobalResourceID: null },
        ],
      }).success,
    ).toBe(true);
  });
});

describe('validate', () => {
  it('returns the raw data with the verdict, also when it does not match', () => {
    const raw = { ...ilsTransaction, NewField: 1 };
    const result = validate(ilsTransactionSchema, raw, true);
    expect(result.isValid).toBe(false);
    expect(result.data).toBe(raw);
    expect(result.errors?.length).toBeGreaterThan(0);
  });

  it('does not check when validation is off', () => {
    const result = validate(ilsTransactionSchema, { anything: true }, false);
    expect(result).toEqual({ data: { anything: true }, isValid: null, errors: null });
  });
});

describe('leumi foreign-currency activity', () => {
  it('accepts a page in the expected shape', () => {
    expect(foreignAccountActivitySchema.safeParse(foreignActivity).success).toBe(true);
  });

  it('rejects a row that fills both the debit and the credit column', () => {
    const result = foreignAccountActivitySchema.safeParse({
      ...foreignActivity,
      transactions: [{ ...foreignActivity.transactions[0], credit: '10.00' }],
    });
    expect(result.success).toBe(false);
  });

  it('rejects a table whose columns changed', () => {
    const result = foreignAccountActivitySchema.safeParse({
      ...foreignActivity,
      headers: ['תאריך', 'תיאור', 'אסמכתא', 'זכות', 'חובה', 'יתרה'],
    });
    expect(result.success).toBe(false);
  });

  it('rejects an unknown currency instead of guessing one', () => {
    const result = foreignAccountActivitySchema.safeParse({ ...foreignActivity, currency: null });
    expect(result.success).toBe(false);
  });

  it('maps the currency names the page prints', () => {
    expect(mapLeumiCurrencyLabel('דולר ארה"ב')).toBe('USD');
    expect(mapLeumiCurrencyLabel("דולר ארה''ב")).toBe('USD');
    expect(mapLeumiCurrencyLabel('  אירו ')).toBe('EUR');
    expect(mapLeumiCurrencyLabel('דולר קנדי')).toBe('CAD');
    expect(mapLeumiCurrencyLabel('מטבע לא מוכר')).toBeNull();
  });

  it('parses amounts and refuses anything else', () => {
    expect(parseLeumiAmount('1,234.56')).toBe(1234.56);
    expect(parseLeumiAmount('-0.50')).toBe(-0.5);
    expect(() => parseLeumiAmount('')).toThrow();
    expect(() => parseLeumiAmount('12')).toThrow();
  });
});

// ---------------------------------------------------------------------------------------------
// Playwright-shaped fakes
// ---------------------------------------------------------------------------------------------

const LOGIN_URL = `${LEUMI_BASE_URL}/authenticate/logon`;
const DIGITALFRONT_URL = `${LEUMI_BASE_URL}/staticcontent/digitalfront/home`;
const USERNAME = 'input[placeholder="שם משתמש"]';
const PASSWORD = 'input[placeholder="סיסמה"]';
const SUBMIT = 'button[type="submit"]';
const credentials = { username: 'user-name', password: 'pass-word' };
const BROKER_URL = `${LEUMI_BASE_URL}/ChannelWCF/Broker.svc/ProcessRequest?moduleName=UC_SO_GetAccounts`;
const CLOSED = 'Target page, context or browser has been closed';

/** Lets the microtasks and timers queued so far run, so late rejections have a chance to surface. */
const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/** A promise settled from outside. */
function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** The body of a `Broker.svc` request, as the site sends it. */
function brokerBody(sessionId: string | null) {
  const reqObj = JSON.stringify({
    SessionHeader: sessionId === null ? {} : { SessionID: sessionId },
  });
  return JSON.stringify({ moduleName: 'UC_SO_GetAccounts', reqObj, version: 'Infra_V2.0' });
}

/** A Playwright `Request`, as far as the session sniffer reads it. */
function request(url: string, postData: string | null) {
  return { url: () => url, postData: () => postData };
}

type FakeRequest = ReturnType<typeof request>;

/**
 * Locators as Playwright's are shaped: the actions are on `locator(...).first()` only, so an
 * action on a bare (strict) locator fails. `handle` answers every action; the timeout each call
 * passed is recorded, to check that every wait is finite.
 */
function locatorFactory(
  calls: string[],
  timed: [string, unknown][],
  handle: (action: string, selector: string, args: unknown[]) => unknown,
) {
  return (selector: string) => ({
    first: () => ({
      waitFor: async (options?: { state?: string; timeout?: number }) => {
        calls.push(`waitFor ${selector} ${options?.state}`);
        timed.push([`waitFor ${selector}`, options?.timeout]);
        return handle('waitFor', selector, [options]);
      },
      click: async (options?: { timeout?: number }) => {
        calls.push(`click ${selector}`);
        timed.push([`click ${selector}`, options?.timeout]);
        return handle('click', selector, [options]);
      },
      press: async (key: string, options?: { timeout?: number }) => {
        calls.push(`press ${selector} ${key}`);
        timed.push([`press ${selector}`, options?.timeout]);
        return handle('press', selector, [key, options]);
      },
      pressSequentially: async (text: string, options?: { delay?: number; timeout?: number }) => {
        calls.push(`pressSequentially ${selector} ${text} delay=${options?.delay}`);
        timed.push([`pressSequentially ${selector}`, options?.timeout]);
        return handle('pressSequentially', selector, [text, options]);
      },
      selectOption: async (value: string, options?: { timeout?: number }) => {
        calls.push(`selectOption ${selector} ${value}`);
        timed.push([`selectOption ${selector}`, options?.timeout]);
        return handle('selectOption', selector, [value, options]);
      },
      evaluate: async (
        fn: (element: unknown, arg: unknown) => unknown,
        arg?: unknown,
        options?: { timeout?: number },
      ) => {
        timed.push([`evaluate ${selector}`, options?.timeout]);
        return handle('evaluate', selector, [fn, arg]);
      },
    }),
    evaluateAll: async (fn: (elements: unknown[]) => unknown) =>
      handle('evaluateAll', selector, [fn]),
  });
}

type SubmitOutcome =
  | 'signed-in'
  | 'digitalfront'
  | 'invalid'
  | 'invalid-variant'
  | 'blocked'
  | 'change-password'
  | 'nothing';

/**
 * A fake sign-in page. `afterSubmit` says what the bank does once the form is submitted. `typing`
 * returns what a field holds after a typing attempt (lost keystrokes); `afterTyping` can change
 * the fields right after (a late re-render); `signedInAfterPolls` is for a person signing in by
 * hand: the page is signed in from that many `url()` reads on. A signed-in page makes its first
 * `Broker.svc` call, which the session sniffer reads off the `request` events.
 */
function fakeSignInPage({
  afterSubmit = 'signed-in' as SubmitOutcome,
  typing = (_selector: string, typed: string, _attempt: number) => typed,
  afterTyping = undefined as
    | ((selector: string, fields: Record<string, string>) => void)
    | undefined,
  signedInAfterPolls = undefined as number | undefined,
  attachSignedIn = true,
  sessionId = 'session-1' as string | null,
} = {}) {
  const calls: string[] = [];
  const timed: [string, unknown][] = [];
  const listeners = new Set<(request: FakeRequest) => void>();
  const fields: Record<string, string> = { [USERNAME]: '', [PASSWORD]: '' };
  const attempts: Record<string, number> = {};
  const selected = new Set<string>();
  let url = 'about:blank';
  let bodyText = '';
  let changePasswordForm = false;
  let urlReads = 0;
  let closed = false;

  const emitBrokerCall = () => {
    for (const listener of [...listeners]) {
      listener(request(`${LEUMI_BASE_URL}/uiapiproxy/other`, brokerBody('not-this-one')));
      listener(request(BROKER_URL, brokerBody(sessionId)));
    }
  };

  const locator = locatorFactory(calls, timed, (action, selector, args) => {
    if (action === 'click' && selector === SUBMIT) {
      switch (afterSubmit) {
        case 'signed-in':
          url = LEUMI_HOME_URL;
          emitBrokerCall();
          break;
        case 'digitalfront':
          url = DIGITALFRONT_URL;
          break;
        case 'invalid':
          bodyText = 'אחד או יותר מפרטי ההזדהות שמסרת שגויים';
          break;
        case 'invalid-variant':
          bodyText = 'אחד או יותר מפרטי ההזדהות שהוקלדו שגויים';
          break;
        case 'blocked':
          bodyText = 'המנוי חסום';
          break;
        case 'change-password':
          changePasswordForm = true;
          break;
        case 'nothing':
          break;
      }
    }
    if (action === 'press' && args[0] === 'Backspace' && selected.has(selector)) {
      // Backspace clears the field because the preceding `select()` selected its text.
      fields[selector] = '';
    }
    if (action === 'pressSequentially') {
      attempts[selector] = (attempts[selector] ?? 0) + 1;
      fields[selector] = typing(selector, args[0] as string, attempts[selector]);
      afterTyping?.(selector, fields);
    }
    if (action === 'evaluate') {
      // Runs the page function against an element that records what is done to it.
      const element = {
        get value() {
          calls.push(`read ${selector}`);
          return fields[selector];
        },
        select() {
          calls.push(`select ${selector}`);
          selected.add(selector);
        },
      };
      return (args[0] as (element: unknown) => unknown)(element);
    }
    return undefined;
  });

  const page = {
    goto: vi.fn(async (target: string, options: unknown) => {
      calls.push(`goto ${target} ${(options as { waitUntil?: string }).waitUntil}`);
      url = target === LEUMI_HOME_URL && !attachSignedIn ? LOGIN_URL : target;
    }),
    reload: vi.fn(async (options: unknown) => {
      calls.push(`reload ${(options as { waitUntil?: string }).waitUntil}`);
      if (url.includes('/eBanking/SO/SPA.aspx')) emitBrokerCall();
    }),
    url: vi.fn(() => {
      urlReads++;
      if (signedInAfterPolls !== undefined && urlReads >= signedInAfterPolls && url === LOGIN_URL) {
        url = LEUMI_HOME_URL;
        emitBrokerCall();
      }
      return url;
    }),
    locator: vi.fn(locator),
    waitForLoadState: vi.fn(async (state: string, options: unknown) => {
      calls.push(`waitForLoadState ${state}`);
      timed.push([`waitForLoadState ${state}`, (options as { timeout?: number })?.timeout]);
      throw new Error('Timeout 3000ms exceeded.');
    }),
    // The in-page outcome check runs here against a stand-in `document`.
    evaluate: vi.fn(async (fn: (arg: never) => unknown, arg: unknown) => {
      vi.stubGlobal('document', {
        querySelector: (selector: string) =>
          changePasswordForm && selector === 'form input[name="newPwd"]' ? {} : null,
        body: { innerText: bodyText },
      });
      try {
        return fn(arg as never);
      } finally {
        vi.unstubAllGlobals();
      }
    }),
    isClosed: vi.fn(() => closed),
    // Recorded apart from `calls`: Playwright runs the handler only when the overlay shows.
    addLocatorHandler: vi.fn(async (_locator: unknown, _handler: () => Promise<void>) => {}),
    on: vi.fn((event: string, listener: (request: FakeRequest) => void) => {
      if (event === 'request') listeners.add(listener);
    }),
    off: vi.fn((event: string, listener: (request: FakeRequest) => void) => {
      if (event === 'request') listeners.delete(listener);
    }),
  };
  return {
    page: page as unknown as Page,
    mock: page,
    calls,
    timed,
    close: () => void (closed = true),
    fields,
    listeners,
    submitted: () => calls.includes(`click ${SUBMIT}`),
  };
}

beforeEach(() => {
  vi.spyOn(console, 'debug').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('leumi login: credentials', () => {
  it('opens the sign-in page, waits for the form, types both fields, checks them, then submits', async () => {
    const { page, calls } = fakeSignInPage();

    await expect(login(page, credentials)).resolves.toBe('session-1');

    expect(calls).toEqual([
      `goto ${LOGIN_URL} domcontentloaded`,
      `waitFor ${USERNAME} visible`,
      `waitFor ${PASSWORD} visible`,
      'waitForLoadState networkidle',
      `click ${USERNAME}`,
      `select ${USERNAME}`,
      `press ${USERNAME} Backspace`,
      `pressSequentially ${USERNAME} user-name delay=40`,
      `read ${USERNAME}`,
      `click ${PASSWORD}`,
      `select ${PASSWORD}`,
      `press ${PASSWORD} Backspace`,
      `pressSequentially ${PASSWORD} pass-word delay=40`,
      `read ${PASSWORD}`,
      // The final check of both fields, just before the submit.
      `read ${USERNAME}`,
      `read ${PASSWORD}`,
      `click ${SUBMIT}`,
    ]);
  });

  it('closes the cookie banner whenever its overlay is in the way, from before the page loads', async () => {
    const { page, mock, calls } = fakeSignInPage();

    await expect(login(page, credentials)).resolves.toBe('session-1');

    // Registered before the first navigation, on the overlay that takes the clicks.
    expect(mock.addLocatorHandler).toHaveBeenCalledTimes(1);
    expect(mock.addLocatorHandler.mock.invocationCallOrder[0]).toBeLessThan(
      mock.goto.mock.invocationCallOrder[0]!,
    );
    expect(mock.locator).toHaveBeenCalledWith('.app-cookies-overlay');

    // What Playwright runs when the overlay shows: a click on the banner's close button.
    const handler = mock.addLocatorHandler.mock.calls[0]![1];
    calls.length = 0;
    await handler();
    expect(calls).toEqual(['click button.app-close-cookies-btn']);
  });

  it('types with key events (pressSequentially, 40 ms apart), never fill', async () => {
    // The fake's locators have no `fill`, so using it would fail the sign-in.
    const { page, fields } = fakeSignInPage();

    await login(page, credentials);

    expect(fields).toEqual({ [USERNAME]: 'user-name', [PASSWORD]: 'pass-word' });
  });

  it('takes the first match of every selector and gives every step a finite timeout', async () => {
    const { page, timed } = fakeSignInPage();

    await login(page, credentials);

    // A bare locator has no actions, so every call above went through `.first()`.
    expect(timed.length).toBeGreaterThan(0);
    for (const [step, timeout] of timed) {
      expect(timeout, step).toEqual(expect.any(Number));
      expect(Number.isFinite(timeout), step).toBe(true);
    }
    const timeouts = Object.fromEntries(timed);
    // The form has 60 s; the best-effort settle wait 3 s.
    expect(timeouts[`waitFor ${USERNAME}`]).toBe(60_000);
    expect(timeouts[`waitFor ${PASSWORD}`]).toBe(60_000);
    expect(timeouts['waitForLoadState networkidle']).toBe(3000);
  });

  it('does not fail when the network never goes idle', async () => {
    // The fake's `waitForLoadState` always times out.
    const { page, mock } = fakeSignInPage();

    await expect(login(page, credentials)).resolves.toBe('session-1');
    expect(mock.waitForLoadState).toHaveBeenCalledWith('networkidle', { timeout: 3000 });
  });

  it('retries typing when keystrokes were lost, and submits once', async () => {
    const { page, calls } = fakeSignInPage({
      typing: (selector, typed, attempt) =>
        selector === USERNAME && attempt === 1 ? typed.slice(0, 3) : typed,
    });

    await expect(login(page, credentials)).resolves.toBe('session-1');

    expect(calls.filter(call => call.startsWith(`pressSequentially ${USERNAME}`))).toHaveLength(2);
    expect(calls.filter(call => call === `click ${SUBMIT}`)).toHaveLength(1);
  });

  it('throws FORM_NOT_READY, without submitting, when a field keeps losing its value', async () => {
    const { page, calls, submitted } = fakeSignInPage({ typing: () => '' });

    const error = await login(page, credentials).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(LeumiLoginError);
    expect((error as LeumiLoginError).reason).toBe('FORM_NOT_READY');
    expect((error as LeumiLoginError).message).toBe(
      'The Leumi sign-in form did not keep the username after 3 tries; nothing was submitted',
    );
    expect(submitted()).toBe(false);
    expect(calls.filter(call => call.startsWith(`pressSequentially ${USERNAME}`))).toHaveLength(3);
    // Never got as far as the password.
    expect(calls.some(call => call.startsWith(`pressSequentially ${PASSWORD}`))).toBe(false);
  });

  it('names the password when that is the field that did not stick, never its value', async () => {
    const { page, submitted } = fakeSignInPage({
      typing: (selector, typed) => (selector === PASSWORD ? typed.slice(1) : typed),
    });

    const error = (await login(page, credentials).catch((e: unknown) => e)) as LeumiLoginError;

    expect(error.reason).toBe('FORM_NOT_READY');
    expect(error.message).toContain('password');
    expect(error.message).not.toContain(credentials.password);
    expect(error.message).not.toContain(credentials.username);
    expect(submitted()).toBe(false);
  });

  it('throws FORM_NOT_READY, without submitting, when a late re-render clears a field that was right', async () => {
    const { page, submitted } = fakeSignInPage({
      afterTyping: (selector, fields) => {
        // Right after the password is typed, the form re-renders and loses the username.
        if (selector === PASSWORD) fields[USERNAME] = '';
      },
    });

    const error = (await login(page, credentials).catch((e: unknown) => e)) as LeumiLoginError;

    expect(error).toBeInstanceOf(LeumiLoginError);
    expect(error.reason).toBe('FORM_NOT_READY');
    expect(error.message).toBe(
      'The Leumi sign-in form changed after it was filled in; nothing was submitted',
    );
    expect(submitted()).toBe(false);
  });

  it('removes the request listener when the sign-in fails before submitting', async () => {
    const { page, listeners } = fakeSignInPage({ typing: () => '' });

    await login(page, credentials).catch(() => undefined);

    expect(listeners.size).toBe(0);
  });
});

describe('leumi login: outcomes', () => {
  const rejected = async (afterSubmit: SubmitOutcome) => {
    const { page, listeners } = fakeSignInPage({ afterSubmit });
    const error = await login(page, credentials).catch((e: unknown) => e);
    expect(listeners.size).toBe(0);
    return error as LeumiLoginError;
  };

  it('returns the session ID once the account home page is up, and removes the listener', async () => {
    const { page, listeners, mock } = fakeSignInPage();

    await expect(login(page, credentials)).resolves.toBe('session-1');

    expect(listeners.size).toBe(0);
    expect(mock.off).toHaveBeenCalledTimes(1);
  });

  it.each([['invalid'], ['invalid-variant']] as const)(
    'reports INVALID_CREDENTIALS when the bank rejects the details (%s wording)',
    async afterSubmit => {
      const error = await rejected(afterSubmit);

      expect(error).toBeInstanceOf(LeumiLoginError);
      expect(error.reason).toBe('INVALID_CREDENTIALS');
      expect(error.message).toBe('Leumi rejected the username or password');
    },
  );

  it('reports ACCOUNT_BLOCKED', async () => {
    const error = await rejected('blocked');

    expect(error.reason).toBe('ACCOUNT_BLOCKED');
    expect(error.message).toBe('Leumi reports this user as blocked');
  });

  it('reports CHANGE_PASSWORD_REQUIRED', async () => {
    const error = await rejected('change-password');

    expect(error.reason).toBe('CHANGE_PASSWORD_REQUIRED');
    expect(error.message).toBe('Leumi requires a new password; set one on the site and try again');
  });

  it('reports UNSUPPORTED_SITE when the account opens in the digitalfront site', async () => {
    const error = await rejected('digitalfront');

    expect(error.reason).toBe('UNSUPPORTED_SITE');
    expect(error.message).toBe(
      'This account opens in Leumi\'s new "digitalfront" site, which this scraper does not read yet',
    );
  });

  it('reports TIMEOUT when a person does not sign in within manualLoginTimeoutMs', async () => {
    const { page, listeners, submitted } = fakeSignInPage();

    const error = (await login(page, undefined, { manualLoginTimeoutMs: 0 }).catch(
      (e: unknown) => e,
    )) as LeumiLoginError;

    expect(error).toBeInstanceOf(LeumiLoginError);
    expect(error.reason).toBe('TIMEOUT');
    expect(error.message).toBe('Timed out waiting for the Leumi sign-in to finish');
    expect(submitted()).toBe(false);
    expect(listeners.size).toBe(0);
  });

  it('checks the page for the outcome with one object argument (Playwright takes one)', async () => {
    const { page, mock } = fakeSignInPage({ afterSubmit: 'blocked' });

    await login(page, credentials).catch(() => undefined);

    const [, arg] = mock.evaluate.mock.calls[0]!;
    expect(arg).toEqual({
      changePasswordSelector: 'form input[name="newPwd"]',
      invalidTexts: expect.arrayContaining(['אחד או יותר מפרטי ההזדהות שמסרת שגויים']),
      blockedText: 'המנוי חסום',
    });
  });

  it('survives a navigation in the middle of a check, and looks again', async () => {
    const { page, mock } = fakeSignInPage({ afterSubmit: 'nothing', signedInAfterPolls: 3 });
    mock.evaluate.mockRejectedValueOnce(new Error('Execution context was destroyed'));

    // `afterSubmit: 'nothing'` with credentials would wait 90 s, so this is the manual path.
    await expect(login(page, undefined, { manualLoginTimeoutMs: 10_000 })).resolves.toBe(
      'session-1',
    );
  });
});

describe('leumi login: manual sign-in (no credentials)', () => {
  it('fails at once, with the page error, when the page is closed during the wait', async () => {
    const { page, mock, close, listeners } = fakeSignInPage();
    mock.evaluate.mockImplementationOnce(async () => {
      close();
      throw new Error(CLOSED);
    });

    // A long timeout: polling on would take this long to end.
    await expect(login(page, undefined, { manualLoginTimeoutMs: 60_000 })).rejects.toThrow(CLOSED);
    expect(listeners.size).toBe(0);
  });

  it('opens the sign-in page and types and submits nothing, then carries on once signed in', async () => {
    const { page, calls, fields } = fakeSignInPage({ signedInAfterPolls: 2 });

    await expect(login(page, undefined, { manualLoginTimeoutMs: 10_000 })).resolves.toBe(
      'session-1',
    );

    expect(calls).toEqual([
      `goto ${LOGIN_URL} domcontentloaded`,
      `waitFor ${USERNAME} visible`,
      `waitFor ${PASSWORD} visible`,
    ]);
    expect(fields).toEqual({ [USERNAME]: '', [PASSWORD]: '' });
  });

  it('is what leumi() does without credentials, passing manualLoginTimeoutMs on', async () => {
    const { page } = fakeSignInPage();

    const error = (await leumi(page, undefined, { manualLoginTimeoutMs: 0 }).catch(
      (e: unknown) => e,
    )) as LeumiLoginError;

    expect(error.reason).toBe('TIMEOUT');
  });
});

describe('leumi attachToSignedInPage', () => {
  it('reloads the account home page and reads the session ID off its first API call', async () => {
    const { page, calls, listeners } = fakeSignInPage();

    await expect(attachToSignedInPage(page)).resolves.toBe('session-1');

    expect(calls).toEqual([`goto ${LEUMI_HOME_URL} domcontentloaded`, 'reload domcontentloaded']);
    expect(listeners.size).toBe(0);
  });

  it('reports TIMEOUT, naming where it landed, when the page is not signed in', async () => {
    const { page, listeners } = fakeSignInPage({ attachSignedIn: false });

    const error = (await attachToSignedInPage(page).catch((e: unknown) => e)) as LeumiLoginError;

    expect(error).toBeInstanceOf(LeumiLoginError);
    expect(error.reason).toBe('TIMEOUT');
    expect(error.message).toBe(`Not signed in to Leumi (landed on ${LOGIN_URL})`);
    expect(listeners.size).toBe(0);
  });

  it('is what leumi() does with alreadySignedIn, whatever the credentials: nothing is typed', async () => {
    const { page, calls } = fakeSignInPage();

    await expect(leumi(page, credentials, { alreadySignedIn: true })).resolves.toBeDefined();

    expect(calls).toEqual([`goto ${LEUMI_HOME_URL} domcontentloaded`, 'reload domcontentloaded']);
  });
});

describe('leumi captureSessionId', () => {
  const fakeListenerPage = () => {
    const listeners = new Set<(request: FakeRequest) => void>();
    const page = {
      on: vi.fn((_event: string, listener: (request: FakeRequest) => void) => {
        listeners.add(listener);
      }),
      off: vi.fn((_event: string, listener: (request: FakeRequest) => void) => {
        listeners.delete(listener);
      }),
    };
    const emit = (r: FakeRequest) => [...listeners].forEach(listener => listener(r));
    return { page: page as unknown as Page, mock: page, listeners, emit };
  };

  it('resolves with the session ID of the first Broker.svc request that carries one', async () => {
    const { page, emit } = fakeListenerPage();

    const sessionId = await captureSessionId(page, async () => {
      emit(request(`${LEUMI_BASE_URL}/somewhere/else`, brokerBody('wrong-url')));
      emit(request(BROKER_URL, null));
      emit(request(BROKER_URL, 'not json'));
      emit(request(BROKER_URL, JSON.stringify({ reqObj: 'not json either' })));
      emit(request(BROKER_URL, brokerBody(null)));
      emit(request(BROKER_URL, brokerBody('the-one')));
      emit(request(BROKER_URL, brokerBody('a-later-one')));
    });

    expect(sessionId).toBe('the-one');
  });

  it('reads the ID synchronously off postData(), so no request is missed to a late await', async () => {
    const { page, emit } = fakeListenerPage();
    const postData = vi.fn(() => brokerBody('sync'));

    const sessionId = await captureSessionId(page, async () => {
      emit({ url: () => BROKER_URL, postData });
    });

    expect(sessionId).toBe('sync');
    expect(postData).toHaveBeenCalledTimes(1);
  });

  it('listens with page.on("request") and removes that very listener once it has the ID', async () => {
    const { page, mock, listeners, emit } = fakeListenerPage();

    await captureSessionId(page, async () => {
      emit(request(BROKER_URL, brokerBody('id')));
    });

    expect(mock.on).toHaveBeenCalledWith('request', expect.any(Function));
    expect(mock.off).toHaveBeenCalledWith('request', mock.on.mock.calls[0]![1]);
    expect(listeners.size).toBe(0);
  });

  it('starts listening before it runs the trigger', async () => {
    const { page, mock } = fakeListenerPage();
    let listening = false;

    await captureSessionId(page, async () => {
      listening = mock.on.mock.calls.length === 1;
      throw new Error('stop here');
    }).catch(() => undefined);

    expect(listening).toBe(true);
  });

  it('times out with a clear error when no request carries an ID, and removes the listener', async () => {
    const { page, listeners, emit } = fakeListenerPage();

    const result = captureSessionId(
      page,
      async () => {
        emit(request(BROKER_URL, brokerBody(null)));
      },
      20,
    );

    await expect(result).rejects.toThrow(
      'Timed out waiting for the Leumi site to call its API; no session ID captured. The page may not be signed in.',
    );
    expect(listeners.size).toBe(0);
  });

  it('rethrows the trigger failure, removes the listener and leaves no timer to reject later', async () => {
    const unhandled = trackUnhandledRejections();
    const { page, listeners } = fakeListenerPage();

    await expect(
      captureSessionId(
        page,
        async () => {
          throw new Error(CLOSED);
        },
        30,
      ),
    ).rejects.toThrow(CLOSED);

    expect(listeners.size).toBe(0);
    // Past the (cleared) timeout: it must not fire a rejection nobody awaits.
    await new Promise(resolve => setTimeout(resolve, 60));
    await unhandled.expectNone();
  });

  it('does not leave the trigger unhandled when the timeout wins and the trigger fails after it', async () => {
    const unhandled = trackUnhandledRejections();
    const { page, listeners } = fakeListenerPage();
    const trigger = deferred();

    const result = captureSessionId(page, () => trigger.promise, 20);
    await expect(result).rejects.toThrow('Timed out waiting for the Leumi site');
    // The page goes away after the timeout already won.
    trigger.reject(new Error(CLOSED));

    expect(listeners.size).toBe(0);
    await unhandled.expectNone();
  });
});

describe('leumi in-page requests', () => {
  it('callBroker passes evaluate one object argument, and decodes jsonResp', async () => {
    const evaluate = vi.fn(async (_fn: unknown, _arg: unknown) => ({
      status: 200,
      contentType: 'application/json',
      text: JSON.stringify({ ProcessRequestResult: 0, jsonResp: JSON.stringify({ ok: 1 }) }),
    }));
    const page = { evaluate } as unknown as Page;

    const result = await callBroker(page, 'sess', { module: 'UC_SO_GetAccounts', state: 'S' });

    expect(result).toEqual({ ok: 1 });
    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(evaluate.mock.calls[0]).toHaveLength(2);
    const arg = evaluate.mock.calls[0]![1] as { url: string; body: string };
    expect(arg.url).toBe(BROKER_URL);
    expect(JSON.parse(JSON.parse(arg.body).reqObj).SessionHeader).toEqual({
      SessionID: 'sess',
      FIID: 'Leumi',
    });
  });

  it('getJson passes evaluate the URL alone, and answers null on 204', async () => {
    const evaluate = vi.fn(async (_fn: unknown, _arg: unknown) => ({
      status: 204,
      contentType: null,
      text: '',
    }));
    const page = { evaluate } as unknown as Page;

    await expect(getJson(page, '/x/y')).resolves.toBeNull();

    expect(evaluate.mock.calls[0]![1]).toBe(`${LEUMI_BASE_URL}/x/y`);
  });
});

// ---------------------------------------------------------------------------------------------
// Foreign-currency page
// ---------------------------------------------------------------------------------------------

const FOREIGN_URL = `${LEUMI_BASE_URL}/eBanking/ForeignCurrency/DisplayForeignAccountsActivity.aspx`;
const ACCOUNTS = '#ddlAccounts_m_ddl';
const PERIOD = '#ddlTransactionPeriod';
const FROM_DATE = '#dtFromDate_textBox';
const TO_DATE = '#dtToDate_textBox';
const FOREIGN_SUBMIT = '#btnDisplayDates';
const RESULT = '#ctlActivityTable, #NOINFORMATIONREGIONSERVERSIDEERROR';
const account = { value: '2', label: 'דולר ארה"ב ... 12345/67 094 דולר ארה"ב' };
const range = { fromDate: new Date(2020, 0, 1), toDate: new Date(2026, 10, 26) };

type SubmitResult = 'navigates' | 'rejected' | 'click-fails' | 'manual';

/**
 * A fake foreign-currency page. A new-document waiter (`waitForEvent('load')`) settles when the
 * action that posts the form happens: `submit` says what the form does (`navigates`; `rejected`: a
 * validation message shows and nothing navigates; `click-fails`; `manual`: nothing happens until
 * the test calls `emit`, which fires an event at the waiters of that name), and `select` what
 * choosing an account does (`navigates`, or `never`: no post-back comes). The waiters that lose
 * reject a tick after the winner (as Playwright's do when the page goes away); one that nobody
 * handles fails the run.
 */
function fakeForeignPage({
  submit = 'navigates' as SubmitResult,
  select = 'navigates' as 'navigates' | 'never',
  selected = '1',
  landedOn = FOREIGN_URL,
  selectFails = false,
} = {}) {
  const calls: string[] = [];
  const timed: [string, unknown][] = [];
  const waiters: { event: string; waiter: ReturnType<typeof deferred<void>> }[] = [];
  const selectOptions: unknown[] = [];
  const validation = deferred<{ jsonValue: () => Promise<string> }>();
  let validationStarted = false;

  /** Settles the newest navigation waiter one tick later, after the action has returned. */
  const settleLatestWaiter = (how: 'resolve' | 'reject') => {
    const { event, waiter } = waiters.at(-1)!;
    void flush().then(() => {
      // Only a `load` is a new document: other events do not settle the wait.
      if (how === 'resolve' && event === 'load') waiter.resolve();
      else if (how === 'reject') waiter.reject(new Error(CLOSED));
    });
  };

  const locator = locatorFactory(calls, timed, (action, selector, args) => {
    if (action === 'selectOption') selectOptions.push([selector, args[1]]);
    if (action === 'selectOption' && selector === ACCOUNTS) {
      if (selectFails) {
        // The page is gone: the click's error, and the waiter's, a tick later.
        settleLatestWaiter('reject');
        throw new Error(CLOSED);
      }
      selected = args[0] as string;
      settleLatestWaiter(select === 'navigates' ? 'resolve' : 'reject');
    }
    if (action === 'click' && selector === FOREIGN_SUBMIT) {
      if (submit === 'click-fails') {
        settleLatestWaiter('reject');
        throw new Error(CLOSED);
      }
      if (submit === 'manual') {
        // Nothing yet.
      } else if (submit === 'navigates') {
        settleLatestWaiter('resolve');
        // The validation poll loses; it fails later, when the page goes away.
        void flush()
          .then(flush)
          .then(() => validation.reject(new Error(CLOSED)));
      } else {
        settleLatestWaiter('reject');
        validation.resolve({ jsonValue: async () => 'טווח התאריכים אינו חוקי' });
      }
    }
    if (action === 'evaluate' && selector === ACCOUNTS) return selected;
    if (action === 'evaluate') calls.push(`fill ${selector} ${args[1] as string}`);
    if (action === 'evaluateAll') {
      const options = [
        { value: '', textContent: 'בחר' },
        { value: '2', textContent: '‎דולר ארה"ב  ... 12345/67 094' },
      ];
      return (args[0] as (elements: unknown[]) => unknown)(options);
    }
    return undefined;
  });

  const page = {
    goto: vi.fn(async (_url: string, options: unknown) => {
      calls.push(`goto ${(options as { waitUntil?: string }).waitUntil}`);
      timed.push(['goto', (options as { timeout?: number }).timeout]);
    }),
    url: vi.fn(() => landedOn),
    locator: vi.fn(locator),
    waitForLoadState: vi.fn(async (state: string, options?: { timeout?: number }) => {
      calls.push(`waitForLoadState ${state}`);
      timed.push([`waitForLoadState ${state}`, options?.timeout]);
      if (state === 'networkidle') throw new Error('Timeout 5000ms exceeded.');
    }),
    waitForEvent: vi.fn((event: string, options: { timeout?: number }) => {
      calls.push(`start navigation wait (${event})`);
      timed.push([`waitForEvent ${event}`, options.timeout]);
      const waiter = deferred();
      waiters.push({ event, waiter });
      return waiter.promise;
    }),
    waitForFunction: vi.fn(async (_fn: unknown, _arg: unknown, options: { timeout?: number }) => {
      validationStarted = true;
      calls.push('start validation wait');
      timed.push(['waitForFunction', options.timeout]);
      return validation.promise;
    }),
    evaluate: vi.fn(async (_fn: unknown, arg?: unknown): Promise<unknown> => {
      if (arg === undefined) return '26/11/2024 00:00:00';
      return {
        selectedAccount: selected,
        currencyLabel: 'דולר ארה"ב',
        asOfDate: '26/11/26',
        balance: '1,234.56',
        lastActionDate: '07/07/26',
        fromDate: '27/11/24',
        toDate: '26/11/26',
        headers: ['תאריך', 'תיאור', 'אסמכתא', 'חובה', 'זכות', 'יתרה'],
        rows: [['07/07/26', 'המרה-אינטרנט', '700000001', '10.00', '', '1,234.56']],
      };
    }),
  };
  return {
    page: page as unknown as Page,
    mock: page,
    calls,
    timed,
    selectOptions,
    /** Fires an event at the waiters of that name. */
    emit: (event: string) => waiters.filter(w => w.event === event).forEach(w => w.waiter.resolve()),
    validationStarted: () => validationStarted,
  };
}

describe('leumi foreign-currency accounts', () => {
  it('opens the page, waits for it to load (best-effort idle), and lists the drop-down entries', async () => {
    const { page, calls } = fakeForeignPage();

    await expect(getForeignAccounts(page)).resolves.toEqual([
      { value: '2', label: 'דולר ארה"ב ... 12345/67 094' },
    ]);

    expect(calls).toEqual(['goto load', 'waitForLoadState networkidle']);
  });

  it('fails when the page did not open', async () => {
    const { page } = fakeForeignPage({ landedOn: `${LEUMI_BASE_URL}/authenticate/logon` });

    await expect(getForeignAccounts(page)).rejects.toThrow(
      `Leumi foreign-currency page did not open (landed on ${LEUMI_BASE_URL}/authenticate/logon)`,
    );
  });
});

describe('leumi foreign-currency transactions', () => {
  let unhandled: ReturnType<typeof trackUnhandledRejections>;
  beforeEach(() => {
    unhandled = trackUnhandledRejections();
  });
  afterEach(async () => {
    await unhandled.expectNone();
  });

  it('selects the account, fills the dates, submits, then reads the table', async () => {
    const { page, calls } = fakeForeignPage();

    const result = await getForeignTransactions(page, account, range, true);

    expect(result.isValid).toBe(true);
    expect(result.data.transactions).toHaveLength(1);
    expect(result.data.currency).toBe('USD');
    expect(calls).toEqual([
      'goto load',
      'waitForLoadState networkidle',
      `waitFor ${ACCOUNTS} attached`,
      'start navigation wait (load)',
      `selectOption ${ACCOUNTS} 2`,
      'waitForLoadState networkidle',
      `selectOption ${PERIOD} 3`,
      `waitFor ${FROM_DATE} visible`,
      // Clamped to the day after the page's own cut-off (26/11/2024).
      `fill ${FROM_DATE} 27/11/24`,
      `waitFor ${TO_DATE} visible`,
      `fill ${TO_DATE} 26/11/26`,
      // The waiter starts before the submit is clicked.
      'start navigation wait (load)',
      `click ${FOREIGN_SUBMIT}`,
      'start validation wait',
      'waitForLoadState networkidle',
      `waitFor ${RESULT} attached`,
    ]);
  });

  it('does not select (or wait for a post-back) when the account is already showing', async () => {
    const { page, calls } = fakeForeignPage({ selected: '2' });

    await getForeignTransactions(page, account, range, true);

    expect(calls.some(call => call.startsWith(`selectOption ${ACCOUNTS}`))).toBe(false);
    expect(calls.filter(call => call.startsWith('start navigation wait'))).toHaveLength(1);
  });

  it('waits for the page `load` event, which only a new main-frame document fires', async () => {
    const { page, mock } = fakeForeignPage();

    await getForeignTransactions(page, account, range, true);

    expect(mock.waitForEvent).toHaveBeenCalledTimes(2);
    for (const [event, options] of mock.waitForEvent.mock.calls) {
      expect(event).toBe('load');
      expect(options).toEqual({ timeout: 60_000 });
    }
    // No Puppeteer-style `networkidle2`, and no `waitForNavigation` (racy, deprecated).
    expect(mock).not.toHaveProperty('waitForNavigation');
  });

  it('is not satisfied by a same-document navigation (hash, pushState), only by a new document', async () => {
    const { page, emit, calls } = fakeForeignPage({ submit: 'manual' });
    let settled = false;
    const result = getForeignTransactions(page, account, range, true).finally(() => {
      settled = true;
    });
    while (!calls.includes('start validation wait')) await flush();

    // A same-document navigation fires `framenavigated`, never `load`.
    emit('framenavigated');
    await flush();
    await flush();
    expect(settled).toBe(false);

    emit('load');
    await expect(result).resolves.toMatchObject({ isValid: true });
  });

  it('chooses the drop-downs with force, as Puppeteer\'s select did (no visibility checks)', async () => {
    const { page, selectOptions } = fakeForeignPage();

    await getForeignTransactions(page, account, range, true);

    expect(selectOptions).toEqual([
      [ACCOUNTS, { force: true, timeout: 30_000 }],
      [PERIOD, { force: true, timeout: 30_000 }],
    ]);
  });

  it('gives every wait a finite timeout, keeping the 60 s of the page load and the post-back', async () => {
    const { page, timed } = fakeForeignPage();

    await getForeignTransactions(page, account, range, true);

    for (const [step, timeout] of timed) {
      expect(timeout, step).toEqual(expect.any(Number));
      expect(Number.isFinite(timeout), step).toBe(true);
    }
    const byStep = new Map(timed);
    expect(byStep.get('goto')).toBe(60_000);
    expect(byStep.get('waitForEvent load')).toBe(60_000);
    expect(byStep.get('waitForFunction')).toBe(65_000);
    expect(byStep.get('waitForLoadState networkidle')).toBe(5000);
  });

  it('passes evaluate one object argument', async () => {
    const { page, mock } = fakeForeignPage();

    await getForeignTransactions(page, account, range, true);

    const [, arg] = mock.evaluate.mock.calls.find(([, a]) => a !== undefined)!;
    expect(arg).toEqual({
      accountsSelector: ACCOUNTS,
      tableSelector: '#ctlActivityTable',
      fromSelector: FROM_DATE,
      toSelector: TO_DATE,
    });
  });

  it('reports a rejected date range, and the navigation waiter that loses fails quietly', async () => {
    const { page, calls } = fakeForeignPage({ submit: 'rejected' });

    await expect(getForeignTransactions(page, account, range, true)).rejects.toThrow(
      'Leumi rejected the foreign-currency date range: טווח התאריכים אינו חוקי',
    );

    // The result table is never waited for.
    expect(calls.some(call => call.startsWith(`waitFor ${RESULT}`))).toBe(false);
  });

  it('leaves no unhandled rejection when the click fails and the waiter dies with the page', async () => {
    const { page, validationStarted } = fakeForeignPage({ submit: 'click-fails' });

    await expect(getForeignTransactions(page, account, range, true)).rejects.toThrow(CLOSED);

    // The validation poll is only started once the form is posted.
    expect(validationStarted()).toBe(false);
  });

  it('leaves no unhandled rejection when the validation poll loses and fails after the navigation won', async () => {
    const { page } = fakeForeignPage({ submit: 'navigates' });

    await expect(getForeignTransactions(page, account, range, true)).resolves.toBeDefined();
    // Past the tick at which the losing validation poll rejects.
    await flush();
    await flush();
  });

  it('carries on when the account choice posts nothing back (the account shown is checked later)', async () => {
    const { page } = fakeForeignPage({ select: 'never' });

    await expect(getForeignTransactions(page, account, range, true)).resolves.toMatchObject({
      isValid: true,
    });
  });

  it('leaves no unhandled rejection when choosing the account fails', async () => {
    const { page } = fakeForeignPage({ selectFails: true });

    await expect(getForeignTransactions(page, account, range, true)).rejects.toThrow(CLOSED);
  });

  it('fails when the page shows another account than the one asked for', async () => {
    const { page, mock } = fakeForeignPage();
    mock.evaluate.mockImplementation(async (_fn: unknown, arg?: unknown) =>
      arg === undefined ? '26/11/2024 00:00:00' : { selectedAccount: '9' },
    );

    await expect(getForeignTransactions(page, account, range, true)).rejects.toThrow(
      'Leumi foreign-currency page shows account 9, expected 2',
    );
  });
});
