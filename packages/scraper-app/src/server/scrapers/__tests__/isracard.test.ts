import { describe, expect, it, vi } from 'vitest';
import type { ServerMessage } from '../../../shared/ws-protocol.js';
import { scrapeIsracard, type MonthGate } from '../isracard.js';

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
    cardNumberList: ['123456'],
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

describe('scrapeIsracard — happy path', () => {
  it('resolves with an array of MonthlyIsracardPayloads', async () => {
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      isracard: vi.fn().mockResolvedValue({
        getMonthTransactions: vi.fn().mockResolvedValue({ data: VALID_PAYLOAD, isValid: true }),
      }),
      close: vi.fn().mockResolvedValue(undefined),
    });

    const result = await scrapeIsracard(CREDS, DATE_FROM, DATE_TO, noop);
    expect(Array.isArray(result)).toBe(true);
    expect(result).toHaveLength(2);
    expect(result[0]!.month).toBe('2024-01');
    expect(result[0]!.data.Header.Status).toBe('1');
  });

  it('fetches one month per month in the date range', async () => {
    const getMonthTransactions = vi
      .fn()
      .mockResolvedValue({ data: VALID_PAYLOAD, isValid: true });
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      isracard: vi.fn().mockResolvedValue({ getMonthTransactions }),
      close: vi.fn().mockResolvedValue(undefined),
    });

    const threeMonthsFrom = new Date('2024-01-01');
    const threeMonthsTo = new Date('2024-03-31');
    await scrapeIsracard(CREDS, threeMonthsFrom, threeMonthsTo, noop);

    expect(getMonthTransactions).toHaveBeenCalledTimes(4);
  });

  it('skips months where data is null and throws if all months fail', async () => {
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      isracard: vi.fn().mockResolvedValue({
        getMonthTransactions: vi.fn().mockResolvedValue({ data: null, isValid: null }),
      }),
      close: vi.fn().mockResolvedValue(undefined),
    });

    await expect(scrapeIsracard(CREDS, DATE_FROM, DATE_TO, noop)).rejects.toThrow(
      'All months failed to scrape',
    );
  });

  it('calls close() even on success', async () => {
    const close = vi.fn().mockResolvedValue(undefined);
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      isracard: vi.fn().mockResolvedValue({
        getMonthTransactions: vi.fn().mockResolvedValue({ data: VALID_PAYLOAD, isValid: true }),
      }),
      close,
    });

    await scrapeIsracard(CREDS, DATE_FROM, DATE_TO, noop);
    expect(close).toHaveBeenCalledOnce();
  });
});

describe('scrapeIsracard — Header.Status check', () => {
  it('emits task-month-error and throws "All months failed" when Header.Status is not "1"', async () => {
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      isracard: vi.fn().mockResolvedValue({
        getMonthTransactions: vi.fn().mockResolvedValue({
          data: { ...VALID_PAYLOAD, Header: { Status: '2', Message: 'Replace password' } },
          isValid: true,
        }),
      }),
      close: vi.fn().mockResolvedValue(undefined),
    });

    const emitted: string[] = [];
    await expect(
      scrapeIsracard(CREDS, DATE_FROM, DATE_TO, msg => emitted.push(msg.type)),
    ).rejects.toThrow('All months failed to scrape');
    expect(emitted).toContain('task-month-error');
  });
});

describe('scrapeIsracard — invalid payload', () => {
  it('emits task-month-error and throws when data fails schema validation', async () => {
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      isracard: vi.fn().mockResolvedValue({
        getMonthTransactions: vi.fn().mockResolvedValue({
          data: { Header: { Status: '1', Message: null }, unexpected: 'shape' },
          isValid: true,
        }),
      }),
      close: vi.fn().mockResolvedValue(undefined),
    });

    const emitted: string[] = [];
    await expect(
      scrapeIsracard(CREDS, DATE_FROM, DATE_TO, msg => emitted.push(msg.type)),
    ).rejects.toThrow();
    expect(emitted).toContain('task-month-error');
  });

  it('calls close() even on validation error', async () => {
    const close = vi.fn().mockResolvedValue(undefined);
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      isracard: vi.fn().mockResolvedValue({
        getMonthTransactions: vi.fn().mockResolvedValue({
          data: { Header: { Status: '1', Message: null }, unexpected: 'shape' },
          isValid: true,
        }),
      }),
      close,
    });

    await expect(scrapeIsracard(CREDS, DATE_FROM, DATE_TO, noop)).rejects.toThrow();
    expect(close).toHaveBeenCalledOnce();
  });
});

describe('scrapeIsracard — account gate', () => {
  it('checks each month as soon as it is read, before reading the next', async () => {
    const order: string[] = [];
    const getMonthTransactions = vi.fn().mockImplementation(async () => {
      order.push('read');
      return { data: VALID_PAYLOAD, isValid: true };
    });
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      isracard: vi.fn().mockResolvedValue({ getMonthTransactions }),
      close: vi.fn().mockResolvedValue(undefined),
    });
    const gate = vi.fn(async () => {
      order.push('gate');
      return new Set<string>();
    });

    await scrapeIsracard(CREDS, DATE_FROM, DATE_TO, noop, true, gate);

    expect(order).toEqual(['read', 'gate', 'read', 'gate']);
    expect(gate).toHaveBeenCalledWith(
      expect.objectContaining({ Header: VALID_PAYLOAD.Header }),
      expect.stringMatching(/^\d{4}-\d{2}$/),
    );
  });

  it('stops the scrape, rather than the month, when the gate gives up', async () => {
    const getMonthTransactions = vi.fn().mockResolvedValue({ data: VALID_PAYLOAD, isValid: true });
    const close = vi.fn().mockResolvedValue(undefined);
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      isracard: vi.fn().mockResolvedValue({ getMonthTransactions }),
      close,
    });
    const emit = vi.fn();

    await expect(
      scrapeIsracard(CREDS, DATE_FROM, DATE_TO, emit, true, async () => {
        throw new Error('blocked');
      }),
    ).rejects.toThrow('blocked');
    expect(getMonthTransactions).toHaveBeenCalledTimes(1);
    expect(emit).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'task-month-error' }));
    expect(close).toHaveBeenCalled();
  });

  it('does not check a month that failed to read', async () => {
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      isracard: vi.fn().mockResolvedValue({
        getMonthTransactions: vi
          .fn()
          .mockResolvedValueOnce({ data: null, isValid: false })
          .mockResolvedValue({ data: VALID_PAYLOAD, isValid: true }),
      }),
      close: vi.fn().mockResolvedValue(undefined),
    });
    const gate = vi.fn(async () => new Set<string>());

    await scrapeIsracard(CREDS, DATE_FROM, DATE_TO, noop, true, gate);

    expect(gate).toHaveBeenCalledTimes(1);
  });
});

describe('scrapeIsracard — month with no data', () => {
  it('ends a month the site has nothing for as an error, never left on fetching', async () => {
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      isracard: vi.fn().mockResolvedValue({
        getMonthTransactions: vi
          .fn()
          .mockResolvedValueOnce({ data: VALID_PAYLOAD, isValid: true })
          .mockResolvedValue({ data: null, isValid: null }),
      }),
      close: vi.fn().mockResolvedValue(undefined),
    });

    const emitted: Array<{ type: string; month?: string; error?: string }> = [];
    const result = await scrapeIsracard(CREDS, DATE_FROM, new Date('2024-02-15'), msg => emitted.push(msg));
    const months = [...new Set(emitted.map(m => m.month))];

    expect(result).toHaveLength(1);
    for (const month of months) {
      expect(emitted.filter(m => m.month === month).at(-1)!.type).not.toBe('task-month-fetching');
    }
    expect(emitted.at(-1)).toMatchObject({ type: 'task-month-error' });
    expect(emitted.at(-1)!.error).toContain('Isracard returned no data');
  });

  it('reports a schema failure as an error, not as an empty month', async () => {
    const initMock = await getInitMock();
    initMock.mockResolvedValue({
      isracard: vi.fn().mockResolvedValue({
        getMonthTransactions: vi.fn().mockResolvedValue({
          data: null,
          isValid: false,
          errors: ['CardsTransactionsListBean.Index0: Required'],
        }),
      }),
      close: vi.fn().mockResolvedValue(undefined),
    });

    const emitted: Array<{ type: string; error?: string }> = [];
    await expect(scrapeIsracard(CREDS, DATE_FROM, DATE_TO, msg => emitted.push(msg))).rejects.toThrow(
      'All months failed to scrape',
    );
    expect(emitted.filter(m => m.type === 'task-month-fetched')).toHaveLength(0);
    expect(emitted.find(m => m.type === 'task-month-error')?.error).toContain(
      'Invalid Isracard data',
    );
    expect(emitted.find(m => m.type === 'task-month-error')?.error).toContain(
      'CardsTransactionsListBean.Index0: Required',
    );
  });
});

/** Runs a scrape on the site's answers, one for each month, and hands back what it reported. */
async function scrape(readMonth: () => Promise<unknown>, dateTo: string, gate?: MonthGate) {
  const close = vi.fn().mockResolvedValue(undefined);
  (await getInitMock()).mockResolvedValue({
    isracard: vi.fn().mockResolvedValue({ getMonthTransactions: readMonth }),
    close,
  });
  const emitted: ServerMessage[] = [];
  const outcome = await scrapeIsracard(
    CREDS,
    DATE_FROM,
    new Date(dateTo),
    msg => emitted.push(msg),
    true,
    gate,
  ).then(
    months => ({ months: months.map(m => m.month), error: undefined }),
    (error: unknown) => ({ months: [], error }),
  );
  return { ...outcome, emitted, close };
}

describe('scrapeIsracard — too many requests', () => {
  const refusal = () =>
    Object.assign(new Error('GET /services/x.ashx failed with status 429'), { status: 429 });
  const good = { data: VALID_PAYLOAD, isValid: true };

  it('stops at the first refusal, keeps what was read, and names the months that were not', async () => {
    const readMonth = vi.fn().mockResolvedValueOnce(good).mockRejectedValue(refusal());

    const { months, emitted, close } = await scrape(readMonth, '2024-05-31');

    expect(readMonth).toHaveBeenCalledTimes(2);
    expect(months).toEqual(['2024-01']);
    expect(emitted.filter(m => m.type === 'task-month-error')).toEqual([
      {
        type: 'task-month-error',
        sourceId: 'src-1',
        month: '2024-02',
        error:
          'Isracard refused more requests for now (HTTP 429), so the scrape stopped here. NOT read: Feb 2024 to Jun 2024. Wait about 10 minutes, then run those months again.',
      },
    ]);
    expect(close).toHaveBeenCalledOnce();
  });

  it('names the one month left when it is the last that was refused', async () => {
    const readMonth = vi.fn().mockResolvedValueOnce(good).mockRejectedValue(refusal());

    const { emitted } = await scrape(readMonth, '2024-01-31');

    expect(emitted.at(-1)).toMatchObject({
      error: expect.stringContaining('NOT read: Feb 2024. Wait'),
    });
  });

  it('fails with the refusal when nothing was read', async () => {
    const refused = refusal();
    const { error, emitted } = await scrape(vi.fn().mockRejectedValue(refused), '2024-05-31');

    expect(error).toBe(refused);
    expect(emitted.map(m => m.type)).toEqual(['task-month-fetching', 'task-month-error']);
  });

  it('reads on after a month that failed for another reason', async () => {
    const readMonth = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('failed with status 500'), { status: 500 }))
      .mockResolvedValue(good);

    expect((await scrape(readMonth, '2024-02-28')).months).toEqual(['2024-02', '2024-03']);
  });
});

describe('scrapeIsracard — how many transactions a month has', () => {
  it('counts the ones in Israel and the ones abroad, also when a group lists both', async () => {
    const inIsrael = {
      cardIndex: '0',
      supplierName: null,
      dealSum: null,
      fullPurchaseDate: null,
      purchaseDate: null,
      voucherNumber: null,
      voucherNumberRatz: '000000001',
    };
    const abroad = {
      cardIndex: '0',
      fullSupplierNameOutbound: 'EXAMPLE SHOP',
      dealSumOutbound: null,
      fullPurchaseDateOutbound: null,
      paymentSumOutbound: '10.00',
      voucherNumberRatzOutbound: '000000001',
    };
    const groups = [
      { txnIsrael: [inIsrael, inIsrael], txnAbroad: [abroad] },
      { txnIsrael: null, txnAbroad: [abroad, abroad] },
      { txnAbroad: [abroad] },
    ];
    const month = {
      Header: { Status: '1', Message: null },
      CardsTransactionsListBean: {
        cardNumberList: ['1111'],
        Index0: { '@AllCards': 'AllCards', CurrentCardTransactions: groups },
      },
    };
    const { emitted } = await scrape(
      vi.fn().mockResolvedValue({ data: month, isValid: true }),
      '2024-01-01',
    );

    expect(emitted).toContainEqual(
      expect.objectContaining({ type: 'task-month-fetched', transactionCount: 6 }),
    );
  });
});

describe('scrapeIsracard — a month that was not read in full', () => {
  const bean = (cards: string[]) => ({
    cardNumberList: cards,
    ...Object.fromEntries(
      cards.map((_, i) => [
        `Index${i}`,
        { '@AllCards': 'AllCards', CurrentCardTransactions: [{ txnIsrael: [] }] },
      ]),
    ),
  });
  const data = {
    Header: { Status: '1', Message: null },
    CardsTransactionsListBean: bean(['1111', '2222', '3333']),
  };
  const second = 'Index1.currencyId: Invalid option (got "GBP")';
  const third = 'Index2.solek: Invalid option (got "Z")';
  const total = 'card0[0].totalDollar: Invalid input';
  const partly = {
    data,
    isValid: false,
    errors: [second, third, total],
    unreadCards: [
      { index: 1, errors: [second] },
      { index: 2, errors: [third] },
    ],
  };
  const warningsOf = (emitted: ServerMessage[]) =>
    emitted.flatMap(m => (m.type === 'task-step-warning' ? [`${m.step} ${m.message}`] : []));

  it('uploads it, and says which cards were left out and why', async () => {
    const gate = vi.fn(async () => new Set<string>());
    const readMonth = vi
      .fn()
      .mockResolvedValueOnce(partly)
      .mockResolvedValue({ data, isValid: true, errors: null, unreadCards: [] });

    const { months, emitted } = await scrape(readMonth, '2024-01-31', gate);

    expect(months).toEqual(['2024-01', '2024-02']);
    expect(gate).toHaveBeenCalledTimes(2);
    expect(emitted.filter(m => m.type === 'task-month-error')).toEqual([]);
    expect(warningsOf(emitted)).toEqual([
      `2024-01 The transactions of card 2222 were NOT uploaded: Isracard sent something this app doesn't recognise (${second}).`,
      `2024-01 The transactions of card 3333 were NOT uploaded: Isracard sent something this app doesn't recognise (${third}).`,
      `2024-01 Isracard's answer changed shape; the transactions still upload: ${total}`,
    ]);
  });

  it('says nothing about a card the user chose not to scrape', async () => {
    const { emitted } = await scrape(
      vi.fn().mockResolvedValue({ ...partly, errors: [second, third] }),
      '2024-01-01',
      async () => new Set(['2222', '3333']),
    );

    expect(warningsOf(emitted)).toEqual([]);
  });

  it('spells out the first few problems, and says that there are more', async () => {
    const errors = Array.from({ length: 7 }, (_, i) => `Index1.new${i}: unrecognized key`);
    const { emitted } = await scrape(
      vi.fn().mockResolvedValue({ ...partly, errors, unreadCards: [{ index: 1, errors }] }),
      '2024-01-01',
    );

    expect(warningsOf(emitted)[0]).toMatch(/new4: unrecognized key; and 2 more\)\.$/);
  });

  it('names a card that has no number by its place', async () => {
    const { emitted } = await scrape(
      vi.fn().mockResolvedValue({
        data: { ...data, CardsTransactionsListBean: bean(['1111', 'no number']) },
        isValid: false,
        errors: [second],
        unreadCards: [{ index: 1, errors: [second] }],
      }),
      '2024-01-01',
    );

    expect(warningsOf(emitted)[0]).toContain('The transactions of card no. 2 were NOT uploaded');
  });
});
