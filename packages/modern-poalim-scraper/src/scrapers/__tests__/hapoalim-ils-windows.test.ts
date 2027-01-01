import { addDays, format, parseISO } from 'date-fns';
import { describe, expect, it, vi } from 'vitest';
import {
  fetchIlsStatement,
  ilsWindows,
  type DayRange,
  type RawIlsStatement,
} from '../hapoalim-ils-windows.js';

const TODAY = '2026-06-30';

const day = (iso: string) => parseISO(iso);
const range = (from: string, to = TODAY): DayRange => ({ fromDate: day(from), toDate: day(to) });
const show = ({ fromDate, toDate }: DayRange) =>
  `${format(fromDate, 'yyyy-MM-dd')}..${format(toDate, 'yyyy-MM-dd')}`;
const bankDay = (date: Date) => Number(format(date, 'yyyyMMdd'));

type Row = {
  eventDate: number;
  serialNumber: number;
  eventAmount: number;
  referenceNumber: number;
  activityDescription: string;
  transactionType: 'REGULAR' | 'TODAY' | 'FUTURE';
};

const row = (iso: string, serialNumber: number, overrides: Partial<Row> = {}): Row => ({
  eventDate: bankDay(day(iso)),
  serialNumber,
  eventAmount: 10,
  referenceNumber: 1,
  activityDescription: 'Example payment',
  transactionType: 'REGULAR',
  ...overrides,
});

/** `perDay` rows on every `step`-th day from `from` to `to`. */
function rowsBetween(from: string, to: string, { perDay = 1, step = 1 } = {}): Row[] {
  const rows: Row[] = [];
  for (let date = day(from); date <= day(to); date = addDays(date, step)) {
    for (let serial = 1; serial <= perDay; serial++) {
      rows.push(row(format(date, 'yyyy-MM-dd'), serial));
    }
  }
  return rows;
}

/**
 * A bank that answers as Poalim does: the newest page of the days it is asked for, newest first,
 * and no content for days without rows. With `servesFrom`, a window that starts earlier is
 * `refused`, comes back `empty`, or is `moved` to the days the bank does serve.
 */
function fakeBank(
  rows: Row[],
  {
    page = 200,
    reports = page as unknown,
    servesFrom = undefined as string | undefined,
    earlier = 'refused' as 'refused' | 'empty' | 'moved',
    minDate = (_window: DayRange): number | undefined =>
      servesFrom ? bankDay(day(servesFrom)) : undefined,
    failing = (_window: DayRange): string | undefined => undefined,
  } = {},
) {
  const fetchWindow = vi.fn(async (window: DayRange): Promise<RawIlsStatement | null> => {
    const failure = failing(window);
    if (failure) throw new Error(failure);
    let [from, to] = [bankDay(window.fromDate), bankDay(window.toDate)];
    if (servesFrom && from < bankDay(day(servesFrom))) {
      if (earlier === 'refused') throw new Error('failed with status 400');
      if (earlier === 'empty') return null;
      from = bankDay(day(servesFrom));
      to = Math.max(to, bankDay(day(TODAY)));
    }
    const found = rows
      .filter(({ eventDate }) => eventDate >= from && eventDate <= to)
      .sort((a, b) => b.eventDate - a.eventDate || b.serialNumber - a.serialNumber);
    if (found.length === 0) return null;
    return {
      numItemsPerPage: reports,
      retrievalTransactionData: { accountNumber: 1, retrievalMinDate: minDate(window) },
      transactions: found.slice(0, page),
    };
  });
  return {
    fetchWindow,
    asked: () => fetchWindow.mock.calls.map(([window]) => show(window)),
  };
}

const read = (
  bank: ReturnType<typeof fakeBank>,
  asked: DayRange,
  options: { isFatal?: (error: unknown) => boolean; maxRequests?: number } = {},
) =>
  fetchIlsStatement({
    range: asked,
    fetchWindow: bank.fetchWindow,
    today: day(TODAY),
    ...options,
  });

const newestFirst = (rows: Row[]) =>
  [...rows].sort((a, b) => b.eventDate - a.eventDate || b.serialNumber - a.serialNumber);

describe('ilsWindows', () => {
  it('goes back three months at a time, newest first, with no day twice', () => {
    expect(ilsWindows(range('2025-12-15')).map(show)).toEqual([
      '2026-03-30..2026-06-30',
      '2025-12-29..2026-03-29',
      '2025-12-15..2025-12-28',
    ]);
  });

  it('takes the days of the range whatever their time', () => {
    const windows = ilsWindows({
      fromDate: new Date(2026, 5, 1, 23, 59),
      toDate: new Date(2026, 5, 30, 0, 1),
    });
    expect(windows.map(show)).toEqual(['2026-06-01..2026-06-30']);
  });

  it('has none for a range that ends before it starts', () => {
    expect(ilsWindows(range('2026-07-01'))).toEqual([]);
  });
});

describe('fetchIlsStatement: rows', () => {
  it('reads the last three months in one request and returns the answer as sent', async () => {
    const bank = fakeBank(rowsBetween('2026-01-01', TODAY));

    const { statement, truncated } = await read(bank, range('2026-03-30'));

    expect(bank.asked()).toEqual(['2026-03-30..2026-06-30']);
    expect(statement).toBe(await bank.fetchWindow.mock.results[0]!.value);
    expect(truncated).toBeUndefined();
  });

  it('reads every row of a long range once, though the bank would cut it in one answer', async () => {
    const rows = rowsBetween('2024-07-01', TODAY);
    const bank = fakeBank(rows);

    const { statement, truncated } = await read(bank, range('2024-07-01'));

    expect(statement!.transactions).toEqual(newestFirst(rows));
    expect(truncated).toBeUndefined();
  });

  it('reads a window that comes back as a full page again in halves', async () => {
    const rows = rowsBetween('2026-06-01', TODAY, { perDay: 20 });
    const bank = fakeBank(rows);

    const { statement, truncated } = await read(bank, range('2026-06-01'));

    expect(statement!.transactions).toEqual(newestFirst(rows));
    expect(truncated).toBeUndefined();
    expect(bank.asked().slice(0, 3)).toEqual([
      '2026-06-01..2026-06-30',
      '2026-06-16..2026-06-30',
      '2026-06-24..2026-06-30',
    ]);
  });

  it.each([
    ['reports as a number', 150],
    ['reports as text', '150'],
    ['does not report', undefined],
    ['reports as more than it was asked for', 1000],
    ['reports as the number of rows it sent', 3],
  ])('goes by the page of 150 the bank serves and %s', async (_, reports) => {
    const rows = rowsBetween('2026-05-01', TODAY, { perDay: 5 });
    const bank = fakeBank(rows, { page: 150, reports });

    const { statement, truncated } = await read(bank, range('2026-05-01'));

    expect(statement!.transactions).toEqual(newestFirst(rows));
    expect(truncated).toBeUndefined();
  });

  it('believes a page that has room left', async () => {
    const bank = fakeBank(rowsBetween('2026-06-01', TODAY, { perDay: 6 }));

    await read(bank, range('2026-06-01'));

    expect(bank.asked()).toHaveLength(1);
  });

  it('keeps the rows of a day that fills a page, and says that some may be missing', async () => {
    const rows = [...rowsBetween('2026-06-01', TODAY), ...rowsBetween('2026-06-10', '2026-06-10', { perDay: 260 }).slice(1)];
    const bank = fakeBank(rows);

    const { statement, truncated } = await read(bank, range('2026-06-01'));

    const read10th = (statement!.transactions as Row[]).filter(r => r.eventDate === 20_260_610);
    expect(read10th).toHaveLength(200);
    expect(statement!.transactions).toHaveLength(29 + 200);
    expect(truncated).toBe(
      '2026-06-10 may be missing transactions: a single day came back as a full page',
    );
  });

  it('does not multiply pending rows, which have no serial number, nor drop equal ones', async () => {
    const pending = [
      row(TODAY, 0, { transactionType: 'TODAY' }),
      row(TODAY, 0, { transactionType: 'TODAY' }),
      row(TODAY, 0, { transactionType: 'TODAY', eventAmount: 25 }),
    ];
    const booked = rowsBetween('2026-06-01', '2026-06-29', { perDay: 10 });
    const bank = fakeBank([...pending, ...booked]);

    const { statement } = await read(bank, range('2026-06-01'));

    const rows = statement!.transactions as Row[];
    expect(rows.filter(r => r.transactionType === 'TODAY')).toHaveLength(3);
    expect(rows).toHaveLength(3 + booked.length);
  });

  it('goes on past months without transactions', async () => {
    const rows = rowsBetween('2025-08-01', '2025-08-10');
    const bank = fakeBank(rows);

    const { statement, truncated } = await read(bank, range('2025-07-01'));

    expect(statement!.transactions).toEqual(newestFirst(rows));
    expect(truncated).toBeUndefined();
  });

  it('has no statement when the bank has no content for any window', async () => {
    const bank = fakeBank([]);

    await expect(read(bank, range('2025-07-01'))).resolves.toEqual({ statement: null });
    expect(bank.asked()).toHaveLength(4);
  });
});

describe('fetchIlsStatement: the days asked for', () => {
  it('reads up to the last day of the range, not up to today', async () => {
    const bank = fakeBank(rowsBetween('2025-01-01', TODAY));

    const { statement } = await read(bank, range('2025-02-01', '2025-02-28'));

    expect(bank.asked()).toEqual(['2025-02-01..2025-02-28']);
    expect(statement!.transactions).toEqual(newestFirst(rowsBetween('2025-02-01', '2025-02-28')));
  });

  it('does not ask for days that have not come yet', async () => {
    const bank = fakeBank(rowsBetween('2026-06-01', TODAY));

    await read(bank, range('2026-06-01', '2026-12-31'));

    expect(bank.asked()).toEqual(['2026-06-01..2026-06-30']);
  });

  it('asks for nothing when the range is empty', async () => {
    const bank = fakeBank(rowsBetween('2026-06-01', TODAY));

    await expect(read(bank, range('2026-07-05', '2026-07-31'))).resolves.toEqual({
      statement: null,
    });
    expect(bank.asked()).toEqual([]);
  });
});

describe('fetchIlsStatement: windows that cannot be read', () => {
  const rows = rowsBetween('2025-07-01', TODAY, { step: 3 });
  const covers = (window: DayRange, iso: string) =>
    window.fromDate <= day(iso) && window.toDate >= day(iso);

  it('keeps the other windows and names the days of the one that failed', async () => {
    const bank = fakeBank(rows, {
      failing: window => (covers(window, '2026-02-01') ? 'failed with status 500' : undefined),
    });

    const { statement, truncated } = await read(bank, range('2025-07-01'));

    expect(statement!.transactions).toEqual(
      newestFirst(rows).filter(({ eventDate }) => eventDate < 20_251_229 || eventDate > 20_260_329),
    );
    expect(truncated).toBe(
      '2025-12-29 to 2026-03-29 not read in full: failed with status 500',
    );
  });

  it('keeps what a cut answer had of the days that then failed', async () => {
    const busy = rowsBetween('2026-06-01', TODAY, { perDay: 10 });
    const bank = fakeBank(busy, {
      failing: window => (show(window) === '2026-06-01..2026-06-15' ? 'timed out' : undefined),
    });

    const { statement, truncated } = await read(bank, range('2026-06-01'));

    // The first answer reached back to June 11
    expect(statement!.transactions).toEqual(newestFirst(busy).slice(0, 200));
    expect(truncated).toBe('2026-06-01 to 2026-06-15 not read in full: timed out');
  });

  it('gives up after two windows in a row that fail the same way, and names all the days before', async () => {
    const bank = fakeBank(rowsBetween('2020-01-01', TODAY, { step: 5 }), {
      failing: window => (window.toDate < day('2026-01-01') ? 'failed with status 400' : undefined),
    });

    const { truncated } = await read(bank, range('2020-01-01'));

    expect(bank.asked()).toHaveLength(4);
    expect(truncated).toBe('2020-01-01 to 2025-12-28 not read in full: failed with status 400');
  });

  it('goes on after two windows in a row that fail each in its own way', async () => {
    const bank = fakeBank(rows, {
      failing: window =>
        covers(window, '2026-02-01')
          ? 'row 7 has no date'
          : covers(window, '2025-11-01')
            ? 'row 3 has no date'
            : undefined,
    });

    const { statement, truncated } = await read(bank, range('2025-07-01'));

    expect(truncated).toBe(
      '2025-12-29 to 2026-03-29 not read in full: row 7 has no date; ' +
        '2025-09-28 to 2025-12-28 not read in full: row 3 has no date',
    );
    expect((statement!.transactions as Row[]).at(-1)!.eventDate).toBe(20_250_701);
  });

  it('goes on after a single failure', async () => {
    const bank = fakeBank(rows, {
      failing: window =>
        covers(window, '2026-02-01') || covers(window, '2025-08-01') ? 'timed out' : undefined,
    });

    const { statement, truncated } = await read(bank, range('2025-07-01'));

    expect(truncated).toBe(
      '2025-12-29 to 2026-03-29 not read in full: timed out; 2025-07-01 to 2025-09-27 not read in full: timed out',
    );
    expect((statement!.transactions as Row[]).some(r => r.eventDate === 20_251_029)).toBe(true);
  });

  it('fails when the first request does: nothing says that the statement can be read', async () => {
    const bank = fakeBank(rows, { failing: () => 'failed with status 500' });

    await expect(read(bank, range('2025-07-01'))).rejects.toThrow('failed with status 500');
    expect(bank.asked()).toHaveLength(1);
  });

  it('fails when the browser is gone, whichever window finds out', async () => {
    const bank = fakeBank(rows, {
      failing: window => (covers(window, '2026-02-01') ? 'browser has been closed' : undefined),
    });

    await expect(
      read(bank, range('2025-07-01'), { isFatal: () => true }),
    ).rejects.toThrow('browser has been closed');
  });

  it('keeps the rows of an answer about other days, and names the days it was asked for', async () => {
    const bank = fakeBank(rows);
    const stray = row('2025-12-28', 9);
    bank.fetchWindow.mockResolvedValueOnce({ transactions: [row('2026-06-01', 1)] });
    bank.fetchWindow.mockResolvedValueOnce({ transactions: [stray] });

    const { statement, truncated } = await read(bank, range('2025-12-29'));

    expect(statement!.transactions).toEqual([row('2026-06-01', 1), stray]);
    expect(truncated).toBe(
      '2025-12-29 to 2026-03-29 not read in full: the bank answered with other dates',
    );
  });

  it('gives the first line of an error, without the stack trace of the page', async () => {
    const bank = fakeBank(rows, {
      failing: window =>
        covers(window, '2026-02-01')
          ? 'page.evaluate: TypeError: Failed to fetch\n    at eval (eval at evaluate)'
          : undefined,
    });

    const { truncated } = await read(bank, range('2025-12-29'));

    expect(truncated).toBe(
      '2025-12-29 to 2026-03-29 not read in full: page.evaluate: TypeError: Failed to fetch',
    );
  });

  it('does not take an answer without a list of transactions for an empty one', async () => {
    const bank = fakeBank(rows);
    bank.fetchWindow.mockResolvedValueOnce({ transactions: [] });
    bank.fetchWindow.mockResolvedValueOnce({ messageCode: 87 } as RawIlsStatement);

    const { truncated } = await read(bank, range('2025-12-29'));

    expect(truncated).toBe(
      '2025-12-29 to 2026-03-29 not read in full: the bank sent no list of transactions',
    );
  });

  it('stops at the limit on requests', async () => {
    const bank = fakeBank(rowsBetween('2025-07-01', TODAY));

    const { truncated } = await read(bank, range('2025-07-01'), { maxRequests: 2 });

    expect(bank.asked()).toHaveLength(2);
    expect(truncated).toBe('2025-07-01 to 2025-12-28 not read in full: stopped after 2 requests');
  });

  it('comes to an end when the bank ignores the dates', async () => {
    const newest = newestFirst(rowsBetween('2026-05-01', TODAY, { perDay: 5 })).slice(0, 200);
    const fetchWindow = vi.fn(async () => ({ numItemsPerPage: 200, transactions: newest }));

    const { statement, truncated } = await fetchIlsStatement({
      range: range('2024-07-01'),
      fetchWindow,
      today: day(TODAY),
    });

    expect(fetchWindow.mock.calls.length).toBeLessThan(100);
    expect(statement!.transactions).toEqual(newest);
    expect(truncated).toBe(
      '2026-05-22 to 2026-06-30 may be missing transactions: a single day came back as a full page; ' +
        '2024-07-01 to 2026-05-21 not read in full: the bank answered with other dates',
    );
  });
});

describe('fetchIlsStatement: the first day the bank serves', () => {
  const rows = rowsBetween('2025-02-10', TODAY, { step: 2 });

  it.each(['refused', 'empty', 'moved'] as const)(
    'reads from that day on, and says so, when earlier days are %s',
    async earlier => {
      const bank = fakeBank(rows, { servesFrom: '2025-02-10', earlier });

      const { statement, truncated } = await read(bank, range('2020-01-01'));

      expect(statement!.transactions).toEqual(newestFirst(rows));
      expect(truncated).toBe(
        '2020-01-01 to 2025-02-09 not read: the bank says it serves this statement from 2025-02-10 on',
      );
      // The days on both sides of it are asked for apart
      expect(bank.asked()).toEqual(
        expect.arrayContaining(['2025-02-10..2025-03-25', '2024-12-25..2025-02-09']),
      );
    },
  );

  it('names the days that were refused when the answers do not say where the bank starts', async () => {
    const bank = fakeBank(rows, { servesFrom: '2025-02-10', minDate: () => undefined });

    const { truncated } = await read(bank, range('2020-01-01'));

    expect(truncated).toBe('2020-01-01 to 2025-03-25 not read in full: failed with status 400');
  });

  it('keeps apart the days that failed for another reason', async () => {
    const bank = fakeBank(rows, {
      servesFrom: '2025-02-10',
      failing: window =>
        window.fromDate > day('2025-02-10') && window.toDate < day('2025-12-31')
          ? 'timed out'
          : undefined,
    });

    const { truncated } = await read(bank, range('2020-01-01'));

    expect(truncated).toBe(
      '2025-02-10 to 2025-12-28 not read in full: timed out; ' +
        '2020-01-01 to 2025-02-09 not read: the bank says it serves this statement from 2025-02-10 on',
    );
  });

  it('says so for a range in the past that starts before that day', async () => {
    const bank = fakeBank(rows, { servesFrom: '2025-02-10', earlier: 'moved' });

    const { truncated } = await read(bank, range('2025-02-01', '2025-04-30'));

    expect(truncated).toBe(
      '2025-02-01 to 2025-02-09 not read: the bank says it serves this statement from 2025-02-10 on',
    );
  });

  it('has nothing to say in a routine run on an account opened a month ago', async () => {
    const bank = fakeBank(rowsBetween('2026-06-03', TODAY), { minDate: () => 20_260_601 });

    const { truncated } = await read(bank, range('2026-03-30'));

    expect(bank.asked()).toHaveLength(1);
    expect(truncated).toBeUndefined();
  });

  it('loses nothing when the day the bank reports means something else', async () => {
    const quietSpring = rows.filter(({ eventDate }) => eventDate < 20_251_101 || eventDate > 20_260_410);
    const bank = fakeBank(quietSpring, { minDate: () => 20_260_401 });

    const { statement, truncated } = await read(bank, range('2025-02-10'));

    expect(statement!.transactions).toEqual(newestFirst(quietSpring));
    expect(truncated).toBeUndefined();
  });

  it.each([
    ['the start it was asked for', (window: DayRange) => bankDay(window.fromDate)],
    ['the day of its oldest row', () => 20_260_601],
    ['a day that has not come yet', () => 20_991_231],
    ['no day', () => 0],
  ])('does not take %s for that day', async (_, minDate) => {
    const bank = fakeBank(rowsBetween('2026-06-01', TODAY), { minDate });

    const { truncated } = await read(bank, range('2025-02-10'));

    expect(truncated).toBeUndefined();
  });
});
