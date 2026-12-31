import { describe, expect, it, vi } from 'vitest';
import { scrapeAmex } from '../amex.js';

// The scrapers delay 2-5s per month to mimic human behavior and avoid bot
// detection (see PR #3795). Run the delay timers immediately so the tests don't
// actually wait seconds per month.
vi.spyOn(global, 'setTimeout').mockImplementation((cb: (...args: unknown[]) => void) => {
  cb();
  return 0 as unknown as ReturnType<typeof setTimeout>;
});

const CREDS = { id: 'src-1', ownerId: '123456789', password: 'pass', last6Digits: '123456' };

const VALID_PAYLOAD = {
  Header: { Status: '1', Message: null },
  CardsTransactionsListBean: {
    cardNumberList: ['010101'],
    Index0: { '@AllCards': 'AllCards', CurrentCardTransactions: [] },
  },
};

const DATE_FROM = new Date('2024-01-01');
const DATE_TO = new Date('2024-01-31');
const noop = () => {};

vi.mock('@accounter/modern-poalim-scraper', () => ({
  init: vi.fn(),
}));

async function getInitMock() {
  const mod = await import('@accounter/modern-poalim-scraper');
  return mod.init as ReturnType<typeof vi.fn>;
}

describe('scrapeAmex — happy path', () => {
  it('resolves with an array of MonthlyIsracardPayloads', async () => {
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      amex: vi.fn().mockResolvedValue({
        getMonthTransactions: vi.fn().mockResolvedValue({ data: VALID_PAYLOAD, isValid: true }),
      }),
      close: vi.fn().mockResolvedValue(undefined),
    });

    const result = await scrapeAmex(CREDS, DATE_FROM, DATE_TO, noop);
    expect(Array.isArray(result)).toBe(true);
    expect(result).toHaveLength(1);
    expect(result[0]!.month).toBe('2024-01');
    expect(result[0]!.data.Header.Status).toBe('1');
  });

  it('fetches one month per month in the date range', async () => {
    const getMonthTransactions = vi
      .fn()
      .mockResolvedValue({ data: VALID_PAYLOAD, isValid: true });
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      amex: vi.fn().mockResolvedValue({ getMonthTransactions }),
      close: vi.fn().mockResolvedValue(undefined),
    });

    const threeMonthsFrom = new Date('2024-01-01');
    const threeMonthsTo = new Date('2024-03-31');
    await scrapeAmex(CREDS, threeMonthsFrom, threeMonthsTo, noop);

    expect(getMonthTransactions).toHaveBeenCalledTimes(3);
  });

  it('skips months where data is null and throws if all months fail', async () => {
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      amex: vi.fn().mockResolvedValue({
        getMonthTransactions: vi.fn().mockResolvedValue({ data: null, isValid: null }),
      }),
      close: vi.fn().mockResolvedValue(undefined),
    });

    await expect(scrapeAmex(CREDS, DATE_FROM, DATE_TO, noop)).rejects.toThrow(
      'All months failed to scrape',
    );
  });

  it('calls close() even on success', async () => {
    const close = vi.fn().mockResolvedValue(undefined);
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      amex: vi.fn().mockResolvedValue({
        getMonthTransactions: vi.fn().mockResolvedValue({ data: VALID_PAYLOAD, isValid: true }),
      }),
      close,
    });

    await scrapeAmex(CREDS, DATE_FROM, DATE_TO, noop);
    expect(close).toHaveBeenCalledOnce();
  });
});

describe('scrapeAmex — Header.Status check', () => {
  it('emits task-month-error and throws "All months failed" when Header.Status is not "1"', async () => {
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      amex: vi.fn().mockResolvedValue({
        getMonthTransactions: vi.fn().mockResolvedValue({
          data: { ...VALID_PAYLOAD, Header: { Status: '2', Message: 'Replace password' } },
          isValid: true,
        }),
      }),
      close: vi.fn().mockResolvedValue(undefined),
    });

    const emitted: string[] = [];
    await expect(
      scrapeAmex(CREDS, DATE_FROM, DATE_TO, msg => emitted.push(msg.type)),
    ).rejects.toThrow('All months failed to scrape');
    expect(emitted).toContain('task-month-error');
  });
});

describe('scrapeAmex — invalid payload', () => {
  it('emits task-month-error and throws when data fails schema validation', async () => {
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      amex: vi.fn().mockResolvedValue({
        getMonthTransactions: vi.fn().mockResolvedValue({
          data: { Header: { Status: '1', Message: null }, unexpected: 'shape' },
          isValid: true,
        }),
      }),
      close: vi.fn().mockResolvedValue(undefined),
    });

    const emitted: string[] = [];
    await expect(
      scrapeAmex(CREDS, DATE_FROM, DATE_TO, msg => emitted.push(msg.type)),
    ).rejects.toThrow();
    expect(emitted).toContain('task-month-error');
  });

  it('calls close() even on validation error', async () => {
    const close = vi.fn().mockResolvedValue(undefined);
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      amex: vi.fn().mockResolvedValue({
        getMonthTransactions: vi.fn().mockResolvedValue({
          data: { Header: { Status: '1', Message: null }, unexpected: 'shape' },
          isValid: true,
        }),
      }),
      close,
    });

    await expect(scrapeAmex(CREDS, DATE_FROM, DATE_TO, noop)).rejects.toThrow();
    expect(close).toHaveBeenCalledOnce();
  });
});

describe('scrapeAmex — month with no data', () => {
  it('ends a month the site has nothing for as an error, never left on fetching', async () => {
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      amex: vi.fn().mockResolvedValue({
        getMonthTransactions: vi
          .fn()
          .mockResolvedValueOnce({ data: VALID_PAYLOAD, isValid: true })
          .mockResolvedValue({ data: null, isValid: null }),
      }),
      close: vi.fn().mockResolvedValue(undefined),
    });

    const emitted: Array<{ type: string; month?: string; error?: string }> = [];
    const result = await scrapeAmex(CREDS, DATE_FROM, new Date('2024-02-15'), msg => emitted.push(msg));
    const months = [...new Set(emitted.map(m => m.month))];

    expect(result).toHaveLength(1);
    for (const month of months) {
      expect(emitted.filter(m => m.month === month).at(-1)!.type).not.toBe('task-month-fetching');
    }
    expect(emitted.at(-1)).toMatchObject({ type: 'task-month-error' });
    expect(emitted.at(-1)!.error).toContain('Amex returned no data');
  });

  it('reports a schema failure as an error, not as an empty month', async () => {
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      amex: vi.fn().mockResolvedValue({
        getMonthTransactions: vi.fn().mockResolvedValue({
          data: null,
          isValid: false,
          errors: ['CardsTransactionsListBean.Index0: Required'],
        }),
      }),
      close: vi.fn().mockResolvedValue(undefined),
    });

    const emitted: Array<{ type: string; error?: string }> = [];
    await expect(scrapeAmex(CREDS, DATE_FROM, DATE_TO, msg => emitted.push(msg))).rejects.toThrow(
      'All months failed to scrape',
    );
    expect(emitted.filter(m => m.type === 'task-month-fetched')).toHaveLength(0);
    expect(emitted.find(m => m.type === 'task-month-error')?.error).toContain(
      'Invalid Amex data',
    );
    expect(emitted.find(m => m.type === 'task-month-error')?.error).toContain(
      'CardsTransactionsListBean.Index0: Required',
    );
  });
});

// The rest of how months are read is shared with Isracard, see isracard.test.ts
describe('scrapeAmex — its own months', () => {
  it('checks the accounts of each, and names Amex when it refuses more requests', async () => {
    const getMonthTransactions = vi
      .fn()
      .mockResolvedValueOnce({ data: VALID_PAYLOAD, isValid: true })
      .mockRejectedValue(Object.assign(new Error('refused'), { status: 429 }));
    (await getInitMock()).mockResolvedValue({
      amex: vi.fn().mockResolvedValue({ getMonthTransactions }),
      close: vi.fn().mockResolvedValue(undefined),
    });
    const emitted: Array<{ type: string; error?: string }> = [];

    const gate = vi.fn(async () => new Set<string>());

    const result = await scrapeAmex(
      CREDS,
      DATE_FROM,
      new Date('2024-05-15'),
      msg => emitted.push(msg),
      true,
      gate,
    );

    expect(gate).toHaveBeenCalledExactlyOnceWith(result[0]!.data, '2024-01');
    expect(getMonthTransactions).toHaveBeenCalledTimes(2);
    expect(result.map(m => m.month)).toEqual(['2024-01']);
    expect(emitted.at(-1)!.error).toMatch(/^Amex refused .* NOT read: Feb 2024 to May 2024\./);
  });
});
