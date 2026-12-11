import { describe, expect, it, vi } from 'vitest';
import { MytradeSessionEndedError } from '../../utils/fetch.js';
import { MAX_ISSUE_LINES } from '../../zod-schemas/two-tier.js';
import {
  checkSecurityPriceTargets,
  fetchSecurityPrices,
  MYTRADE_TABLE_BATCH_SIZE,
  type FetchSecurityPricesOptions,
  type SecurityPriceFetchers,
} from '../hapoalim-security-prices.js';

// Synthetic fixtures only — demo keys and round invented prices.
const KEY_A = '99000001';
const KEY_B = '99000002';

const entry = (date: string, close: number) => ({
  Date: `${date}T00:00:00.0000000+02:00`,
  BaseRate: close,
  LockRate: close,
  PercentChange: 0,
  OpeningRate: close,
  DailyHigh: close,
  DailyLow: close,
  TradingValue: 0,
  DailyNIS: 0,
  Turnover: 0,
  ExMultiplier: 1,
  OrgLockRate: close,
  RedemptionRate: 0,
  ExDelta: 0,
  CloseVolume: 0,
  CloseRate: 0,
  RedemptionPercentChange: 0,
  CreationRate: 0,
  CreationPercentChange: 0,
  DailyVolatility: 0,
  PeriodPrecentageChange: 0,
  AvgRate: 0,
  Change: 0,
});

const history = (key: string, entries: unknown[] = [entry('2026-01-05', 100)]) => ({
  History: {
    '-AsOfDate': '2026-01-08T18:00:00+02:00',
    '-Key': key,
    '-LastDayBaseRate': 0,
    '-LastDayLockRate': 0,
    '-FirstDayBaseRate': 0,
    '-FirstDayLockRate': 0,
    '-AverageNIS': 0,
    '-AverageTurnover': 0,
    '-Yield': 0,
    '-StandardDeviation': 0,
    Entry: entries,
  },
});

const table = (keys: string[]) => ({
  Table: {
    '-AsOfDate': '2026-01-08T13:52:00+02:00',
    '-Total': keys.length,
    Security: keys.map(key => ({ '-Key': key, LastKnownRate: 100, CurrencyDivider: 1 })),
  },
});

const exception = (type: string) => ({ Exception: { '-ExceptionType': type, Message: 'demo' } });

/** The scraper's predicates, in the shape the driver is handed. */
const describeError = (data: unknown) => {
  const record = data as Record<string, { '-ExceptionType'?: string }>;
  return record['Exception'] ? `mytrade error (${record['Exception']['-ExceptionType']})` : null;
};
const isSessionError = (data: unknown) =>
  (data as Record<string, { '-ExceptionType'?: string }>)['Exception']?.['-ExceptionType'] ===
  'InvalidSessionException';

const toDate = new Date(2026, 0, 8);
const from = new Date(2026, 0, 1);

/** A session that answers every history with the key asked for, and every table page in full. */
function setup(
  overrides: Partial<SecurityPriceFetchers> = {},
  options: Partial<FetchSecurityPricesOptions> = {},
) {
  const fetchers = {
    fetchHistory: vi.fn(
      overrides.fetchHistory ?? (async ({ key }: { key: string }) => history(key)),
    ),
    fetchTable: vi.fn(overrides.fetchTable ?? (async (keys: string[]) => table(keys))),
  };
  const sessions = { opened: 0 };
  const withSession = vi.fn(async work => {
    sessions.opened += 1;
    return work(fetchers);
  }) as FetchSecurityPricesOptions['withSession'] & ReturnType<typeof vi.fn>;
  const run = (targets: FetchSecurityPricesOptions['targets']) =>
    fetchSecurityPrices({
      targets,
      toDate,
      validateSchema: true,
      withSession,
      describeError,
      isSessionError,
      ...options,
    });
  return { fetchers, withSession, sessions, run };
}

describe('checkSecurityPriceTargets', () => {
  it('accepts distinct keys whose range starts on or before toDate', () => {
    expect(() =>
      checkSecurityPriceTargets(
        [
          { key: KEY_A, fromDate: from },
          // The same day, later in the day: still not after toDate.
          { key: KEY_B, fromDate: new Date(2026, 0, 8, 23, 0) },
        ],
        toDate,
      ),
    ).not.toThrow();
  });

  it.each([
    ['a repeated key', [{ key: KEY_A, fromDate: from }, { key: KEY_A, fromDate: from }], toDate],
    ['an empty key', [{ key: ' ', fromDate: from }], toDate],
    ['a key with surrounding whitespace', [{ key: ` ${KEY_A}`, fromDate: from }], toDate],
    ['a key with trailing whitespace', [{ key: `${KEY_A}\n`, fromDate: from }], toDate],
    ['a fromDate after toDate', [{ key: KEY_A, fromDate: new Date(2026, 0, 9) }], toDate],
    ['an invalid fromDate', [{ key: KEY_A, fromDate: new Date(Number.NaN) }], toDate],
    ['an invalid toDate', [{ key: KEY_A, fromDate: from }], new Date(Number.NaN)],
  ])('throws a RangeError for %s', (_label, targets, to) => {
    expect(() => checkSecurityPriceTargets(targets, to)).toThrow(RangeError);
  });
});

describe('fetchSecurityPrices', () => {
  it('returns empty lists without opening a session when there are no targets', async () => {
    const { run, withSession } = setup();

    await expect(run([])).resolves.toEqual({ history: [], table: [] });
    expect(withSession).not.toHaveBeenCalled();
  });

  it('throws on bad input before opening a session', async () => {
    const { run, withSession } = setup();

    await expect(
      run([
        { key: KEY_A, fromDate: from },
        { key: KEY_A, fromDate: from },
      ]),
    ).rejects.toThrow(RangeError);
    expect(withSession).not.toHaveBeenCalled();
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects a batch size of %s before opening a session',
    async batchSize => {
      const { run, withSession } = setup({}, { batchSize });

      await expect(run([{ key: KEY_A, fromDate: from }])).rejects.toThrow(
        /batchSize must be a positive integer/,
      );
      expect(withSession).not.toHaveBeenCalled();
    },
  );

  it('makes every call on one session: each history, then the table, one at a time', async () => {
    const order: string[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const track = async <T>(label: string, value: T) => {
      order.push(label);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise(resolve => setTimeout(resolve, 1));
      inFlight -= 1;
      return value;
    };
    const { run, sessions, fetchers } = setup({
      fetchHistory: ({ key }) => track(`history ${key}`, history(key)),
      fetchTable: keys => track(`table ${keys.join(',')}`, table(keys)),
    });

    const result = await run([
      { key: KEY_A, fromDate: from },
      { key: KEY_B, fromDate: new Date(2026, 0, 3) },
    ]);

    expect(sessions.opened).toBe(1);
    expect(maxInFlight).toBe(1);
    expect(order).toEqual([`history ${KEY_A}`, `history ${KEY_B}`, `table ${KEY_A},${KEY_B}`]);
    expect(fetchers.fetchHistory).toHaveBeenNthCalledWith(2, {
      key: KEY_B,
      fromDate: new Date(2026, 0, 3),
      toDate,
    });
    expect(result.history.map(({ key, isValid }) => ({ key, isValid }))).toEqual([
      { key: KEY_A, isValid: true },
      { key: KEY_B, isValid: true },
    ]);
    expect(result.history[0]).toMatchObject({ fromDate: from, toDate, errors: null });
    expect(result.history[0]?.data?.History.Entry).toHaveLength(1);
    expect(result.table).toEqual([
      { keys: [KEY_A, KEY_B], data: table([KEY_A, KEY_B]), isValid: true, errors: null },
    ]);
  });

  it(`asks for the latest prices in batches of ${MYTRADE_TABLE_BATCH_SIZE}, in target order`, async () => {
    const keys = Array.from({ length: MYTRADE_TABLE_BATCH_SIZE * 2 + 1 }, (_, i) =>
      String(99_000_000 + i),
    );
    const { run, fetchers } = setup();

    const result = await run(keys.map(key => ({ key, fromDate: from })));

    expect(fetchers.fetchTable).toHaveBeenCalledTimes(3);
    expect(result.table.map(page => page.keys)).toEqual([
      keys.slice(0, MYTRADE_TABLE_BATCH_SIZE),
      keys.slice(MYTRADE_TABLE_BATCH_SIZE, MYTRADE_TABLE_BATCH_SIZE * 2),
      keys.slice(MYTRADE_TABLE_BATCH_SIZE * 2),
    ]);
  });

  it('honours a smaller batch size', async () => {
    const { run, fetchers } = setup({}, { batchSize: 1 });

    await run([
      { key: KEY_A, fromDate: from },
      { key: KEY_B, fromDate: from },
    ]);

    expect(fetchers.fetchTable.mock.calls).toEqual([[[KEY_A]], [[KEY_B]]]);
  });

  it('normalises an empty range to no entries, as a valid result', async () => {
    const { run } = setup({ fetchHistory: async ({ key }) => history(key, []) });

    const [only] = (await run([{ key: KEY_A, fromDate: from }])).history;

    expect(only).toMatchObject({ isValid: true });
    expect(only?.data?.History.Entry).toEqual([]);
  });

  it('records a body error on its own entry and carries on with the rest', async () => {
    const { run } = setup({
      fetchHistory: async ({ key }) => (key === KEY_A ? exception('SomeException') : history(key)),
    });

    const result = await run([
      { key: KEY_A, fromDate: from },
      { key: KEY_B, fromDate: from },
    ]);

    expect(result.history[0]).toMatchObject({
      key: KEY_A,
      isValid: false,
      errors: ['mytrade error (SomeException)'],
      data: null,
    });
    expect(result.history[1]).toMatchObject({ key: KEY_B, isValid: true });
    expect(result.table[0]).toMatchObject({ isValid: true });
  });

  it('keeps the data of a history with an unknown field, flagged invalid, naming the field', async () => {
    const { run } = setup({
      fetchHistory: async ({ key }) =>
        key === KEY_A ? history(key, [{ ...entry('2026-01-05', 100), NewField: 1 }]) : history(key),
    });

    const result = await run([
      { key: KEY_A, fromDate: from },
      { key: KEY_B, fromDate: from },
    ]);

    expect(result.history[0]).toMatchObject({
      key: KEY_A,
      isValid: false,
      errors: ['History.Entry[0].NewField: unrecognized key'],
    });
    expect(result.history[0]?.data?.History.Entry[0]).toMatchObject({
      OrgLockRate: 100,
      NewField: 1,
    });
    expect(result.history[1]).toMatchObject({ key: KEY_B, isValid: true, errors: null });
  });

  it('keeps the data of a history whose unused field changed type', async () => {
    const { run } = setup({
      fetchHistory: async ({ key }) => history(key, [{ ...entry('2026-01-05', 100), AvgRate: 'x' }]),
    });

    const [only] = (await run([{ key: KEY_A, fromDate: from }])).history;

    expect(only).toMatchObject({ isValid: false });
    expect(only?.errors).toEqual([
      'History.Entry[0].AvgRate: Invalid input: expected number, received string',
    ]);
    expect(only?.data?.History.Entry).toHaveLength(1);
  });

  it('drops the data of a history whose close has the wrong type, and carries on', async () => {
    const { run } = setup({
      fetchHistory: async ({ key }) =>
        key === KEY_A
          ? history(key, [entry('2026-01-05', 100), { ...entry('2026-01-06', 100), OrgLockRate: '1' }])
          : history(key),
    });

    const result = await run([
      { key: KEY_A, fromDate: from },
      { key: KEY_B, fromDate: from },
    ]);

    expect(result.history[0]).toMatchObject({
      key: KEY_A,
      data: null,
      isValid: false,
      errors: ['History.Entry[1].OrgLockRate: Invalid input: expected number, received string'],
    });
    expect(result.history[1]).toMatchObject({ key: KEY_B, isValid: true });
    expect(result.history[1]?.data?.History.Entry).toHaveLength(1);
    expect(result.table[0]).toMatchObject({ isValid: true });
  });

  it('drops the data of a history that answers for another key, naming both', async () => {
    const { run } = setup({ fetchHistory: async () => history(KEY_B) });

    const [only] = (await run([{ key: KEY_A, fromDate: from }])).history;

    expect(only).toMatchObject({
      key: KEY_A,
      data: null,
      isValid: false,
      errors: [`Poalim mytrade history asked for key ${KEY_A} but answered for key ${KEY_B}.`],
    });
  });

  it('puts the key mismatch before the strict issues', async () => {
    const { run } = setup({
      fetchHistory: async () => history(KEY_B, [{ ...entry('2026-01-05', 100), NewField: 1 }]),
    });

    const [only] = (await run([{ key: KEY_A, fromDate: from }])).history;

    expect(only).toMatchObject({ data: null, isValid: false });
    expect(only?.errors).toEqual([
      `Poalim mytrade history asked for key ${KEY_A} but answered for key ${KEY_B}.`,
      'History.Entry[0].NewField: unrecognized key',
    ]);
  });

  describe('history range', () => {
    const run = (entries: unknown[]) =>
      setup({ fetchHistory: async ({ key }) => history(key, entries) }).run([
        { key: KEY_A, fromDate: from },
      ]);

    it('accepts entries on the first and last day of the range', async () => {
      const [only] = (await run([entry('2026-01-01', 100), entry('2026-01-08', 100)])).history;

      expect(only).toMatchObject({ isValid: true, errors: null });
    });

    it('accepts one entry before the range: the latest close before it', async () => {
      const entries = [entry('2025-12-29', 100), entry('2026-01-05', 100)];

      const [only] = (await run(entries)).history;

      expect(only).toMatchObject({ isValid: true, errors: null });
      expect(only?.data?.History.Entry).toHaveLength(2);
    });

    it('accepts the prior close together with an entry on the first day of the range', async () => {
      const entries = [entry('2025-12-31', 100), entry('2026-01-01', 100)];

      const [only] = (await run(entries)).history;

      expect(only).toMatchObject({ isValid: true, errors: null });
    });

    it('marks two entries before the range invalid, naming both and keeping the data', async () => {
      const entries = [entry('2025-12-30', 100), entry('2025-12-31', 100), entry('2026-01-05', 100)];

      const [only] = (await run(entries)).history;

      expect(only).toMatchObject({ isValid: false });
      expect(only?.data?.History.Entry).toHaveLength(3);
      expect(only?.errors).toEqual([
        `Poalim mytrade history for key ${KEY_A}: entries dated outside 2026-01-01..2026-01-08: 2025-12-30, 2025-12-31.`,
      ]);
    });

    it('marks an entry after the range invalid, even with no entry before it', async () => {
      const entries = [entry('2026-01-05', 100), entry('2026-01-09', 100)];

      const [only] = (await run(entries)).history;

      expect(only).toMatchObject({ isValid: false });
      expect(only?.data?.History.Entry).toHaveLength(2);
      expect(only?.errors).toEqual([
        `Poalim mytrade history for key ${KEY_A}: entries dated outside 2026-01-01..2026-01-08: 2026-01-09.`,
      ]);
    });

    it('names only the entry after the range when the one before is the expected prior close', async () => {
      const entries = [entry('2025-12-31', 100), entry('2026-01-05', 100), entry('2026-01-09', 100)];

      const [only] = (await run(entries)).history;

      expect(only).toMatchObject({ isValid: false });
      expect(only?.errors).toEqual([
        `Poalim mytrade history for key ${KEY_A}: entries dated outside 2026-01-01..2026-01-08: 2026-01-09.`,
      ]);
    });

    it('marks two entries on one date invalid, naming the date once and keeping the data', async () => {
      const entries = [
        entry('2026-01-05', 100),
        entry('2026-01-05', 110),
        entry('2026-01-05', 120),
        entry('2026-01-06', 100),
      ];

      const [only] = (await run(entries)).history;

      expect(only).toMatchObject({ isValid: false });
      expect(only?.data?.History.Entry).toHaveLength(4);
      expect(only?.errors).toEqual([
        `Poalim mytrade history for key ${KEY_A}: more than one entry for dates 2026-01-05.`,
      ]);
    });

    it('lists both range problems, then the strict issues', async () => {
      const entries = [
        { ...entry('2025-12-31', 100), NewField: 1 },
        entry('2026-01-05', 100),
        entry('2026-01-05', 100),
        entry('2026-01-09', 100),
      ];

      const [only] = (await run(entries)).history;

      expect(only?.errors).toEqual([
        `Poalim mytrade history for key ${KEY_A}: entries dated outside 2026-01-01..2026-01-08: 2026-01-09; more than one entry for dates 2026-01-05.`,
        'History.Entry[0].NewField: unrecognized key',
      ]);
    });

    it('names at most ten dates, then how many more', async () => {
      const entries = Array.from({ length: 12 }, (_, i) =>
        entry(`2025-12-${String(i + 10).padStart(2, '0')}`, 100),
      );

      const [only] = (await run(entries)).history;

      expect(only?.errors).toEqual([
        `Poalim mytrade history for key ${KEY_A}: entries dated outside 2026-01-01..2026-01-08: 2025-12-10, 2025-12-11, 2025-12-12, 2025-12-13, 2025-12-14, 2025-12-15, 2025-12-16, 2025-12-17, 2025-12-18, 2025-12-19 and 2 more.`,
      ]);
    });

    it('keeps the check line and cuts the strict lines to the room left', async () => {
      const entries = Array.from({ length: MAX_ISSUE_LINES + 5 }, (_, i) => ({
        ...entry('2026-01-05', 100),
        [`NewField${i}`]: 1,
      }));

      const [only] = (await run(entries)).history;

      expect(only?.errors).toHaveLength(MAX_ISSUE_LINES + 1);
      expect(only?.errors?.[0]).toBe(
        `Poalim mytrade history for key ${KEY_A}: more than one entry for dates 2026-01-05.`,
      );
      expect(only?.errors?.[1]).toBe('History.Entry[0].NewField0: unrecognized key');
      expect(only?.errors?.at(-1)).toBe('…and 6 more lines (6 issues)');
    });

    it('keeps an entry whose close is null, flagging it', async () => {
      const entries = [entry('2026-01-05', 100), { ...entry('2026-01-06', 100), OrgLockRate: null }];

      const [only] = (await run(entries)).history;

      expect(only).toMatchObject({ isValid: false });
      expect(only?.data?.History.Entry[1]?.OrgLockRate).toBeNull();
      expect(only?.errors).toEqual([
        'History.Entry[1].OrgLockRate: Invalid input: expected number, received null',
      ]);
    });

    it("keeps an entry at the exchange's midnight with a zero offset, reading its date part", async () => {
      const entries = [{ ...entry('2026-01-05', 100), Date: '2026-01-05T00:00:00Z' }];

      const [only] = (await run(entries)).history;

      expect(only).toMatchObject({ isValid: false });
      expect(only?.data?.History.Entry).toHaveLength(1);
      expect(only?.errors).toEqual([
        'History.Entry[0].Date: expected a timestamp like 2024-01-15T00:00:00+02:00, got 2026-01-05T00:00:00Z',
      ]);
    });

    it.each([
      ['T00:00:01 with a fraction', '2026-01-05T00:00:01.0000000+02:00'],
      ['a date alone', '2026-01-05'],
    ])('reads an entry dated %s as its date part', async (_label, date) => {
      const [only] = (await run([{ ...entry('2026-01-05', 100), Date: date }])).history;

      expect(only?.data?.History.Entry[0]?.Date).toBe(date);
    });

    it("drops a history whose dates are not at the exchange's midnight, rather than shift a day", async () => {
      // The 5th's midnight in Tel Aviv, converted to UTC: its date part would read as the 4th.
      const entries = [entry('2026-01-05', 100), { ...entry('2026-01-05', 100), Date: '2026-01-04T22:00:00Z' }];

      const [only] = (await run(entries)).history;

      expect(only).toMatchObject({ data: null, isValid: false });
      expect(only?.errors).toContain(
        "History.Entry[1].Date: price dates are not at the exchange's midnight; the day cannot be read (got 2026-01-04T22:00:00Z)",
      );
    });

    it('drops a history whose entry has no date part', async () => {
      const [only] = (await run([{ ...entry('2026-01-05', 100), Date: '05/01/2026' }])).history;

      expect(only).toMatchObject({ data: null, isValid: false });
    });

    it('drops a history dated on a day the calendar does not have', async () => {
      const [only] = (await run([{ ...entry('2026-01-05', 100), Date: '2026-02-30' }])).history;

      expect(only).toMatchObject({ data: null, isValid: false });
      expect(only?.errors).toContain('History.Entry[0].Date: 2026-02-30 is not a calendar date');
    });
  });

  it('records a table page failure on that page', async () => {
    const { run } = setup({ fetchTable: async () => exception('SomeException') });

    const result = await run([{ key: KEY_A, fromDate: from }]);

    expect(result.table).toEqual([
      {
        keys: [KEY_A],
        data: null,
        isValid: false,
        errors: ['mytrade error (SomeException)'],
      },
    ]);
  });

  describe('history dates', () => {
    it('drops a history whose only entry before the range has the bank\'s "no date"', async () => {
      // The bank's "no date" counts only in the table's LastKnownRateDate: as an entry date it
      // must not pass as the prior close.
      const entries = [
        { ...entry('2026-01-05', 100), Date: '0001-01-01T00:00:00+02:00' },
        entry('2026-01-05', 100),
      ];
      const { run } = setup({ fetchHistory: async ({ key }) => history(key, entries) });

      const [only] = (await run([{ key: KEY_A, fromDate: from }])).history;

      expect(only).toMatchObject({ data: null, isValid: false });
      expect(only?.errors).toContain(
        'History.Entry[0].Date: 0001-01-01T00:00:00+02:00 is the bank\'s "no date", where a date is required',
      );
    });
  });

  describe('table batch completeness', () => {
    const KEY_C = '99000003';
    const targets = [
      { key: KEY_A, fromDate: from },
      { key: KEY_B, fromDate: from },
    ];
    const page = (keys: string[], total = keys.length) => {
      const body = table(keys);
      body.Table['-Total'] = total;
      return body;
    };

    it('accepts a batch that answers for exactly the keys asked for', async () => {
      const { run } = setup({ fetchTable: async () => page([KEY_B, KEY_A]) });

      const [batch] = (await run(targets)).table;

      expect(batch).toMatchObject({ isValid: true, errors: null });
    });

    it('marks a batch with a missing key invalid, naming it and keeping the data', async () => {
      const { run } = setup({ fetchTable: async () => page([KEY_A]) });

      const [batch] = (await run(targets)).table;

      expect(batch).toEqual({
        keys: [KEY_A, KEY_B],
        data: page([KEY_A]),
        isValid: false,
        errors: [`Poalim mytrade latest prices for keys ${KEY_A}..${KEY_B}: no row for keys ${KEY_B}.`],
      });
    });

    it('marks a batch with a key not asked for invalid, naming it', async () => {
      const { run } = setup({ fetchTable: async () => page([KEY_A, KEY_B, KEY_C]) });

      const [batch] = (await run(targets)).table;

      expect(batch).toMatchObject({ isValid: false, data: page([KEY_A, KEY_B, KEY_C]) });
      expect(batch?.errors).toEqual([
        `Poalim mytrade latest prices for keys ${KEY_A}..${KEY_B}: rows for keys not asked for: ${KEY_C}.`,
      ]);
    });

    it('marks a batch whose -Total counts more rows than came back invalid', async () => {
      const { run } = setup({ fetchTable: async () => page([KEY_A, KEY_B], 3) });

      const [batch] = (await run(targets)).table;

      expect(batch).toMatchObject({ isValid: false });
      expect(batch?.errors).toEqual([
        `Poalim mytrade latest prices for keys ${KEY_A}..${KEY_B}: -Total is 3 but only 2 rows came back.`,
      ]);
    });

    it('marks a batch whose -Total counts fewer rows than came back invalid', async () => {
      const { run } = setup({ fetchTable: async () => page([KEY_A, KEY_B], 1) });

      const [batch] = (await run(targets)).table;

      expect(batch).toMatchObject({ isValid: false, data: page([KEY_A, KEY_B], 1) });
      expect(batch?.errors).toEqual([
        `Poalim mytrade latest prices for keys ${KEY_A}..${KEY_B}: -Total is 1 but 2 rows came back.`,
      ]);
    });

    it('keeps the batch when one row has a null price, flagging it', async () => {
      const body = page([KEY_A, KEY_B]);
      const withNull = {
        Table: { ...body.Table, Security: [{ ...body.Table.Security[0], LastKnownRate: null }, body.Table.Security[1]] },
      };
      const { run } = setup({ fetchTable: async () => withNull });

      const [batch] = (await run(targets)).table;

      expect(batch).toEqual({
        keys: [KEY_A, KEY_B],
        data: withNull,
        isValid: false,
        errors: ['Table.Security[0].LastKnownRate: Invalid input: expected number, received null'],
      });
    });

    it('marks a batch with more than one row for a key invalid, naming it and taking out its rows', async () => {
      const repeated = page([KEY_A, KEY_B, KEY_B]);
      const { run } = setup({ fetchTable: async () => repeated });

      const [batch] = (await run(targets)).table;

      expect(batch).toEqual({
        keys: [KEY_A, KEY_B],
        data: { Table: { ...repeated.Table, Security: [repeated.Table.Security[0]] } },
        isValid: false,
        errors: [`Poalim mytrade latest prices for keys ${KEY_A}..${KEY_B}: more than one row for keys ${KEY_B}.`],
      });
    });

    it('keeps the data of a batch with an unknown field on a row, naming the field', async () => {
      const body = page([KEY_A, KEY_B]);
      const withNewField = {
        Table: { ...body.Table, Security: [{ ...body.Table.Security[0], NewField: 1 }, body.Table.Security[1]] },
      };
      const { run } = setup({ fetchTable: async () => withNewField });

      const [batch] = (await run(targets)).table;

      expect(batch).toEqual({
        keys: [KEY_A, KEY_B],
        data: withNewField,
        isValid: false,
        errors: ['Table.Security[0].NewField: unrecognized key'],
      });
    });

    it('drops only the row whose price has the wrong type, and keeps the rest of the batch', async () => {
      const { run } = setup({
        fetchTable: async keys => {
          const body = page(keys);
          body.Table.Security[0] = { '-Key': KEY_A, LastKnownRate: '100', CurrencyDivider: 1 } as never;
          return body;
        },
      });

      const result = await run(targets);

      expect(result.table).toHaveLength(1);
      expect(result.table[0]).toMatchObject({
        keys: [KEY_A, KEY_B],
        isValid: false,
        errors: [
          `Poalim mytrade latest prices for keys ${KEY_A}..${KEY_B}: no row for keys ${KEY_A}.`,
          'Table.Security[0].LastKnownRate: Invalid input: expected number, received string',
        ],
      });
      expect(result.table[0]?.data?.Table.Security.map(row => row['-Key'])).toEqual([KEY_B]);
    });

    it('takes out every row of a key sent twice, even when the core dropped one of them', async () => {
      // The second row of A is unreadable (a price of the wrong type) and has another divider and
      // currency: had it been dropped quietly, A's first row would have looked certain.
      const KEY_D = '99000004';
      const body = {
        Table: {
          '-AsOfDate': '2026-01-08T13:52:00+02:00',
          '-Total': 4,
          Security: [
            { '-Key': KEY_A, LastKnownRate: 100, CurrencyDivider: 1, CurrencyCode: 'USD' },
            { '-Key': KEY_A, LastKnownRate: '5', CurrencyDivider: 100, CurrencyCode: 'ILS' },
            { '-Key': KEY_C, LastKnownRate: 100, CurrencyDivider: 1, CurrencyCode: 'USD' },
            { '-Key': KEY_D, LastKnownRate: 100, CurrencyDivider: 1, CurrencyCode: 'USD' },
          ],
        },
      };
      const { run } = setup({ fetchTable: async () => body });

      const [batch] = (
        await run([
          { key: KEY_A, fromDate: from },
          { key: KEY_C, fromDate: from },
          { key: KEY_D, fromDate: from },
        ])
      ).table;

      expect(batch).toMatchObject({ isValid: false });
      expect(batch?.errors).toEqual([
        `Poalim mytrade latest prices for keys ${KEY_A}..${KEY_D}: more than one row for keys ${KEY_A}.`,
        'Table.Security[1].LastKnownRate: Invalid input: expected number, received string',
      ]);
      expect(batch?.data?.Table.Security.map(row => row['-Key'])).toEqual([KEY_C, KEY_D]);
    });

    it('drops the whole batch when a row has no readable -Key', async () => {
      const { run } = setup({
        fetchTable: async keys => {
          const body = page(keys);
          body.Table.Security[1] = { ...body.Table.Security[1], '-Key': 99_000_002 } as never;
          return body;
        },
      });

      const [batch] = (await run(targets)).table;

      expect(batch).toMatchObject({ data: null, isValid: false });
      expect(batch?.errors?.[0]).toBe(
        `Poalim mytrade latest prices for keys ${KEY_A}..${KEY_B}: a row has no readable -Key, so no row of the batch is used.`,
      );
    });

    it('names a key not asked for even when its row was dropped', async () => {
      const { run } = setup({
        fetchTable: async keys => {
          const body = page([...keys, KEY_C]);
          body.Table.Security[2] = { '-Key': KEY_C, LastKnownRate: '100', CurrencyDivider: 1 } as never;
          return body;
        },
      });

      const [batch] = (await run(targets)).table;

      expect(batch?.errors?.[0]).toBe(
        `Poalim mytrade latest prices for keys ${KEY_A}..${KEY_B}: rows for keys not asked for: ${KEY_C}.`,
      );
      expect(batch?.data?.Table.Security.map(row => row['-Key'])).toEqual([KEY_A, KEY_B]);
    });

    it("keeps a batch whose row has the bank's no-date value, as a row with no latest price", async () => {
      const { run } = setup({
        fetchTable: async keys => {
          const body = page(keys);
          body.Table.Security[0] = {
            ...body.Table.Security[0],
            LastKnownRateDate: '0001-01-01T00:00:00.0000000',
          } as never;
          return body;
        },
      });

      const result = await run(targets);

      expect(result.table[0]).toMatchObject({ isValid: true, errors: null });
      expect(result.table[0]?.data?.Table.Security[0]).toMatchObject({
        '-Key': KEY_A,
        LastKnownRateDate: null,
      });
    });

    it('lists the batch problems, then the strict issues', async () => {
      const body = page([KEY_A]);
      const withNewField = {
        Table: { ...body.Table, Security: [{ ...body.Table.Security[0], NewField: 1 }] },
      };
      const { run } = setup({ fetchTable: async () => withNewField });

      const [batch] = (await run(targets)).table;

      expect(batch).toMatchObject({ isValid: false, data: withNewField });
      expect(batch?.errors).toEqual([
        `Poalim mytrade latest prices for keys ${KEY_A}..${KEY_B}: no row for keys ${KEY_B}.`,
        'Table.Security[0].NewField: unrecognized key',
      ]);
    });

    it('names every problem of a batch at once', async () => {
      const { run } = setup({ fetchTable: async () => page([KEY_C], 2) });

      const [batch] = (await run(targets)).table;

      expect(batch?.errors).toEqual([
        `Poalim mytrade latest prices for keys ${KEY_A}..${KEY_B}: no row for keys ${KEY_A}, ${KEY_B}; rows for keys not asked for: ${KEY_C}; -Total is 2 but only 1 row came back.`,
      ]);
    });

    it('names at most ten keys, then how many more', async () => {
      const keys = Array.from({ length: 12 }, (_, i) => String(99000101 + i));
      const { run } = setup({ fetchTable: async () => page([]) });

      const [batch] = (await run(keys.map(key => ({ key, fromDate: from })))).table;

      expect(batch?.errors).toEqual([
        `Poalim mytrade latest prices for keys 99000101..99000112: no row for keys ${keys.slice(0, 10).join(', ')} and 2 more.`,
      ]);
    });

    it.each([
      ['missing', undefined, '-Total is missing'],
      ['not a number', '2', '-Total is not a number ("2")'],
    ])('keeps a batch whose -Total is %s, flagging it', async (_label, total, problem) => {
      const body = page([KEY_A, KEY_B]);
      const { '-Total': _dropped, ...rest } = body.Table;
      const odd = { Table: total === undefined ? rest : { ...rest, '-Total': total } };
      const { run } = setup({ fetchTable: async () => odd });

      const [batch] = (await run(targets)).table;

      expect(batch).toMatchObject({ isValid: false, data: odd });
      expect(batch?.errors?.[0]).toBe(
        `Poalim mytrade latest prices for keys ${KEY_A}..${KEY_B}: ${problem}.`,
      );
      expect(batch?.errors?.[1]).toMatch(/^Table\.-Total: Invalid input: expected number/);
    });

    it('keeps a batch whose price date changed form, checking only its date part', async () => {
      const body = page([KEY_A, KEY_B]);
      const odd = {
        Table: {
          ...body.Table,
          Security: [
            { ...body.Table.Security[0], LastKnownRateDate: '2026-01-08' },
            body.Table.Security[1],
          ],
        },
      };
      const { run } = setup({ fetchTable: async () => odd });

      const [batch] = (await run(targets)).table;

      expect(batch).toMatchObject({ isValid: false, data: odd });
      expect(batch?.errors).toEqual([
        'Table.Security[0].LastKnownRateDate: expected a timestamp like 2024-01-15T00:00:00+02:00, got 2026-01-08',
      ]);
    });

    it('checks each batch against its own keys', async () => {
      const { run } = setup(
        { fetchTable: async keys => (keys[0] === KEY_B ? page([]) : page(keys)) },
        { batchSize: 1 },
      );

      const result = await run(targets);

      expect(result.table.map(({ keys, isValid }) => ({ keys, isValid }))).toEqual([
        { keys: [KEY_A], isValid: true },
        { keys: [KEY_B], isValid: false },
      ]);
    });
  });

  it('stops the run on a dead session, making no further calls', async () => {
    const { run, fetchers } = setup({
      fetchHistory: async ({ key }) =>
        key === KEY_A ? exception('InvalidSessionException') : history(key),
    });

    await expect(
      run([
        { key: KEY_A, fromDate: from },
        { key: KEY_B, fromDate: from },
      ]),
    ).rejects.toThrow(MytradeSessionEndedError);
    expect(fetchers.fetchHistory).toHaveBeenCalledTimes(1);
    expect(fetchers.fetchTable).not.toHaveBeenCalled();
  });

  it('stops the run on a dead session in a table page, naming the batch', async () => {
    const { run } = setup({ fetchTable: async () => exception('InvalidSessionException') });

    await expect(run([{ key: KEY_A, fromDate: from }])).rejects.toThrow(
      new RegExp(`latest prices of keys ${KEY_A}\\.\\.${KEY_A}.*InvalidSessionException`),
    );
  });

  it('stops on a dead session even without schema validation', async () => {
    const { run } = setup(
      { fetchHistory: async () => exception('InvalidSessionException') },
      { validateSchema: false },
    );

    await expect(run([{ key: KEY_A, fromDate: from }])).rejects.toThrow(MytradeSessionEndedError);
  });

  it('lets a thrown fetch error through', async () => {
    const { run } = setup({
      fetchHistory: async () => {
        throw new Error('Failed to fetch');
      },
    });

    await expect(run([{ key: KEY_A, fromDate: from }])).rejects.toThrow('Failed to fetch');
  });

  it('passes bodies through unchecked, with isValid null, when validation is off', async () => {
    const odd = { History: { '-Key': KEY_B, Unexpected: true } };
    const { run } = setup(
      { fetchHistory: async () => odd, fetchTable: async () => exception('SomeException') },
      { validateSchema: false },
    );

    const result = await run([{ key: KEY_A, fromDate: from }]);

    expect(result.history).toEqual([{ key: KEY_A, fromDate: from, toDate, data: odd, isValid: null }]);
    expect(result.table).toEqual([
      { keys: [KEY_A], data: exception('SomeException'), isValid: null },
    ]);
  });

  it('treats an empty (204) history as no data, like the other mytrade getters', async () => {
    const { run } = setup({ fetchHistory: async () => null });

    const result = await run([{ key: KEY_A, fromDate: from }]);

    expect(result.history[0]).toMatchObject({ data: null, isValid: true });
  });

  it('marks an empty (204) table batch invalid, naming every key as missing', async () => {
    const { run } = setup({ fetchTable: async () => null });

    const result = await run([
      { key: KEY_A, fromDate: from },
      { key: KEY_B, fromDate: from },
    ]);

    expect(result.table).toEqual([
      {
        keys: [KEY_A, KEY_B],
        data: null,
        isValid: false,
        errors: [`Poalim mytrade latest prices for keys ${KEY_A}..${KEY_B}: the response was empty; no row for keys ${KEY_A}, ${KEY_B}.`],
      },
    ]);
  });
});
