import { describe, expect, it, vi } from 'vitest';
import { OtpManager } from '../../otp-manager.js';
import { scrapePoalim } from '../poalim.js';

const VALID_ACCOUNTS = [{ bankNumber: 12, branchNumber: 600, accountNumber: 100_000 }];

const VALID_ILS_DATA = {
  transactions: [
    {
      activityDescription: 'Credit',
      activityTypeCode: 1,
      eventAmount: 1000,
      eventDate: 20_240_101,
      serialNumber: 1,
      transactionType: 'REGULAR',
      currentBalance: 5000,
      referenceNumber: 12_345,
    },
  ],
  retrievalTransactionData: { accountNumber: 100_000, branchNumber: 600, bankNumber: 12 },
};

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
    accountRecords: [
      { id: 'rec-1', sourceId: 'src-1', sourceType: 'poalim', accountNumber: '600-100000', status: 'accepted' },
    ],
  }),
}));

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

  it('throws when ILS data fails schema validation', async () => {
    const scraper = makeScraper({
      getILSTransactions: vi.fn().mockResolvedValue({
        data: null,
        isValid: false,
        errors: [{ message: 'transactions: expected array' }],
      }),
    });
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      hapoalim: vi.fn().mockResolvedValue(scraper),
      close: vi.fn().mockResolvedValue(undefined),
    });

    await expect(
      scrapePoalim(CREDS, new Date(), new Date(), true, new OtpManager(), noop),
    ).rejects.toThrow('ILS transactions failed schema validation');
  });

  it('throws when foreign data is unreachable / fails schema validation', async () => {
    const scraper = makeScraper({
      getForeignTransactions: vi.fn().mockResolvedValue({
        data: null,
        isValid: false,
        errors: 'Data seems unreachable. Is the account active?',
      }),
    });
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      hapoalim: vi.fn().mockResolvedValue(scraper),
      close: vi.fn().mockResolvedValue(undefined),
    });

    await expect(
      scrapePoalim(CREDS, new Date(), new Date(), true, new OtpManager(), noop),
    ).rejects.toThrow('foreign transactions failed schema validation');
  });

  it('throws when SWIFT data fails schema validation', async () => {
    const scraper = makeScraper({
      getForeignSwiftTransactions: vi.fn().mockResolvedValue({
        data: null,
        isValid: false,
        errors: [{ message: 'swiftsList: expected array' }],
      }),
    });
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      hapoalim: vi.fn().mockResolvedValue(scraper),
      close: vi.fn().mockResolvedValue(undefined),
    });

    await expect(
      scrapePoalim(CREDS, new Date(), new Date(), true, new OtpManager(), noop),
    ).rejects.toThrow('SWIFT transactions failed schema validation');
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
      /^Deposits tax events could not be fetched for account .+: HTTP 404$/,
    );
  });

  it('still fails the scrape when the tax-collection response fails schema validation', async () => {
    const scraper = makeScraper({
      getDepositsTaxCollection: vi
        .fn()
        .mockResolvedValue({ data: {}, isValid: false, errors: [] }),
    });
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      hapoalim: vi.fn().mockResolvedValue(scraper),
      close: vi.fn().mockResolvedValue(undefined),
    });

    await expect(
      scrapePoalim(DEPOSITS_CREDS, new Date(), new Date(), true, new OtpManager(), noop),
    ).rejects.toThrow('failed schema validation');
  });

  describe('event details', () => {
    // Synthetic values only — never lifted from a real bank capture.
    const listRow = {
      eventSerialNumber: 1,
      executingDate: 20_250_102,
      formattedExecutingDate: '2025-01-02T00:00:00.000Z',
      actionTypeDescription: 'תשלום ריבית ל',
      shortProductName: 'פר"י',
      taxActionTypeDescription: 'תשלום',
      taxEventAmount: 3.21,
      debitCurrencyShortedDescription: 'ש"ח',
      debitAmount: 0,
      crditAmount: 0,
      additionalInformationExistenceSwitch: 1,
    };
    const action = {
      eventDate: 20_250_102,
      formattedEventDate: '2025-01-02T00:00:00.000Z',
      taxEventAmount: 0,
      nisTaxEventAmount: 3.21,
      eventsTaxPercent: 0,
      collectedTaxAmount: 0,
      nisPaidTaxAmount: 0,
    };
    const detail = {
      referenceNumber: 1001,
      valueDate: 20_250_102,
      formattedValueDate: '2025-01-02T00:00:00.000Z',
      productId: '00000000001',
      fullProductName: 'פר"י',
      exemptionTypeDescription: 'פטור אישי לחשבון',
      payingBankNumber: 912,
      payingBranchNumber: 600,
      payingAccountNumber: 100_000,
      taxCalculationMethodDescription: 'נומינלי',
      currencyShortedDescription: 'ש"ח',
      eventAmount: 10_000,
      exchangeRate: 0,
      collectionMethodDescription: 'שקל',
      fieldBlockTypeCode: 1,
      eventActions: [action],
    };

    async function scrapeWith(
      rows: Array<Record<string, unknown>>,
      getDepositsTaxEventDetail: ReturnType<typeof vi.fn>,
    ) {
      const scraper = makeScraper({
        getDepositsTaxCollection: vi.fn().mockResolvedValue({
          data: { savingsAndCurrentProductsTaxEvents: rows },
          isValid: true,
        }),
        getDepositsTaxEventDetail,
      });
      const initMock = await getInitMock();
      initMock.mockResolvedValue({
        hapoalim: vi.fn().mockResolvedValue(scraper),
        close: vi.fn().mockResolvedValue(undefined),
      });
      const [account] = await scrapePoalim(
        DEPOSITS_CREDS,
        new Date(),
        new Date(),
        true,
        new OtpManager(),
        noop,
      );
      return account;
    }

    it('attaches each event its detail, asking by executing date and daily serial', async () => {
      const getDetail = vi.fn().mockResolvedValue({ data: detail, isValid: true });
      const account = await scrapeWith([listRow], getDetail);

      expect(getDetail).toHaveBeenCalledWith(
        { bankNumber: 12, branchNumber: 600, accountNumber: 100_000 },
        { executingDate: 20_250_102, eventSerialNumber: 1 },
      );
      const [row] = account.depositTaxEvents!.savingsAndCurrentProductsTaxEvents;
      expect(row.detail?.productId).toBe('00000000001');
      expect(account.depositTaxEventsWarning).toBeUndefined();
    });

    it('does not ask for the detail of an event the bank flags as having none', async () => {
      const getDetail = vi.fn();
      const account = await scrapeWith(
        [{ ...listRow, additionalInformationExistenceSwitch: 0 }],
        getDetail,
      );

      expect(getDetail).not.toHaveBeenCalled();
      expect(account.depositTaxEvents!.savingsAndCurrentProductsTaxEvents[0].detail).toBeUndefined();
    });

    it('uploads an event whose detail failed without it, and warns', async () => {
      const getDetail = vi
        .fn()
        .mockRejectedValueOnce(new Error('HTTP 500'))
        .mockResolvedValueOnce({ data: {}, isValid: false, errors: [{ message: 'bad' }] })
        .mockResolvedValueOnce({ data: detail, isValid: true });
      const account = await scrapeWith(
        [listRow, { ...listRow, eventSerialNumber: 2 }, { ...listRow, eventSerialNumber: 3 }],
        getDetail,
      );

      const rows = account.depositTaxEvents!.savingsAndCurrentProductsTaxEvents;
      expect(rows).toHaveLength(3);
      expect(rows.map(r => r.detail?.productId ?? null)).toEqual([null, null, '00000000001']);
      expect(account.depositTaxEventsWarning).toMatch(
        /^2 deposit tax event detail\(s\) could not be fetched.*20250102 #1: HTTP 500; 20250102 #2: failed schema validation: bad\)$/,
      );
    });

    it('warns when a detail has several actions', async () => {
      const getDetail = vi.fn().mockResolvedValue({
        data: { ...detail, eventActions: [action, action] },
        isValid: true,
      });
      const account = await scrapeWith([listRow], getDetail);

      expect(account.depositTaxEventsWarning).toBe(
        '1 deposit tax event detail(s) had several actions; their amounts were summed',
      );
    });
  });
});
