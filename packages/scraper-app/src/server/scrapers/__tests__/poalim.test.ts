import { describe, expect, it, vi } from 'vitest';
import { OtpManager } from '../../otp-manager.js';
import { makePoalimIlsPayload } from '../../__tests__/fixtures/poalim.js';
import { scrapePoalim, scrapePoalimSession } from '../poalim.js';

const VALID_ACCOUNTS = [{ bankNumber: 12, branchNumber: 600, accountNumber: 100_000 }];

const VALID_ILS_DATA = makePoalimIlsPayload(100_000, 600);

const VALID_FOREIGN_DATA = {
  balancesAndLimitsDataList: [
    { currencySwiftCode: 'USD', currencyCode: 1, transactions: [] },
  ],
};

const VALID_SWIFT_DATA = { swiftsList: [] };

function makeScraper(overrides: Record<string, unknown> = {}) {
  return {
    getAccountsData: vi.fn().mockResolvedValue({ data: VALID_ACCOUNTS, isValid: true }),
    getILSTransactions: vi.fn().mockResolvedValue({ data: VALID_ILS_DATA, isValid: true }),
    getForeignTransactions: vi.fn().mockResolvedValue({ data: VALID_FOREIGN_DATA, isValid: true }),
    getForeignSwiftTransactions: vi.fn().mockResolvedValue({ data: VALID_SWIFT_DATA, isValid: true }),
    ...overrides,
  };
}

const CREDS = { id: 'src-1', userCode: 'user', password: 'pass' };
const noop = () => {};

vi.mock('@accounter/modern-poalim-scraper', () => ({
  init: vi.fn(),
}));

vi.mock('../../account-discovery.js', () => ({
  registerDiscoveredAccounts: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../vault-store.js', () => ({
  getVault: vi.fn().mockReturnValue({
    businesses: [{ id: 'biz-1', apiKey: 'key-1' }],
    accountRecords: [
      { id: 'rec-1', sourceId: 'src-1', sourceType: 'poalim', accountNumber: '600-100000', status: 'accepted', businessId: 'biz-1' },
    ],
  }),
}));

// The scraper's own error classes, real ones: the module above is mocked down to `init`.
const { MytradePageClosedError, MytradeSessionTimeoutError } = await vi.importActual<
  typeof import('@accounter/modern-poalim-scraper')
>('@accounter/modern-poalim-scraper');

/** What the scraper throws when the mytrade tab, or its browser, closes during the SPA's boot. */
const mytradeBootPageClosed = () =>
  new MytradePageClosedError(
    'Target page, context or browser has been closed: the mytrade page closed before it issued an API request.',
  );

async function getInitMock() {
  const mod = await import('@accounter/modern-poalim-scraper');
  return mod.init as ReturnType<typeof vi.fn>;
}

describe('scrapePoalim — happy path', () => {
  it('resolves with typed ILS, foreign, and swift payloads', async () => {
    const scraper = makeScraper();
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      hapoalim: vi.fn().mockResolvedValue(scraper),
      close: vi.fn().mockResolvedValue(undefined),
    });

    const result = await scrapePoalim(CREDS, new Date(), new Date(), true, new OtpManager(), noop);

    expect(result).toHaveLength(1);
    expect(result[0].ils!.retrievalTransactionData.accountNumber).toBe(100_000);
    expect(result[0].foreign).toBeDefined();
    expect(result[0].swift).toBeDefined();
  });

  it('calls close() even on success', async () => {
    const close = vi.fn().mockResolvedValue(undefined);
    const initMock = await getInitMock();
    initMock.mockResolvedValue({ hapoalim: vi.fn().mockResolvedValue(makeScraper()), close });

    await scrapePoalim(CREDS, new Date(), new Date(), true, new OtpManager(), noop);

    expect(close).toHaveBeenCalledOnce();
  });
});

describe('scrapePoalim — OTP path', () => {
  it('resolves with OTP when submitOtp is called after waitForOtp', async () => {
    const otpManager = new OtpManager();
    const emit = vi.fn();

    const scraper = makeScraper();
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      hapoalim: vi.fn().mockImplementation(async (_creds: unknown, opts: { otpCallback?: () => Promise<string> }) => {
        // Simulate scraper triggering OTP
        if (opts?.otpCallback) {
          // Resolve the OTP externally while waitForOtp is pending
          setTimeout(() => otpManager.submitOtp('src-1', '123456'), 10);
          const otp = await opts.otpCallback();
          expect(otp).toBe('123456');
        }
        return scraper;
      }),
      close: vi.fn().mockResolvedValue(undefined),
    });

    const result = await scrapePoalim(CREDS, new Date(), new Date(), true, otpManager, emit);

    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: 'otp-required', sourceId: 'src-1' }));
    expect(result).toHaveLength(1);
  });
});

describe('scrapePoalim — Unknown Error', () => {
  it('throws when hapoalim returns "Unknown Error"', async () => {
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      hapoalim: vi.fn().mockResolvedValue('Unknown Error'),
      close: vi.fn().mockResolvedValue(undefined),
    });

    await expect(
      scrapePoalim(CREDS, new Date(), new Date(), true, new OtpManager(), noop),
    ).rejects.toThrow('Hapoalim login failed');
  });

  it('calls close() even when Unknown Error is thrown', async () => {
    const close = vi.fn().mockResolvedValue(undefined);
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      hapoalim: vi.fn().mockResolvedValue('Unknown Error'),
      close,
    });

    await expect(scrapePoalim(CREDS, new Date(), new Date(), true, new OtpManager(), noop)).rejects.toThrow();
    expect(close).toHaveBeenCalledOnce();
  });
});

describe('scrapePoalim — schema validation failures are surfaced', () => {
  it('throws (not silently returns empty) when accounts data fails schema validation', async () => {
    // Regression: the scraper reports isValid:false with data:null on a failed validation.
    // Previously only `data` was read, so this looked like "no accounts" and the run reported
    // success with no data. It must now surface as an error instead.
    const scraper = makeScraper({
      getAccountsData: vi.fn().mockResolvedValue({
        data: null,
        isValid: false,
        errors: [{ message: 'expected array, received object' }],
      }),
    });
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      hapoalim: vi.fn().mockResolvedValue(scraper),
      close: vi.fn().mockResolvedValue(undefined),
    });

    await expect(
      scrapePoalim(CREDS, new Date(), new Date(), true, new OtpManager(), noop),
    ).rejects.toThrow('accounts data failed schema validation');
  });

  it('calls close() when a schema validation error is thrown', async () => {
    const close = vi.fn().mockResolvedValue(undefined);
    const scraper = makeScraper({
      getAccountsData: vi.fn().mockResolvedValue({ data: null, isValid: false, errors: [] }),
    });
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      hapoalim: vi.fn().mockResolvedValue(scraper),
      close,
    });

    await expect(
      scrapePoalim(CREDS, new Date(), new Date(), true, new OtpManager(), noop),
    ).rejects.toThrow();
    expect(close).toHaveBeenCalledOnce();
  });
});

describe('scrapePoalim — deposits tax events', () => {
  const DEPOSITS_CREDS = { ...CREDS, options: { fetchDepositsTaxEvents: true } };

  it('turns a failed tax-collection fetch into a warning and keeps the other payloads', async () => {
    const scraper = makeScraper({
      getDepositsTaxCollection: vi.fn().mockRejectedValue(new Error('HTTP 404')),
    });
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      hapoalim: vi.fn().mockResolvedValue(scraper),
      close: vi.fn().mockResolvedValue(undefined),
    });

    const result = await scrapePoalim(
      DEPOSITS_CREDS,
      new Date(),
      new Date(),
      true,
      new OtpManager(),
      noop,
    );

    expect(result).toHaveLength(1);
    expect(result[0].ils).not.toBeNull();
    expect(result[0].depositTaxEvents).toBeNull();
    expect(result[0].depositTaxEventsWarning).toMatch(
      /^Poalim deposits tax events could not be fetched for account .+ and were NOT uploaded: HTTP 404$/,
    );
  });

  // Synthetic fixtures only — never lifted from a real bank capture.
  const taxEvent = (executingDate: number) => ({
    eventSerialNumber: 1,
    executingDate,
    actionTypeDescription: 'משיכה',
    taxEventAmount: 10,
    debitAmount: 2.5,
    crditAmount: 0,
    formattedExecutingDate: null,
    shortProductName: null,
    taxActionTypeDescription: null,
    debitCurrencyShortedDescription: null,
    additionalInformationExistenceSwitch: null,
  });
  const taxCollection = (result: unknown) => ({
    getDepositsTaxCollection: vi.fn().mockResolvedValue(result),
  });

  it('skips a tax-collection response that could not be read, says it was not uploaded, and goes on', async () => {
    const [result] = await runWith(
      taxCollection({
        data: null,
        isValid: false,
        errors: ['savingsAndCurrentProductsTaxEvents: Invalid input'],
      }),
      DEPOSITS_CREDS,
    );

    expect(result.ils).toEqual(VALID_ILS_DATA);
    expect(result.depositTaxEvents).toBeNull();
    expect(result.depositTaxEventsWarning).toBe(
      "Poalim deposits tax events for account 600-100000 were NOT uploaded: the bank's response could not be read (savingsAndCurrentProductsTaxEvents: Invalid input). The next scrape fetches them again.",
    );
  });

  it('uploads settled events whose shape changed, and joins the warnings', async () => {
    const [result] = await runWith(
      taxCollection({
        data: { savingsAndCurrentProductsTaxEvents: [taxEvent(20_260_101), taxEvent(29_991_231)] },
        isValid: false,
        errors: ['savingsAndCurrentProductsTaxEvents[0].newField: unrecognized key'],
      }),
      DEPOSITS_CREDS,
    );

    expect(result.depositTaxEvents?.savingsAndCurrentProductsTaxEvents).toEqual([
      taxEvent(20_260_101),
    ]);
    expect(result.depositTaxEventsWarning).toBe(
      'Poalim deposits tax events changed shape for account 600-100000; the data still uploads: savingsAndCurrentProductsTaxEvents[0].newField: unrecognized key; 1 deposit tax event(s) dated today or later were skipped; they upload on the next scrape',
    );
  });
});

describe('scrapePoalim — securities info', () => {
  const SECURITIES_CREDS = { ...CREDS, options: { fetchSecurities: true } };
  const SECURITIES_INFO = {
    View: {
      Meta: { '-AsOfDate': '2026-01-08T18:00:00+02:00', Security: [] },
      Account: { AccountPosition: { Balance: [{ EquityNumber: '99000001', NewField: 1 }] } },
    },
  };

  async function run(securitiesInfoResult: unknown) {
    const scraper = makeScraper({
      // An Error is thrown by the fetch rather than returned.
      getSecuritiesInfo:
        securitiesInfoResult instanceof Error
          ? vi.fn().mockRejectedValue(securitiesInfoResult)
          : vi.fn().mockResolvedValue(securitiesInfoResult),
      getSecuritiesTransactions: vi.fn().mockResolvedValue({ data: null, isValid: true }),
    });
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      hapoalim: vi.fn().mockResolvedValue(scraper),
      close: vi.fn().mockResolvedValue(undefined),
    });
    return scrapePoalim(SECURITIES_CREDS, new Date(), new Date(), true, new OtpManager(), noop);
  }

  it('keeps the data of a response whose shape changed, and warns with the issues', async () => {
    const result = await run({
      data: SECURITIES_INFO,
      isValid: false,
      errors: ['View.Account.AccountPosition.Balance[0].NewField: unrecognized key'],
    });

    expect(result).toHaveLength(1);
    expect(result[0].securitiesInfo).toEqual(SECURITIES_INFO);
    expect(result[0].securitiesInfoWarning).toBe(
      'Poalim securities info changed shape for account 600-100000; the data still uploads: View.Account.AccountPosition.Balance[0].NewField: unrecognized key',
    );
  });

  it('still only warns when the holdings could not be read and View.Account is null', async () => {
    const data = { View: { Meta: SECURITIES_INFO.View.Meta, Account: null } };
    const result = await run({
      data,
      isValid: false,
      errors: [
        'View.Account: the holdings could not be read, so View.Account is null and this response carries no holdings.',
        'View.Account.AccountPosition.Balance[0].EquityNumber: Invalid input: expected string, received number',
      ],
    });

    expect(result).toHaveLength(1);
    expect(result[0].securitiesInfo).toEqual(data);
    expect(result[0].securitiesInfoWarning).toMatch(
      /^Poalim securities info changed shape for account 600-100000; the data still uploads: View\.Account: the holdings could not be read/,
    );
  });

  it('has no warning when the response is valid', async () => {
    const result = await run({ data: SECURITIES_INFO, isValid: true, errors: null });

    expect(result[0].securitiesInfo).toEqual(SECURITIES_INFO);
    expect(result[0]).not.toHaveProperty('securitiesInfoWarning');
  });

  it('skips a response with no usable data, warning, and keeps the rest of the scrape', async () => {
    const result = await run({ data: null, isValid: false, errors: ['View.Meta: Invalid input'] });

    expect(result).toHaveLength(1);
    expect(result[0].securitiesInfo).toBeNull();
    expect(result[0].securitiesInfoWarning).toBe(
      'Poalim securities info could not be read for account 600-100000 and was NOT uploaded: View.Meta: Invalid input',
    );
    expect(result[0].ils).not.toBeNull();
  });

  it('skips, warning, a response the upload schema rejects', async () => {
    const result = await run({
      data: { View: { Meta: { '-AsOfDate': '2026-01-08T18:00:00+02:00', Security: [{ '-Key': 5 }] } } },
      isValid: false,
      errors: ['x'],
    });

    expect(result[0].securitiesInfo).toBeNull();
    expect(result[0].securitiesInfoWarning).toMatch(
      /^Poalim securities info could not be read for account 600-100000 and was NOT uploaded: /,
    );
  });

  it.each([
    ['a network failure', new Error('net::ERR_CONNECTION_RESET')],
    [
      'a mytrade session that would not start',
      Object.assign(new Error('The mytrade SPA made no API call'), {
        name: 'MytradeSessionTimeoutError',
      }),
    ],
  ])('skips, warning that nothing was uploaded, when the fetch throws %s', async (_label, error) => {
    const result = await run(error);

    expect(result).toHaveLength(1);
    expect(result[0].securitiesInfo).toBeNull();
    expect(result[0].securitiesInfoWarning).toBe(
      `Poalim securities info could not be fetched for account 600-100000 and was NOT uploaded: ${error.message}`,
    );
    expect(result[0].ils).not.toBeNull();
  });

  it.each([
    [
      'TargetClosedError',
      Object.assign(new Error('page.evaluate: Target page, context or browser has been closed'), {
        name: 'TargetClosedError',
      }),
    ],
    ['a plain error with its message', new Error('Target page, context or browser has been closed')],
    ['the browser closed by close()', new Error('The shared browser was closed by close()')],
    ['the mytrade tab closed during its boot', mytradeBootPageClosed()],
  ])('still fails the scrape when the browser is gone (%s)', async (_label, error) => {
    await expect(run(error)).rejects.toThrow(error.message);
  });

  it('only warns when the mytrade boot timed out with the browser still open', async () => {
    const error = new MytradeSessionTimeoutError(
      'Timed out waiting for the mytrade SPA to issue an API request; no session header captured.',
    );
    const result = await run(error);

    expect(result).toHaveLength(1);
    expect(result[0].securitiesInfo).toBeNull();
    expect(result[0].securitiesInfoWarning).toBe(
      `Poalim securities info could not be fetched for account 600-100000 and was NOT uploaded: ${error.message}`,
    );
    expect(result[0].ils).not.toBeNull();
  });

  it('has no warning when the response was empty', async () => {
    const result = await run({ data: null, isValid: true, errors: null });

    expect(result[0].securitiesInfo).toBeNull();
    expect(result[0]).not.toHaveProperty('securitiesInfoWarning');
  });

  it("reads the holdings snapshot from the scraper's View.Account", async () => {
    const data = {
      View: {
        Meta: SECURITIES_INFO.View.Meta,
        Account: {
          AccountPosition: {
            // Every field the server stores is there; invented figures.
            Balance: [
              {
                EquityNumber: '99000001',
                OnlineNV: 7,
                MorningNV: 7,
                LastRate: 100,
                BaseRate: 99,
                OnlineVL: 7,
                OnlineNisVL: 7,
                AveragePrice: 90,
                AveragePriceVL: 6.3,
                CurrencyCode: 'ILS',
                Source: 'TA',
                SubAccount: '',
                DelayInMin: 0,
              },
            ],
          },
        },
      },
    };
    const result = await run({ data, isValid: true, errors: null });

    expect(result[0].securityBalances?.snapshot).toMatchObject({
      bankNumber: 12,
      branchNumber: 600,
      accountNumber: 100_000,
      balances: [{ securityKey: '99000001', units: 7 }],
    });
  });

  it('takes no holdings snapshot when the holdings could not be read', async () => {
    const data = { View: { Meta: SECURITIES_INFO.View.Meta, Account: null } };
    const result = await run({ data, isValid: false, errors: ['View.Account: unreadable'] });

    expect(result[0].securityBalances).toEqual({
      snapshot: null,
      warning: expect.stringMatching(/^Holdings snapshot NOT uploaded for account 600-100000/),
    });
  });
});

describe('scrapePoalimSession', () => {
  async function setUp(scraperOverrides: Record<string, unknown> = {}) {
    const close = vi.fn().mockResolvedValue(undefined);
    const scraper = makeScraper({
      getSecuritiesInfo: vi.fn().mockResolvedValue({ data: null, isValid: true }),
      getSecuritiesTransactions: vi.fn().mockResolvedValue({ data: null, isValid: true }),
      getSecurityPrices: vi.fn().mockResolvedValue({ history: [], table: [] }),
      ...scraperOverrides,
    });
    const initMock = await getInitMock();
    initMock.mockResolvedValue({ hapoalim: vi.fn().mockResolvedValue(scraper), close });
    return { close, scraper };
  }

  it('keeps the browser open until close(), which closes it once', async () => {
    const { close } = await setUp();
    const session = await scrapePoalimSession(CREDS, new Date(), new Date(), true, new OtpManager(), noop);

    expect(close).not.toHaveBeenCalled();
    await session.close();
    await session.close();
    expect(close).toHaveBeenCalledOnce();
  });

  it('offers no price fetch for a source that does not fetch securities', async () => {
    await setUp();
    const session = await scrapePoalimSession(CREDS, new Date(), new Date(), true, new OtpManager(), noop);

    expect(session.getSecurityPrices).toBeNull();
    await session.close();
  });

  it("fetches prices on the session's own scraper when securities are on", async () => {
    const getSecurityPrices = vi.fn().mockResolvedValue({ history: [], table: [] });
    await setUp({ getSecurityPrices });
    const session = await scrapePoalimSession(
      { ...CREDS, options: { fetchSecurities: true } },
      new Date(),
      new Date(),
      true,
      new OtpManager(),
      noop,
    );
    const toDate = new Date(2026, 10, 30);
    await session.getSecurityPrices!([{ key: '99000001', fromDate: new Date(2026, 10, 2) }], { toDate });

    expect(getSecurityPrices).toHaveBeenCalledWith(
      [{ key: '99000001', fromDate: new Date(2026, 10, 2) }],
      { toDate },
    );
    await session.close();
  });

  it('closes the browser itself when the scrape throws', async () => {
    // A statement that fails is only a warning now; the account list failing still throws.
    const { close } = await setUp({
      getAccountsData: vi.fn().mockRejectedValue(new Error('boom')),
    });

    await expect(
      scrapePoalimSession(CREDS, new Date(), new Date(), true, new OtpManager(), noop),
    ).rejects.toThrow('boom');
    expect(close).toHaveBeenCalledOnce();
  });
});

describe('scrapePoalim — account list', () => {
  it('keeps the accounts of a list whose shape changed, and warns on each account', async () => {
    const accounts = [
      { ...VALID_ACCOUNTS[0], newField: 1 },
      { bankNumber: 12, branchNumber: 600, accountNumber: 100_001 },
    ];
    const scraper = makeScraper({
      getAccountsData: vi.fn().mockResolvedValue({
        data: accounts,
        isValid: false,
        errors: ['[0].newField: unrecognized key'],
      }),
    });
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      hapoalim: vi.fn().mockResolvedValue(scraper),
      close: vi.fn().mockResolvedValue(undefined),
    });
    const { getVault } = await import('../../vault-store.js');
    vi.mocked(getVault).mockReturnValueOnce({
      businesses: [{ id: 'biz-1', apiKey: 'key-1' }],
      accountRecords: [
        { id: 'rec-1', sourceId: 'src-1', sourceType: 'poalim', accountNumber: '600-100000', status: 'accepted', businessId: 'biz-1' },
        { id: 'rec-2', sourceId: 'src-1', sourceType: 'poalim', accountNumber: '600-100001', status: 'accepted', businessId: 'biz-1' },
      ],
    } as unknown as ReturnType<typeof getVault>);

    const result = await scrapePoalim(CREDS, new Date(), new Date(), true, new OtpManager(), noop);

    expect(result.map(r => r.bankAccount.accountNumber)).toEqual([100_000, 100_001]);
    for (const account of result) {
      expect(account.ilsWarning).toBe(
        'Poalim account list changed shape; the accounts that could be read were scraped: [0].newField: unrecognized key',
      );
    }
  });

  it('scrapes the accounts that could be read, and names the others by index as NOT scraped', async () => {
    const scraper = makeScraper({
      getAccountsData: vi.fn().mockResolvedValue({
        data: VALID_ACCOUNTS,
        isValid: false,
        errors: ['[1].accountNumber: Invalid input: expected number, received string'],
        unreadableRows: [1],
      }),
    });
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      hapoalim: vi.fn().mockResolvedValue(scraper),
      close: vi.fn().mockResolvedValue(undefined),
    });

    const result = await scrapePoalim(CREDS, new Date(), new Date(), true, new OtpManager(), noop);

    expect(result.map(r => r.bankAccount.accountNumber)).toEqual([100_000]);
    expect(result[0].ils).toEqual(VALID_ILS_DATA);
    expect(result[0].ilsWarning).toBe(
      "Poalim account list: the account(s) at index 1 of the bank's list could not be read and were NOT scraped; Poalim account list changed shape; the accounts that could be read were scraped: [1].accountNumber: Invalid input: expected number, received string",
    );
  });

  it('has no account list warning when the list is valid', async () => {
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      hapoalim: vi.fn().mockResolvedValue(makeScraper()),
      close: vi.fn().mockResolvedValue(undefined),
    });

    const result = await scrapePoalim(CREDS, new Date(), new Date(), true, new OtpManager(), noop);

    expect(result[0]).not.toHaveProperty('ilsWarning');
  });
});

/** Runs a scrape of one account with the getters given, the rest valid. */
async function runWith(overrides: Record<string, unknown>, creds: typeof CREDS = CREDS) {
  const initMock = await getInitMock();
  initMock.mockResolvedValue({
    hapoalim: vi.fn().mockResolvedValue(makeScraper(overrides)),
    close: vi.fn().mockResolvedValue(undefined),
  });
  return scrapePoalim(creds, new Date(), new Date(), true, new OtpManager(), noop);
}

describe('scrapePoalim — a statement fetch that fails', () => {
  // An error page that is not JSON (or a moved endpoint) makes the fetch throw. That costs the one
  // step: the account's other steps, and the other accounts, go on.
  const TWO_ACCOUNTS = [...VALID_ACCOUNTS, { bankNumber: 12, branchNumber: 600, accountNumber: 100_001 }];
  const NOT_JSON = `Unexpected token '<', "<!DOCTYPE "... is not valid JSON`;
  const failsFirst = (result: unknown) =>
    vi.fn().mockRejectedValueOnce(new SyntaxError(NOT_JSON)).mockResolvedValue(result);

  async function runForTwoAccounts(overrides: Record<string, unknown>) {
    const { getVault } = await import('../../vault-store.js');
    vi.mocked(getVault).mockReturnValueOnce({
      businesses: [{ id: 'biz-1', apiKey: 'key-1' }],
      accountRecords: [
        { id: 'rec-1', sourceId: 'src-1', sourceType: 'poalim', accountNumber: '600-100000', status: 'accepted', businessId: 'biz-1' },
        { id: 'rec-2', sourceId: 'src-1', sourceType: 'poalim', accountNumber: '600-100001', status: 'accepted', businessId: 'biz-1' },
      ],
    } as unknown as ReturnType<typeof getVault>);
    return runWith({
      getAccountsData: vi.fn().mockResolvedValue({ data: TWO_ACCOUNTS, isValid: true }),
      ...overrides,
    });
  }

  it.each([
    ['ILS transactions', 'getILSTransactions', { data: VALID_ILS_DATA, isValid: true }, 'ils', 'ilsWarning'],
    [
      'foreign transactions',
      'getForeignTransactions',
      { data: VALID_FOREIGN_DATA, isValid: true },
      'foreign',
      'foreignWarning',
    ],
    [
      'SWIFT transactions',
      'getForeignSwiftTransactions',
      { data: VALID_SWIFT_DATA, isValid: true },
      'swift',
      'swiftWarning',
    ],
  ] as const)(
    'skips %s that cannot be fetched, saying they were NOT uploaded, and goes on',
    async (what, getter, result, key, warningKey) => {
      const [first, second] = await runForTwoAccounts({ [getter]: failsFirst(result) });

      expect(first[key]).toBeNull();
      expect(first[warningKey]).toBe(
        `Poalim ${what} could not be fetched for account 600-100000 and were NOT uploaded: ${NOT_JSON}`,
      );
      // The account's other steps go on
      for (const other of (['ils', 'foreign', 'swift'] as const).filter(name => name !== key)) {
        expect(first[other]).not.toBeNull();
      }
      // And so does the next account
      expect(second.bankAccount.accountNumber).toBe(100_001);
      expect(second[key]).not.toBeNull();
      expect(second[warningKey] ?? '').not.toContain('NOT uploaded');
    },
  );

  it("skips the SWIFT list when a transfer's details cannot be fetched, and goes on", async () => {
    // Synthetic fixtures only — never lifted from a real bank capture.
    const swiftList = {
      swiftsList: [
        {
          startDate: 20_260_101,
          swiftStatusCode: '0Y',
          amount: 100,
          currencyCodeCatenatedKey: '19',
          chargePartyName: 'EXAMPLE PAYER',
          referenceNumber: 'REF0000000001',
          transferCatenatedId: '0001',
          dataOriginCode: 1,
          documentTypeCode: 1,
        },
      ],
    };
    const [first, second] = await runForTwoAccounts({
      getForeignSwiftTransactions: vi
        .fn()
        .mockResolvedValueOnce({ data: swiftList, isValid: true })
        .mockResolvedValue({ data: VALID_SWIFT_DATA, isValid: true }),
      getForeignSwiftTransaction: vi.fn().mockRejectedValue(new SyntaxError(NOT_JSON)),
    });

    expect(first.swift).toBeNull();
    expect(first.swiftWarning).toBe(
      `Poalim SWIFT transactions for account 600-100000 were NOT uploaded: the bank's response could not be read (the details of transfer 0001 could not be read: ${NOT_JSON}). The next scrape fetches them again.`,
    );
    expect(first.ils).not.toBeNull();
    expect(second.swift).toEqual(VALID_SWIFT_DATA);
  });

  it.each([
    ['getILSTransactions', CREDS],
    ['getForeignTransactions', CREDS],
    ['getForeignSwiftTransactions', CREDS],
    ['getForeignTransferOrders', CREDS],
    ['getForeignTransferBeneficiaries', CREDS],
    ['getDepositsTaxCollection', { ...CREDS, options: { fetchDepositsTaxEvents: true } }],
  ])('still fails the scrape when the browser is gone during %s', async (getter, creds) => {
    const gone = Object.assign(new Error('Target page, context or browser has been closed'), {
      name: 'TargetClosedError',
    });

    await expect(
      runWith({ [getter]: vi.fn().mockRejectedValue(gone) }, creds as typeof CREDS),
    ).rejects.toThrow('has been closed');
  });
});

describe("scrapePoalim — an account's endpoints, read at the same time", () => {
  const gone = () =>
    Object.assign(new Error('Target page, context or browser has been closed'), {
      name: 'TargetClosedError',
    });
  /** Resolves with `value` once `ms` have passed. */
  const later = <T,>(value: T, ms = 20) =>
    new Promise<T>(resolve => {
      setTimeout(() => resolve(value), ms);
    });

  it('warns for the endpoint that fails, and uploads the others', async () => {
    const withDeposits = { ...CREDS, options: { fetchDepositsTaxEvents: true } };
    const [result] = await runWith(
      {
        getForeignTransactions: vi.fn().mockRejectedValue(new SyntaxError('not JSON')),
        getForeignTransferOrders: vi
          .fn()
          .mockResolvedValue({ data: { transfersStatus: [] }, isValid: true, errors: null }),
        getForeignTransferBeneficiaries: vi
          .fn()
          .mockResolvedValue({ data: { beneficiariesData: [] }, isValid: true, errors: null }),
        getDepositsTaxCollection: vi.fn().mockResolvedValue({
          data: { savingsAndCurrentProductsTaxEvents: [] },
          isValid: true,
          errors: null,
        }),
      },
      withDeposits,
    );

    expect(result.foreign).toBeNull();
    expect(result.foreignWarning).toBe(
      'Poalim foreign transactions could not be fetched for account 600-100000 and were NOT uploaded: not JSON',
    );
    expect(result.ils).toEqual(VALID_ILS_DATA);
    expect(result.swift).toEqual(VALID_SWIFT_DATA);
    expect(result.transferOrders).toEqual({ orders: [] });
    expect(result.transferBeneficiaries).toEqual({ beneficiariesData: [] });
    expect(result.depositTaxEvents).toEqual({ savingsAndCurrentProductsTaxEvents: [] });
  });

  it('fails the scrape for a closed browser only once every endpoint has settled', async () => {
    let foreignSettled = false;
    const promise = runWith({
      getILSTransactions: vi.fn().mockRejectedValue(gone()),
      getForeignTransactions: vi.fn().mockImplementation(async () => {
        const result = await later({ data: VALID_FOREIGN_DATA, isValid: true });
        foreignSettled = true;
        return result;
      }),
    });

    await expect(promise).rejects.toThrow('has been closed');
    expect(foreignSettled).toBe(true);
  });

  it('throws the error of the first endpoint, in endpoint order, when several fail', async () => {
    const closed = (what: string) =>
      Object.assign(new Error(`${what}: Target page, context or browser has been closed`), {
        name: 'TargetClosedError',
      });

    await expect(
      runWith({
        getILSTransactions: vi.fn().mockImplementation(() => later(null).then(() => {
          throw closed('ILS');
        })),
        getForeignSwiftTransactions: vi.fn().mockRejectedValue(closed('SWIFT')),
      }),
    ).rejects.toThrow(/^ILS: /);
  });

  // Synthetic fixtures only — never lifted from a real bank capture.
  const order = (orderNumber: number) => ({
    orderNumber,
    beneficiaryEnglishName: 'Example Supplier GmbH',
    referenceNumber: 'EXAMPLE SUPPLIER 1',
    eventAmount: 1000,
    currencySwiftCode: 'EUR',
    foreignTradeEventStatusCode: '06',
    foreignTradeEventStatusDesc: null,
    foreignTradeTransferEssenceDescription: null,
    foreignTradeBankId: null,
    formattedLastUpdatingDateTime: null,
  });
  const ordersOf = (...numbers: number[]) => ({
    getForeignTransferOrders: vi.fn().mockResolvedValue({
      data: { transfersStatus: numbers.map(order) },
      isValid: true,
      errors: null,
    }),
    getForeignTransferBeneficiaries: vi
      .fn()
      .mockResolvedValue({ data: { beneficiariesData: [] }, isValid: true, errors: null }),
  });

  it("fails the scrape when the browser is gone during a transfer order's details", async () => {
    await expect(
      runWith({ ...ordersOf(101), getForeignTransferOrder: vi.fn().mockRejectedValue(gone()) }),
    ).rejects.toThrow('has been closed');
  });

  it('fails the scrape for a closed browser in an order detail, even after a plain failure', async () => {
    const getForeignTransferOrder = vi.fn().mockImplementation(async (_ref, orderNumber: number) => {
      if (orderNumber === 101) throw new Error('HTTP 500');
      if (orderNumber === 103) throw gone();
      return { data: null, isValid: false, errors: ['orderDetailsData: Invalid input'] };
    });

    await expect(
      runWith({ ...ordersOf(101, 102, 103), getForeignTransferOrder }),
    ).rejects.toThrow('has been closed');
  });

  it('waits for the other SWIFT details before failing the scrape for a closed browser', async () => {
    let slowSettled = false;
    const item = (id: string) => ({
      startDate: 20_260_101,
      swiftStatusCode: '0Y',
      amount: 100,
      currencyCodeCatenatedKey: '19',
      chargePartyName: 'EXAMPLE PAYER',
      referenceNumber: 'REF0000000001',
      transferCatenatedId: id,
      dataOriginCode: 1,
      documentTypeCode: 1,
    });
    const promise = runWith({
      getForeignSwiftTransactions: vi
        .fn()
        .mockResolvedValue({ data: { swiftsList: [item('0001'), item('0002')] }, isValid: true }),
      getForeignSwiftTransaction: vi.fn().mockImplementation(async (_ref, id: string) => {
        if (id === '0001') throw gone();
        const result = await later({ data: null, isValid: false, errors: ['x: Invalid input'] });
        slowSettled = true;
        return result;
      }),
    });

    await expect(promise).rejects.toThrow('has been closed');
    expect(slowSettled).toBe(true);
  });

  it('names the first unreadable SWIFT transfer in list order, whichever answers first', async () => {
    // Synthetic fixtures only — never lifted from a real bank capture.
    const item = (id: string) => ({
      startDate: 20_260_101,
      swiftStatusCode: '0Y',
      amount: 100,
      currencyCodeCatenatedKey: '19',
      chargePartyName: 'EXAMPLE PAYER',
      referenceNumber: 'REF0000000001',
      transferCatenatedId: id,
      dataOriginCode: 1,
      documentTypeCode: 1,
    });
    const [result] = await runWith({
      getForeignSwiftTransactions: vi
        .fn()
        .mockResolvedValue({ data: { swiftsList: [item('0001'), item('0002')] }, isValid: true }),
      getForeignSwiftTransaction: vi.fn().mockImplementation(async (_ref, id: string) =>
        id === '0001'
          ? later({ data: null, isValid: false, errors: ['first: Invalid input'] })
          : { data: null, isValid: false, errors: ['second: Invalid input'] },
      ),
    });

    expect(result.swift).toBeNull();
    expect(result.swiftWarning).toContain(
      'the details of transfer 0001 could not be read: first: Invalid input',
    );
  });

  it('still fails the scrape when the browser is gone during a SWIFT transfer\'s details', async () => {
    await expect(
      runWith({
        getForeignSwiftTransactions: vi.fn().mockResolvedValue({
          data: {
            swiftsList: [
              {
                startDate: 20_260_101,
                swiftStatusCode: '0Y',
                amount: 100,
                currencyCodeCatenatedKey: '19',
                chargePartyName: 'EXAMPLE PAYER',
                referenceNumber: 'REF0000000001',
                transferCatenatedId: '0001',
                dataOriginCode: 1,
                documentTypeCode: 1,
              },
            ],
          },
          isValid: true,
        }),
        getForeignSwiftTransaction: vi.fn().mockRejectedValue(gone()),
      }),
    ).rejects.toThrow('has been closed');
  });
});

describe('scrapePoalim — a payload the upload check refuses', () => {
  // The upload's payload schemas are copies of the scraper's core schemas, so data the scraper
  // vouched for should pass them. If the two ever disagree, the step is skipped with a warning and
  // the scrape goes on: a refused payload never fails the whole scrape.
  const unreadable = vi.fn().mockResolvedValue({ data: 'unreadable', isValid: true, errors: null });
  const listOk = (data: unknown) => vi.fn().mockResolvedValue({ data, isValid: true, errors: null });

  it.each([
    ['ILS transactions', 'poalim-ils', { getILSTransactions: unreadable }, CREDS, 'ils', 'ilsWarning'],
    [
      'foreign transactions',
      'poalim-foreign',
      { getForeignTransactions: unreadable },
      CREDS,
      'foreign',
      'foreignWarning',
    ],
    [
      'SWIFT transactions',
      'poalim-swift',
      { getForeignSwiftTransactions: unreadable },
      CREDS,
      'swift',
      'swiftWarning',
    ],
    [
      'transfer orders',
      'poalim-transfer-orders',
      {
        getForeignTransferOrders: unreadable,
        getForeignTransferBeneficiaries: listOk({ beneficiariesData: [] }),
      },
      CREDS,
      'transferOrders',
      'transferOrdersWarning',
    ],
    [
      'saved beneficiaries',
      'poalim-transfer-beneficiaries',
      {
        getForeignTransferOrders: listOk({ transfersStatus: [] }),
        getForeignTransferBeneficiaries: unreadable,
      },
      CREDS,
      'transferBeneficiaries',
      'transferOrdersWarning',
    ],
    [
      'deposits tax events',
      'poalim-deposits-tax-events',
      { getDepositsTaxCollection: unreadable },
      { ...CREDS, options: { fetchDepositsTaxEvents: true } },
      'depositTaxEvents',
      'depositTaxEventsWarning',
    ],
  ] as const)(
    'skips %s with a NOT-uploaded warning, and goes on',
    async (what, type, overrides, creds, dataKey, warningKey) => {
      const [result] = await runWith(overrides, creds);

      expect(result[dataKey]).toBeNull();
      expect(result[warningKey]).toContain(
        `Poalim ${what} for account 600-100000 were NOT uploaded: the bank's response could not be read ([${type}] payload validation failed`,
      );
      expect(result[warningKey]).not.toContain('still uploads');
      if (dataKey !== 'ils') expect(result.ils).toEqual(VALID_ILS_DATA);
    },
  );
});

describe('scrapePoalim — ILS statement', () => {
  it('uploads a statement whose shape changed, and warns with the changes', async () => {
    const [result] = await runWith({
      getILSTransactions: vi.fn().mockResolvedValue({
        data: VALID_ILS_DATA,
        isValid: false,
        errors: ['transactions[0].newField: unrecognized key'],
      }),
    });

    expect(result.ils).toEqual(VALID_ILS_DATA);
    expect(result.ilsWarning).toBe(
      'Poalim ILS transactions changed shape for account 600-100000; the data still uploads: transactions[0].newField: unrecognized key',
    );
  });

  it('skips a statement that could not be read, says it was not uploaded, and goes on', async () => {
    const result = await runWith({
      getILSTransactions: vi.fn().mockResolvedValue({
        data: null,
        isValid: false,
        errors: ['transactions[0].textCode: Invalid input: expected number, received undefined'],
      }),
    });

    expect(result).toHaveLength(1);
    expect(result[0].ils).toBeNull();
    expect(result[0].foreign).toEqual(VALID_FOREIGN_DATA);
    expect(result[0].ilsWarning).toBe(
      "Poalim ILS transactions for account 600-100000 were NOT uploaded: the bank's response could not be read (transactions[0].textCode: Invalid input: expected number, received undefined). The next scrape fetches them again.",
    );
  });

  it('joins the account list warning and the statement warning', async () => {
    const [result] = await runWith({
      getAccountsData: vi.fn().mockResolvedValue({
        data: VALID_ACCOUNTS,
        isValid: false,
        errors: ['[0].newField: unrecognized key'],
      }),
      getILSTransactions: vi.fn().mockResolvedValue({
        data: null,
        isValid: false,
        errors: ['transactions: Invalid input'],
      }),
    });

    expect(result.ilsWarning).toMatch(
      /^Poalim account list changed shape; the accounts that could be read were scraped: \[0\]\.newField: unrecognized key; Poalim ILS transactions for account 600-100000 were NOT uploaded: /,
    );
  });

  it('has no warning and no statement for an account with no ILS statement (no content)', async () => {
    const [result] = await runWith({
      getILSTransactions: vi.fn().mockResolvedValue({ data: null, isValid: true }),
    });

    expect(result.ils).toBeNull();
    expect(result).not.toHaveProperty('ilsWarning');
  });

  it('uploads what was read of a statement, and names the days that are missing', async () => {
    const [result] = await runWith({
      getILSTransactions: vi.fn().mockResolvedValue({
        data: VALID_ILS_DATA,
        isValid: true,
        truncated: '2025-12-29 to 2026-03-29 not read in full: HTTP 500',
      }),
    });

    expect(result.ils).toEqual(VALID_ILS_DATA);
    expect(result.ilsWarning).toBe(
      'Poalim ILS transactions for account 600-100000 are incomplete, and what is missing was NOT uploaded: 2025-12-29 to 2026-03-29 not read in full: HTTP 500',
    );
  });

  it('names the missing days of an account that had no transactions on the others', async () => {
    const [result] = await runWith({
      getILSTransactions: vi
        .fn()
        .mockResolvedValue({ data: null, isValid: true, truncated: '2026-01-01 not read in full: HTTP 500' }),
    });

    expect(result.ils).toBeNull();
    expect(result.ilsWarning).toContain('NOT uploaded: 2026-01-01 not read in full: HTTP 500');
  });
});

describe('scrapePoalim — a range of days in the past', () => {
  it('asks for those days, and for the foreign statement back to the first of them', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 15), toFake: ['Date'] });
    try {
      const scraper = makeScraper();
      const hapoalim = vi.fn().mockResolvedValue(scraper);
      const initMock = await getInitMock();
      initMock.mockResolvedValue({ hapoalim, close: vi.fn().mockResolvedValue(undefined) });
      const [fromDate, toDate] = [new Date(2026, 1, 10), new Date(2026, 2, 20)];

      await scrapePoalim(CREDS, fromDate, toDate, true, new OtpManager(), noop);

      expect(scraper.getILSTransactions).toHaveBeenCalledWith(VALID_ACCOUNTS[0], { fromDate, toDate });
      // February to December: that statement has no last day of its own, it is read up to today
      expect(hapoalim).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ duration: 11 }),
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('scrapePoalim — foreign statement', () => {
  it('uploads a statement whose shape changed, and warns with the changes', async () => {
    const [result] = await runWith({
      getForeignTransactions: vi.fn().mockResolvedValue({
        data: VALID_FOREIGN_DATA,
        isValid: false,
        errors: ['balancesAndLimitsDataList[0].newField: unrecognized key'],
      }),
    });

    expect(result.foreign).toEqual(VALID_FOREIGN_DATA);
    expect(result.foreignWarning).toMatch(
      /^Poalim foreign transactions changed shape for account 600-100000; the data still uploads: balancesAndLimitsDataList\[0\]\.newField: unrecognized key; The bank's foreign currency statement for account 600-100000 /,
    );
  });

  it('skips an unreachable statement with only the not-uploaded warning, and goes on', async () => {
    const [result] = await runWith({
      getForeignTransactions: vi.fn().mockResolvedValue({
        data: null,
        isValid: false,
        errors: ['Data seems unreachable. Is the account active?'],
      }),
    });

    expect(result.foreign).toBeNull();
    expect(result.ils).toEqual(VALID_ILS_DATA);
    expect(result.foreignWarning).toBe(
      "Poalim foreign transactions for account 600-100000 were NOT uploaded: the bank's response could not be read (Data seems unreachable. Is the account active?). The next scrape fetches them again.",
    );
  });

  it('skips a statement the bank returned no content for, saying it was NOT uploaded', async () => {
    // What the getter returns for a 204
    const [result] = await runWith({
      getForeignTransactions: vi.fn().mockResolvedValue({
        data: null,
        isValid: false,
        errors: ['the bank returned no content'],
      }),
    });

    expect(result.foreign).toBeNull();
    expect(result.foreignWarning).toBe(
      "Poalim foreign transactions for account 600-100000 were NOT uploaded: the bank's response could not be read (the bank returned no content). The next scrape fetches them again.",
    );
  });
});

describe('scrapePoalim — SWIFT transfers', () => {
  // Synthetic fixtures only — never lifted from a real bank capture.
  const swiftItem = (id: string) => ({
    startDate: 20_260_101,
    swiftStatusCode: '0Y',
    amount: 100,
    currencyCodeCatenatedKey: '19',
    chargePartyName: 'EXAMPLE PAYER',
    referenceNumber: 'REF0000000001',
    transferCatenatedId: id,
    dataOriginCode: 1,
    documentTypeCode: 1,
  });
  const SWIFT_LIST = { swiftsList: [swiftItem('0001'), swiftItem('0002')] };
  const DETAILS = {
    swiftBankDetails: { swiftBankCode: 'EXAMPLEXXXX' },
    swiftTransferDetailsList: [
      { swiftTransferAttributeCode: ':20:', swiftTransferAttributeValue: 'REF0000000001' },
    ],
  };
  const list = (result: unknown) => ({
    getForeignSwiftTransactions: vi.fn().mockResolvedValue(result),
  });

  it('uploads details whose shape changed, listing each kind of change once', async () => {
    const [result] = await runWith({
      ...list({ data: SWIFT_LIST, isValid: true, errors: null }),
      getForeignSwiftTransaction: vi.fn().mockResolvedValue({
        data: DETAILS,
        isValid: false,
        errors: ['swiftTransferDetailsList[0].swiftTransferAttributeCode: Invalid input'],
      }),
    });

    expect(result.swift?.swiftsList).toHaveLength(2);
    expect(result.swiftWarning).toBe(
      'Poalim SWIFT transfer details (2 of 2 transfers) changed shape for account 600-100000; the data still uploads: swiftTransferDetailsList[*].swiftTransferAttributeCode: Invalid input',
    );
  });

  it('skips the whole list when one transfer has no readable details, and goes on', async () => {
    const [result] = await runWith({
      ...list({ data: SWIFT_LIST, isValid: false, errors: ['swiftsList[0].newField: unrecognized key'] }),
      getForeignSwiftTransaction: vi
        .fn()
        .mockResolvedValueOnce({ data: DETAILS, isValid: true, errors: null })
        .mockResolvedValueOnce({ data: null, isValid: false, errors: ['swiftBankDetails: Invalid input'] }),
    });

    expect(result.swift).toBeNull();
    expect(result.ils).toEqual(VALID_ILS_DATA);
    expect(result.swiftWarning).toBe(
      "Poalim SWIFT transactions for account 600-100000 were NOT uploaded: the bank's response could not be read (the details of transfer 0002 could not be read: swiftBankDetails: Invalid input). The next scrape fetches them again.; the SWIFT list also changed shape: swiftsList[0].newField: unrecognized key",
    );
  });

  it('skips an unreadable list with a warning', async () => {
    const [result] = await runWith(
      list({ data: null, isValid: false, errors: ['swiftsList: Invalid input'] }),
    );

    expect(result.swift).toBeNull();
    expect(result.swiftWarning).toMatch(
      /^Poalim SWIFT transactions for account 600-100000 were NOT uploaded: /,
    );
  });
});

describe('scrapePoalim — transfer orders', () => {
  // Synthetic fixtures only — never lifted from a real bank capture.
  const order = (orderNumber: number) => ({
    orderNumber,
    beneficiaryEnglishName: 'Example Supplier GmbH',
    referenceNumber: 'EXAMPLE SUPPLIER 1',
    eventAmount: 1000,
    currencySwiftCode: 'EUR',
    foreignTradeEventStatusCode: '06',
    foreignTradeEventStatusDesc: null,
    foreignTradeTransferEssenceDescription: null,
    foreignTradeBankId: null,
    formattedLastUpdatingDateTime: null,
  });
  const ORDERS = { transfersStatus: [order(101), order(102)] };
  const DETAILS = {
    beneficiaryIdentifierData: { foreignTradeBeneficiaryId: 'EXAMPLE SUPPLIER' },
    orderDetailsData: { eventId: 99_000_001 },
  };
  const getters = (list: unknown, details: unknown) => ({
    getForeignTransferOrders: vi.fn().mockResolvedValue(list),
    getForeignTransferOrder: vi.fn().mockResolvedValue(details),
    getForeignTransferBeneficiaries: vi
      .fn()
      .mockResolvedValue({ data: { beneficiariesData: [] }, isValid: true, errors: null }),
  });

  it('uploads a list whose shape changed, and warns with the changes', async () => {
    const [result] = await runWith(
      getters(
        { data: ORDERS, isValid: false, errors: ['transfersStatus[0].newField: unrecognized key'] },
        { data: DETAILS, isValid: true, errors: null },
      ),
    );

    expect(result.transferOrders?.orders).toHaveLength(2);
    expect(result.transferOrders?.orders[0]?.details).toEqual(DETAILS);
    expect(result.transferOrdersWarning).toBe(
      'Poalim transfer orders changed shape for account 600-100000; the data still uploads: transfersStatus[0].newField: unrecognized key',
    );
  });

  it('skips a list that could not be read, says it was not uploaded, and goes on', async () => {
    const [result] = await runWith(
      getters(
        { data: null, isValid: false, errors: ['transfersStatus: Invalid input'] },
        { data: DETAILS, isValid: true, errors: null },
      ),
    );

    expect(result.transferOrders).toBeNull();
    expect(result.ils).toEqual(VALID_ILS_DATA);
    expect(result.transferOrdersWarning).toBe(
      "Poalim transfer orders for account 600-100000 were NOT uploaded: the bank's response could not be read (transfersStatus: Invalid input). The next scrape fetches them again.",
    );
  });

  it('uses details whose shape changed, listing each kind of change once', async () => {
    const [result] = await runWith(
      getters(
        { data: ORDERS, isValid: true, errors: null },
        {
          data: DETAILS,
          isValid: false,
          errors: [
            'orderDetailsData.invoiceData[0,7].newField: unrecognized key (×2)',
            'bankExtraData: Invalid input',
          ],
        },
      ),
    );

    expect(result.transferOrders?.orders.map(o => o.details)).toEqual([DETAILS, DETAILS]);
    expect(result.transferOrdersWarning).toBe(
      'Poalim transfer order details (2 of 2 orders) changed shape for account 600-100000; the data still uploads: orderDetailsData.invoiceData[*].newField: unrecognized key, bankExtraData: Invalid input',
    );
  });

  const BENEFICIARIES = {
    beneficiariesData: [
      {
        foreignTradeBeneficiaryId: '000123',
        beneficiaryEnglishName: 'EXAMPLE SUPPLIER GMBH',
        foreignTradeBeneficiaryExtensionId: null,
        beneficiaryTypeCode: null,
        beneficiaryTypeDescription: null,
        beneficiaryCorporationRelationshipTypeCode: null,
        beneficiaryCorporationRelationshipTypeDesc: null,
        beneficiaryEnglishCountryDescription: null,
        accountNumber: null,
        englishBankName: null,
        catenatedSwiftBankCode: null,
        foreignTradeBankId: null,
        bankEnglishCountryDescription: null,
        lastTransferDate: null,
      },
    ],
  };
  const withBeneficiaries = (result: unknown) => ({
    ...getters({ data: ORDERS, isValid: true, errors: null }, { data: DETAILS, isValid: true }),
    getForeignTransferBeneficiaries: vi.fn().mockResolvedValue(result),
  });

  it('uploads saved beneficiaries whose shape changed, and warns with the changes', async () => {
    const [result] = await runWith(
      withBeneficiaries({
        data: BENEFICIARIES,
        isValid: false,
        errors: ['beneficiariesData[0].newField: unrecognized key'],
      }),
    );

    expect(result.transferBeneficiaries).toEqual(BENEFICIARIES);
    expect(result.transferOrders?.orders).toHaveLength(2);
    expect(result.transferOrdersWarning).toBe(
      'Poalim saved beneficiaries changed shape for account 600-100000; the data still uploads: beneficiariesData[0].newField: unrecognized key',
    );
  });

  it('skips saved beneficiaries that could not be read, and still uploads the orders', async () => {
    const [result] = await runWith(
      withBeneficiaries({
        data: null,
        isValid: false,
        errors: ['beneficiariesData: Invalid input'],
      }),
    );

    expect(result.transferBeneficiaries).toBeNull();
    expect(result.transferOrders?.orders).toHaveLength(2);
    expect(result.transferOrdersWarning).toBe(
      "Poalim saved beneficiaries for account 600-100000 were NOT uploaded: the bank's response could not be read (beneficiariesData: Invalid input). The next scrape fetches them again.",
    );
  });

  it('uploads an order without details when its details could not be read', async () => {
    const [result] = await runWith(
      getters(
        { data: ORDERS, isValid: true, errors: null },
        { data: null, isValid: false, errors: ['orderDetailsData: Invalid input'] },
      ),
    );

    expect(result.transferOrders?.orders.map(o => o.details)).toEqual([null, null]);
    expect(result.transferOrdersWarning).toBe(
      'the details of 2 transfer order(s) could not be read (101, 102); they upload without beneficiary address and account',
    );
  });
});

describe('scrapePoalim — securities transactions', () => {
  const SECURITIES_CREDS = { ...CREDS, options: { fetchSecurities: true } };
  const EXECUTIONS = { Account: { Execution: [], PageState: null } };
  const sessionTimeout = () =>
    Object.assign(new Error('The mytrade SPA made no API call'), {
      name: 'MytradeSessionTimeoutError',
    });

  async function run(
    transactionsResult: unknown,
    securitiesInfoResult: unknown = { data: null, isValid: true, errors: null },
  ) {
    // An Error is thrown by the fetch rather than returned.
    const mock = (result: unknown) =>
      result instanceof Error ? vi.fn().mockRejectedValue(result) : vi.fn().mockResolvedValue(result);
    const scraper = makeScraper({
      getSecuritiesInfo: mock(securitiesInfoResult),
      getSecuritiesTransactions: mock(transactionsResult),
    });
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      hapoalim: vi.fn().mockResolvedValue(scraper),
      close: vi.fn().mockResolvedValue(undefined),
    });
    return scrapePoalim(SECURITIES_CREDS, new Date(), new Date(), true, new OtpManager(), noop);
  }

  it.each([
    ['a network failure', new Error('net::ERR_CONNECTION_RESET')],
    ['a mytrade session that would not start', sessionTimeout()],
  ])('skips, warning that nothing was uploaded, when the fetch throws %s', async (_label, error) => {
    const result = await run(error);

    expect(result).toHaveLength(1);
    expect(result[0].securitiesTransactions).toBeNull();
    expect(result[0].securitiesTransactionsWarning).toBe(
      `Poalim securities transactions could not be fetched for account 600-100000 and were NOT uploaded: ${error.message}`,
    );
    expect(result[0].ils).not.toBeNull();
  });

  it('keeps the bank transactions when both securities calls fail to start a session', async () => {
    const result = await run(sessionTimeout(), sessionTimeout());

    expect(result).toHaveLength(1);
    expect(result[0].ils).not.toBeNull();
    expect(result[0].securitiesInfo).toBeNull();
    expect(result[0].securitiesTransactions).toBeNull();
    expect(result[0].securitiesInfoWarning).toMatch(/^Poalim securities info could not be fetched/);
    expect(result[0].securitiesTransactionsWarning).toMatch(
      /^Poalim securities transactions could not be fetched/,
    );
  });

  it('still fails the scrape when the browser is gone', async () => {
    const gone = Object.assign(new Error('Target page, context or browser has been closed'), {
      name: 'TargetClosedError',
    });
    await expect(run(gone)).rejects.toThrow('has been closed');
  });

  it('still fails the scrape when the mytrade tab closes during its boot', async () => {
    const closed = mytradeBootPageClosed();
    await expect(run(closed)).rejects.toThrow(closed.message);
  });

  it('skips a response that could not be read, says it was NOT uploaded, and goes on', async () => {
    // A mytrade error page, or executions the core cannot vouch for, come back with no data.
    const result = await run({
      data: null,
      isValid: false,
      errors: ['Poalim mytrade error (SomeException): demo'],
    });

    expect(result[0].securitiesTransactions).toBeNull();
    expect(result[0].securitiesTransactionsWarning).toBe(
      "Poalim securities transactions for account 600-100000 were NOT uploaded: the bank's response could not be read (Poalim mytrade error (SomeException): demo). The next scrape fetches them again.",
    );
    expect(result[0].ils).not.toBeNull();
  });

  it('uploads executions whose shape changed, and joins the changes with the paging note', async () => {
    const truncated = 'Paging stopped early; a later run fetches the rest.';
    const result = await run({
      data: EXECUTIONS,
      isValid: false,
      errors: ['Account.Execution[0].TradeType: unrecognized key'],
      truncated,
    });

    expect(result[0].securitiesTransactions).toEqual(EXECUTIONS);
    expect(result[0].securitiesTransactionsWarning).toBe(
      `Poalim securities transactions changed shape for account 600-100000; the data still uploads: Account.Execution[0].TradeType: unrecognized key; ${truncated}`,
    );
  });

  it('skips data the payload check refuses, saying it was NOT uploaded', async () => {
    const result = await run({ data: { Exception: { '-ExceptionType': 'Demo' } }, isValid: null });

    expect(result[0].securitiesTransactions).toBeNull();
    expect(result[0].securitiesTransactionsWarning).toMatch(
      /^Poalim securities transactions for account 600-100000 were NOT uploaded: the bank's response could not be read \(\[poalim-securities-transactions\] payload validation failed/,
    );
  });

  it('uploads a truncated window, saying so', async () => {
    const truncated = 'Paging stopped early; a later run fetches the rest.';
    const result = await run({ data: EXECUTIONS, isValid: true, truncated });

    expect(result[0].securitiesTransactions).toEqual(EXECUTIONS);
    expect(result[0].securitiesTransactionsWarning).toBe(truncated);
  });

  it('has no warning when the range had no executions', async () => {
    const result = await run({ data: null, isValid: true });

    expect(result[0].securitiesTransactions).toBeNull();
    expect(result[0]).not.toHaveProperty('securitiesTransactionsWarning');
  });
});
