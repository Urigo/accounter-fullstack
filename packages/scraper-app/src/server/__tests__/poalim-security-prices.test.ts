import { describe, expect, it, vi } from 'vitest';
import type {
  HapoalimSecurityPricesResult,
  SecurityHistoryResult,
  SecurityTableResult,
} from '@accounter/modern-poalim-scraper';
import type { ServerMessage } from '../../shared/ws-protocol.js';
import type { PoalimSecurityPriceRestatement } from '../graphql/client.js';
import { UploadError } from '../graphql/upload-error.js';
import type { RestatementsAnswer, RestatementsAsk } from '../restatements-gate.js';
import {
  planSecurityPriceUpload,
  reviewSecurityRestatements,
  runPoalimSecurityPrices,
  SECURITY_PRICE_RESTATEMENTS_STEP,
  SECURITY_PRICES_STEP,
  type SecurityPricesDeps,
} from '../poalim-security-prices.js';

// Every key, date and price here is invented.
const FROM = new Date(2026, 10, 2); // 2 Nov 2026, local
const TO = new Date(2026, 10, 30, 15, 0);

function history(
  key: string,
  entries: Array<{ date: string; close: number | null }> | null,
  extra: Partial<SecurityHistoryResult> = {},
): SecurityHistoryResult {
  return {
    key,
    fromDate: FROM,
    toDate: TO,
    isValid: true,
    errors: null,
    data:
      entries === null
        ? null
        : {
            History: {
              '-Key': key,
              Entry: entries.map(e => ({
                Date: `${e.date}T00:00:00.0000000+02:00`,
                OrgLockRate: e.close,
              })),
            },
          },
    ...extra,
  } as SecurityHistoryResult;
}

type Row = {
  '-Key': string;
  LastKnownRate?: number | null;
  LastKnownRateDate?: string | null;
  CurrencyDivider?: number | null;
  CurrencyCode?: string | null;
};

function table(keys: string[], rows: Row[] | null, extra: Partial<SecurityTableResult> = {}) {
  return {
    keys,
    isValid: true,
    errors: null,
    data: rows === null ? null : { Table: { '-Total': rows.length, Security: rows } },
    ...extra,
  } as SecurityTableResult;
}

const usd = (key: string, extra: Partial<Row> = {}): Row => ({
  '-Key': key,
  CurrencyCode: 'USD',
  CurrencyDivider: 1,
  LastKnownRate: 50,
  LastKnownRateDate: '2026-11-27T00:00:00.0000000+02:00',
  ...extra,
});

const result = (
  histories: SecurityHistoryResult[],
  tables: SecurityTableResult[],
): HapoalimSecurityPricesResult => ({ history: histories, table: tables });

describe('planSecurityPriceUpload', () => {
  it('uploads the closes in range, with the currency and divider of the table row', () => {
    const plan = planSecurityPriceUpload(
      result(
        [
          history('99000001', [
            { date: '2026-11-02', close: 10.5 },
            { date: '2026-11-03', close: 11 },
          ]),
        ],
        [table(['99000001'], [usd('99000001')])],
      ),
      { includeLastKnown: true },
    );
    expect(plan.prices).toEqual([
      {
        securityKey: '99000001',
        date: '2026-11-02',
        closePrice: 10.5,
        currencyCode: 'USD',
        currencyDivider: 1,
        source: 'HISTORY',
      },
      {
        securityKey: '99000001',
        date: '2026-11-03',
        closePrice: 11,
        currencyCode: 'USD',
        currencyDivider: 1,
        source: 'HISTORY',
      },
    ]);
    expect(plan.warnings).toEqual([]);
    expect(plan.rangeStats.startOnFromDate).toBe(1);
  });

  it('keeps an agorot price as the bank sends it, with divider 100', () => {
    const plan = planSecurityPriceUpload(
      result(
        [history('99000002', [{ date: '2026-11-04', close: 1530 }])],
        [table(['99000002'], [{ '-Key': '99000002', CurrencyCode: 'ILS', CurrencyDivider: 100 }])],
      ),
      { includeLastKnown: true },
    );
    expect(plan.prices).toEqual([
      expect.objectContaining({ closePrice: 1530, currencyCode: 'ILS', currencyDivider: 100 }),
    ]);
  });

  it('does not upload a key without a divider of 1 or 100, so null never reads as 1', () => {
    const plan = planSecurityPriceUpload(
      result(
        [
          history('99000003', [{ date: '2026-11-04', close: 1530 }]),
          history('99000004', [{ date: '2026-11-04', close: 20 }]),
          history('99000005', [{ date: '2026-11-04', close: 20 }]),
        ],
        [
          table(
            ['99000003', '99000004', '99000005'],
            [
              { '-Key': '99000003', CurrencyCode: 'ILS' },
              usd('99000004', { CurrencyDivider: 10 }),
            ],
          ),
        ],
      ),
      { includeLastKnown: true },
    );
    expect(plan.prices).toEqual([]);
    expect(plan.warnings).toEqual([
      "1 security had no single readable row in the bank's latest prices; its prices were NOT uploaded.",
      expect.stringMatching(/^2 securities have no currency code, or no currency divider .* NOT uploaded/),
    ]);
  });

  it('does not upload a key without a currency code, so a stored code is never overwritten with null', () => {
    const { CurrencyCode: _renamed, ...noCode } = usd('99000003');
    const plan = planSecurityPriceUpload(
      result(
        [
          history('99000001', [{ date: '2026-11-04', close: 12 }]),
          history('99000003', [{ date: '2026-11-04', close: 20 }]),
          history('99000004', [{ date: '2026-11-04', close: 20 }]),
        ],
        [
          table(
            ['99000001', '99000003', '99000004'],
            [usd('99000001'), noCode, usd('99000004', { CurrencyCode: null })],
          ),
        ],
      ),
      { includeLastKnown: true },
    );
    expect(plan.prices.map(p => p.securityKey)).toEqual(['99000001']);
    expect(plan.warnings).toEqual([
      '2 securities have no currency code, or no currency divider of 1 or 100, from the bank, so their prices were NOT uploaded.',
    ]);
  });

  it('skips null and non-positive closes, and entries outside the range', () => {
    const plan = planSecurityPriceUpload(
      result(
        [
          history('99000001', [
            { date: '2026-11-01', close: 9 },
            { date: '2026-11-02', close: null },
            { date: '2026-11-03', close: 0 },
            { date: '2026-11-04', close: 12 },
            { date: '2026-12-01', close: 13 },
          ]),
        ],
        [table(['99000001'], [usd('99000001')])],
      ),
      { includeLastKnown: true },
    );
    expect(plan.prices.map(p => p.date)).toEqual(['2026-11-04']);
    expect(plan.rangeStats).toMatchObject({ entriesBeforeFrom: 1, entriesAfterTo: 1, startOnFromDate: 1 });
    expect(plan.warnings).toEqual(['2 dates had no usable close (null or not positive) and were NOT uploaded.']);
    expect(plan.unusableDates).toEqual(new Map([['99000001', 2]]));
  });

  it('dedupes on (key, date) and drops a date with two different closes, naming no key', () => {
    const plan = planSecurityPriceUpload(
      result(
        [
          history('99000001', [
            { date: '2026-11-02', close: 10 },
            { date: '2026-11-02', close: 10 },
            { date: '2026-11-03', close: 11 },
            { date: '2026-11-03', close: 12 },
          ]),
        ],
        [table(['99000001'], [usd('99000001')])],
      ),
      { includeLastKnown: true },
    );
    expect(plan.prices.map(p => [p.date, p.closePrice])).toEqual([['2026-11-02', 10]]);
    expect(plan.warnings).toEqual([
      '1 date came back with two different closes for one security; it was NOT uploaded.',
    ]);
  });

  it('gives LAST_KNOWN, dated by LastKnownRateDate, only to a key with an empty range', () => {
    const plan = planSecurityPriceUpload(
      result(
        [
          history('99000001', [{ date: '2026-11-04', close: 12 }]),
          history('99000006', []),
        ],
        [table(['99000001', '99000006'], [usd('99000001'), usd('99000006', { LastKnownRate: 98.7 })])],
      ),
      { includeLastKnown: true },
    );
    expect(plan.prices).toEqual([
      expect.objectContaining({ securityKey: '99000001', source: 'HISTORY' }),
      {
        securityKey: '99000006',
        date: '2026-11-27',
        closePrice: 98.7,
        currencyCode: 'USD',
        currencyDivider: 1,
        source: 'LAST_KNOWN',
      },
    ]);
  });

  it('gives no LAST_KNOWN to a key whose history has rows, even if every close is null', () => {
    const plan = planSecurityPriceUpload(
      result(
        [history('99000001', [{ date: '2026-11-04', close: null }])],
        [table(['99000001'], [usd('99000001')])],
      ),
      { includeLastKnown: true },
    );
    expect(plan.prices).toEqual([]);
    expect(plan.warnings).toEqual(['1 date had no usable close (null or not positive) and was NOT uploaded.']);
  });

  it('uploads the history of a row with no latest-price date, and gives it no LAST_KNOWN', () => {
    // The scraper reads the bank's no-date value as null and keeps the row's currency and divider.
    const noDate = { LastKnownRateDate: null };
    const plan = planSecurityPriceUpload(
      result(
        [history('99000001', [{ date: '2026-11-04', close: 12 }])],
        [table(['99000001'], [usd('99000001', noDate)])],
      ),
      { includeLastKnown: true },
    );
    expect(plan.prices).toEqual([
      {
        securityKey: '99000001',
        date: '2026-11-04',
        closePrice: 12,
        currencyCode: 'USD',
        currencyDivider: 1,
        source: 'HISTORY',
      },
    ]);
    expect(plan.warnings).toEqual([]);
  });

  it('reports a latest price with no date, of a key with no history in range, as NOT uploaded', () => {
    // Bonds: 99000006 has a latest price the bank gave no date for; 99000007 has no price at all.
    const plan = planSecurityPriceUpload(
      result(
        [history('99000006', []), history('99000007', [])],
        [
          table(
            ['99000006', '99000007'],
            [
              usd('99000006', { LastKnownRate: 77, LastKnownRateDate: null }),
              usd('99000007', { LastKnownRate: null, LastKnownRateDate: null }),
            ],
          ),
        ],
      ),
      { includeLastKnown: true },
    );
    expect(plan.prices).toEqual([]);
    expect(plan.warnings).toEqual([
      '1 security had a latest price with no date from the bank; it was NOT uploaded.',
    ]);
  });

  it('gives no LAST_KNOWN when asked for history only, or when the history is unreadable', () => {
    const histories = [history('99000006', []), history('99000007', null)];
    const tables = [table(['99000006', '99000007'], [usd('99000006'), usd('99000007')])];
    expect(
      planSecurityPriceUpload(result(histories, tables), { includeLastKnown: false }).prices,
    ).toEqual([]);
    const plan = planSecurityPriceUpload(result(histories, tables), { includeLastKnown: true });
    expect(plan.prices.map(p => p.securityKey)).toEqual(['99000006']);
    expect(plan.warnings).toEqual([
      "1 security's price history could not be read and was NOT uploaded.",
    ]);
  });

  it('ignores rows of keys nobody asked for, and skips a key listed twice', () => {
    const plan = planSecurityPriceUpload(
      result(
        [
          history('99000001', [{ date: '2026-11-04', close: 12 }]),
          history('99000002', [{ date: '2026-11-04', close: 13 }]),
          history('99000003', [{ date: '2026-11-04', close: 14 }]),
        ],
        [
          // 99000009 is no target: its rows are ignored.
          table(['99000001'], [usd('99000001'), usd('99000009')]),
          table(['99000002'], [usd('99000002')]),
          table(['99000002', '99000003'], [usd('99000002'), usd('99000003'), usd('99000009')]),
        ],
      ),
      { includeLastKnown: true },
    );
    expect(plan.prices.map(p => p.securityKey)).toEqual(['99000001', '99000003']);
    expect(plan.warnings).toEqual([
      'The bank listed 1 security more than once in its latest prices; its prices were NOT uploaded.',
    ]);
  });

  it('skips a key that another batch returned a row for unasked, even with no row of its own', () => {
    // 99000001's own batch says divider 1, 99000002's batch adds a row for it with divider 100.
    // 99000003's own batch has no row for it, and 99000002's batch adds one: it is not used either.
    const plan = planSecurityPriceUpload(
      result(
        [
          history('99000001', [{ date: '2026-11-04', close: 12 }]),
          history('99000002', [{ date: '2026-11-04', close: 13 }]),
          history('99000003', [{ date: '2026-11-04', close: 14 }]),
        ],
        [
          table(['99000001'], [usd('99000001')]),
          table(
            ['99000002'],
            [
              usd('99000002'),
              usd('99000001', { CurrencyDivider: 100 }),
              usd('99000003', { CurrencyDivider: 100 }),
            ],
          ),
          table(['99000003'], []),
        ],
      ),
      { includeLastKnown: true },
    );
    expect(plan.prices.map(p => p.securityKey)).toEqual(['99000002']);
    expect(plan.warnings).toEqual([
      'The bank listed 2 securities more than once in its latest prices; their prices were NOT uploaded.',
    ]);
  });

  it('reports a key of an unreadable batch once, even when another batch returned a row for it', () => {
    const plan = planSecurityPriceUpload(
      result(
        [
          history('99000001', [{ date: '2026-11-04', close: 12 }]),
          history('99000002', [{ date: '2026-11-04', close: 13 }]),
        ],
        [
          table(['99000001'], null),
          table(['99000002'], [usd('99000002'), usd('99000001', { CurrencyDivider: 100 })]),
        ],
      ),
      { includeLastKnown: true },
    );
    expect(plan.prices.map(p => p.securityKey)).toEqual(['99000002']);
    expect(plan.warnings).toEqual([
      '1 batch of latest prices could not be read; the securities in it have no currency divider and were NOT uploaded.',
    ]);
  });

  it('reports a key of an unreadable batch, or listed twice, once, not again for its divider', () => {
    const plan = planSecurityPriceUpload(
      result(
        [
          history('99000001', [{ date: '2026-11-04', close: 12 }]),
          history('99000002', [{ date: '2026-11-04', close: 12 }]),
          history('99000003', [{ date: '2026-11-04', close: 12 }]),
        ],
        [
          table(['99000001'], null),
          table(['99000002', '99000003'], [usd('99000002'), usd('99000002'), usd('99000003')]),
        ],
      ),
      { includeLastKnown: true },
    );
    expect(plan.prices.map(p => p.securityKey)).toEqual(['99000003']);
    expect(plan.warnings).toEqual([
      '1 batch of latest prices could not be read; the securities in it have no currency divider and were NOT uploaded.',
      'The bank listed 1 security more than once in its latest prices; its prices were NOT uploaded.',
    ]);
  });

  it('reports each key a readable batch has no row for once, with a history or without one', () => {
    // As the scraper hands it on: it dropped 99000001's unreadable row. 99000006 is a bond with no
    // history in range, which would have had a LAST_KNOWN.
    const batch = table(['99000001', '99000002', '99000006'], [usd('99000002')], {
      isValid: false,
      errors: ['Poalim mytrade latest prices for keys 99000001..99000006: no row for keys 99000001, 99000006.'],
    });
    const plan = planSecurityPriceUpload(
      result(
        [
          history('99000001', [{ date: '2026-11-04', close: 12 }]),
          history('99000002', [{ date: '2026-11-04', close: 13 }]),
          history('99000006', []),
        ],
        [batch],
      ),
      { includeLastKnown: true },
    );
    expect(plan.prices.map(p => p.securityKey)).toEqual(['99000002']);
    expect(plan.warnings).toEqual([
      'Latest prices: Poalim mytrade latest prices for keys 99000001..99000006: no row for keys 99000001, 99000006.',
      "2 securities had no single readable row in the bank's latest prices; their prices were NOT uploaded.",
    ]);
  });

  it('reports a key the scraper took out for being sent twice on the no-row line, naming the reason', () => {
    // A plain duplicate: both rows were readable, and the scraper took both out.
    const batch = table(['99000001', '99000002'], [usd('99000002')], {
      isValid: false,
      errors: ['Poalim mytrade latest prices for keys 99000001..99000002: more than one row for keys 99000001.'],
    });
    const plan = planSecurityPriceUpload(
      result(
        [
          history('99000001', [{ date: '2026-11-04', close: 12 }]),
          history('99000002', [{ date: '2026-11-04', close: 13 }]),
        ],
        [batch],
      ),
      { includeLastKnown: true },
    );
    expect(plan.prices.map(p => p.securityKey)).toEqual(['99000002']);
    expect(plan.warnings).toEqual([
      'Latest prices: Poalim mytrade latest prices for keys 99000001..99000002: more than one row for keys 99000001.',
      "1 security had no single readable row in the bank's latest prices; its prices were NOT uploaded.",
    ]);
  });

  it('reports a batch with a row of no readable key as unreadable, so none of its keys upload', () => {
    // As the scraper hands it on: no data, and its check line.
    const batch = table(['99000001', '99000002'], null, {
      isValid: false,
      errors: [
        'Poalim mytrade latest prices for keys 99000001..99000002: a row has no readable -Key, so no row of the batch is used.',
      ],
    });
    const plan = planSecurityPriceUpload(
      result(
        [
          history('99000001', [{ date: '2026-11-04', close: 12 }]),
          history('99000002', []),
        ],
        [batch],
      ),
      { includeLastKnown: true },
    );
    expect(plan.prices).toEqual([]);
    expect(plan.warnings).toEqual([
      'Latest prices: Poalim mytrade latest prices for keys 99000001..99000002: a row has no readable -Key, so no row of the batch is used.',
      '1 batch of latest prices could not be read; the securities in it have no currency divider and were NOT uploaded.',
    ]);
  });

  it('still skips a key listed twice when the scraper did not check the batch (validation off)', () => {
    const plan = planSecurityPriceUpload(
      result(
        [history('99000001', [{ date: '2026-11-04', close: 12 }])],
        [table(['99000001'], [usd('99000001'), usd('99000001', { CurrencyDivider: 100 })], { isValid: null })],
      ),
      { includeLastKnown: true },
    );
    expect(plan.prices).toEqual([]);
    expect(plan.warnings).toEqual([
      'The bank listed 1 security more than once in its latest prices; its prices were NOT uploaded.',
    ]);
  });

  it('says NOT applied on an apply, and leaves dates with no usable close to the caller', () => {
    const plan = planSecurityPriceUpload(
      result(
        [
          history('99000001', [
            { date: '2026-11-03', close: 11 },
            { date: '2026-11-04', close: null },
            { date: '2026-11-05', close: 12 },
            { date: '2026-11-05', close: 13 },
          ]),
          history('99000002', [{ date: '2026-11-04', close: 12 }]),
        ],
        [table(['99000001', '99000002'], [usd('99000001'), usd('99000002', { CurrencyDivider: 10 })])],
      ),
      { includeLastKnown: false, purpose: 'apply' },
    );
    expect(plan.unusableDates).toEqual(new Map([['99000001', 2]]));
    expect(plan.warnings).toEqual([
      '1 security has no currency code, or no currency divider of 1 or 100, from the bank, so its prices were NOT applied.',
    ]);
  });

  it("reports the scraper's issue lines, and still uses the data", () => {
    const plan = planSecurityPriceUpload(
      result(
        [
          history('99000001', [{ date: '2026-11-04', close: 12 }], {
            isValid: false,
            errors: ['History.Entry[0].NewField: unrecognized key'],
          }),
        ],
        [
          table(['99000001'], [usd('99000001')], {
            isValid: false,
            errors: ['Table.-Total: missing'],
          }),
        ],
      ),
      { includeLastKnown: true },
    );
    expect(plan.prices).toHaveLength(1);
    expect(plan.warnings).toEqual([
      'Latest prices: Table.-Total: missing',
      'Price history: History.Entry[0].NewField: unrecognized key',
    ]);
  });
});

function restatement(
  id: string,
  securityKey: string,
  extra: Partial<PoalimSecurityPriceRestatement> = {},
): PoalimSecurityPriceRestatement {
  return {
    id,
    securityKey,
    firstDetectedAt: '2026-11-20T08:00:00.000Z',
    lastDetectedAt: '2026-11-20T08:00:00.000Z',
    lastChangedDate: '2026-11-18',
    fetchFrom: '2026-01-05',
    impliedRatio: 0.5,
    changedCount: 1,
    changes: [{ date: '2026-11-18', storedPrice: 40, newPrice: 20 }],
    ...extra,
  };
}

describe('reviewSecurityRestatements', () => {
  it('offers one entry per security, based on its last open restatement, fetched from the earliest date', () => {
    const reviews = reviewSecurityRestatements([
      restatement('r-1', '99000001', { fetchFrom: '2026-02-01' }),
      restatement('r-2', '99000001', {
        fetchFrom: '2026-01-05',
        firstDetectedAt: '2026-11-25T08:00:00.000Z',
        impliedRatio: 0.98,
        changes: [{ date: '2026-11-21', storedPrice: 20, newPrice: 19.6 }],
      }),
      restatement('r-3', '99000002'),
    ]);
    expect(reviews.map(r => [r.securityKey, r.basedOnRestatementId, r.fetchFrom])).toEqual([
      ['99000001', 'r-2', '2026-01-05'],
      ['99000002', 'r-3', '2026-01-05'],
    ]);
    expect(reviews[0]!.entry).toMatchObject({
      id: '99000001',
      title: 'Security 99000001',
      changedFields: [
        { field: '2026-11-18', oldValue: '40', newValue: '20' },
        { field: '2026-11-21', oldValue: '20', newValue: '19.6' },
      ],
    });
    expect(reviews[0]!.entry.note).toMatch(/looks like a 2-for-1 split.*new ÷ stored ≈ 0\.98$/);
  });

  it('lists at most ten dates and says how many more changed', () => {
    const changes = Array.from({ length: 12 }, (_, i) => ({
      date: `2026-10-${String(i + 1).padStart(2, '0')}`,
      storedPrice: 40,
      newPrice: 20,
    }));
    const [review] = reviewSecurityRestatements([
      restatement('r-1', '99000001', { changes, changedCount: 30 }),
    ]);
    expect(review!.entry.changedFields).toHaveLength(10);
    expect(review!.entry.note).toMatch(/20 more changed dates not listed/);
  });
});

// ── The price step, end to end on fakes ──

const TARGETS = [
  { securityKey: '99000001', fetchFrom: '2026-11-02' },
  { securityKey: '99000002', fetchFrom: '2026-11-02' },
];

function priceResult(keys: string[]): HapoalimSecurityPricesResult {
  return result(
    keys.map(key => history(key, [{ date: '2026-11-04', close: 12 }])),
    [table(keys, keys.map(key => usd(key)))],
  );
}

function deps(overrides: Partial<SecurityPricesDeps> = {}) {
  const messages: ServerMessage[] = [];
  const uploadClient = {
    poalimSecurityPriceTargets: vi.fn(async () => TARGETS),
    uploadPoalimSecurityPrices: vi.fn(async () => ({
      inserted: 1,
      updated: 1,
      unchanged: 3,
      pendingRestatements: [] as PoalimSecurityPriceRestatement[],
    })),
    applyPoalimSecurityPriceRestatements: vi.fn(async () => ({
      inserted: 1,
      updated: 2,
      unchanged: 0,
      removed: 0,
    })),
  };
  // `ask` is the user's choice of ids; `askForAnswer` wraps it as an answer unless a test says
  // nobody answered.
  const ask = vi.fn(async (_request: RestatementsAsk) => [] as string[]);
  const restatementsGate = {
    ask,
    askForAnswer: vi.fn(
      async (request: RestatementsAsk): Promise<RestatementsAnswer> => ({
        updateIds: await ask(request),
        answered: true,
      }),
    ),
  };
  const getSecurityPrices = vi.fn(
    async (targets: ReadonlyArray<{ key: string }>, _options: { toDate: Date }) =>
      priceResult(targets.map(t => t.key)),
  );
  const all: SecurityPricesDeps = {
    sourceId: 'src-1',
    emit: msg => messages.push(msg),
    uploadClient,
    restatementsGate,
    getSecurityPrices,
    now: () => TO,
    ...overrides,
  };
  return { all, messages, uploadClient, restatementsGate, getSecurityPrices };
}

const doneOf = (messages: ServerMessage[], step: string) =>
  messages.filter(m => m.type === 'task-month-uploaded' && m.month === step);
const warningsOf = (messages: ServerMessage[], step: string) =>
  messages
    .filter(m => m.type === 'task-step-warning' && m.step === step)
    .map(m => (m as { message: string }).message);

describe('runPoalimSecurityPrices', () => {
  it('fetches the targets on one call from their local fetchFrom day, then uploads', async () => {
    const d = deps();
    await runPoalimSecurityPrices(d.all);

    expect(d.getSecurityPrices).toHaveBeenCalledOnce();
    const [targets, options] = d.getSecurityPrices.mock.calls[0]! as unknown as [
      Array<{ key: string; fromDate: Date }>,
      { toDate: Date },
    ];
    expect(targets.map(t => [t.key, t.fromDate.getFullYear(), t.fromDate.getMonth(), t.fromDate.getDate()])).toEqual([
      ['99000001', 2026, 10, 2],
      ['99000002', 2026, 10, 2],
    ]);
    expect(options.toDate).toBe(TO);
    expect(d.uploadClient.uploadPoalimSecurityPrices).toHaveBeenCalledOnce();
    expect(doneOf(d.messages, SECURITY_PRICES_STEP)).toEqual([
      expect.objectContaining({ inserted: 2, skipped: 3 }),
    ]);
    expect(d.restatementsGate.ask).not.toHaveBeenCalled();
  });

  it('ends as done with nothing to fetch when there are no targets', async () => {
    const d = deps();
    d.uploadClient.poalimSecurityPriceTargets.mockResolvedValueOnce([]);
    await runPoalimSecurityPrices(d.all);
    expect(d.getSecurityPrices).not.toHaveBeenCalled();
    expect(doneOf(d.messages, SECURITY_PRICES_STEP)).toHaveLength(1);
  });

  it.each([
    ['the targets query fails', (d: ReturnType<typeof deps>) =>
      d.uploadClient.poalimSecurityPriceTargets.mockRejectedValueOnce(new Error('offline'))],
    ['the bank fetch fails', (d: ReturnType<typeof deps>) =>
      d.getSecurityPrices.mockRejectedValueOnce(new Error('session ended'))],
    ['the upload is refused', (d: ReturnType<typeof deps>) =>
      d.uploadClient.uploadPoalimSecurityPrices.mockRejectedValueOnce(
        new UploadError('Invalid close price'),
      )],
  ])('warns NOT uploaded and still ends as done when %s', async (_name, breakIt) => {
    const d = deps();
    breakIt(d);
    await expect(runPoalimSecurityPrices(d.all)).resolves.toBeUndefined();
    expect(warningsOf(d.messages, SECURITY_PRICES_STEP)).toEqual([
      expect.stringContaining('NOT'),
    ]);
    expect(doneOf(d.messages, SECURITY_PRICES_STEP)).toEqual([
      expect.objectContaining({ inserted: 0, skipped: 0 }),
    ]);
  });

  it('asks about every open restatement, and applies the approved ones one security per call', async () => {
    const d = deps();
    d.uploadClient.uploadPoalimSecurityPrices.mockResolvedValueOnce({
      inserted: 0,
      updated: 0,
      unchanged: 2,
      pendingRestatements: [
        restatement('r-1', '99000001', { fetchFrom: '2026-03-01' }),
        restatement('r-2', '99000001', { fetchFrom: '2026-01-05' }),
        restatement('r-3', '99000002', { fetchFrom: '2026-02-01' }),
        restatement('r-4', '99000009'),
      ],
    });
    d.restatementsGate.ask.mockResolvedValueOnce(['99000001', '99000002']);
    await runPoalimSecurityPrices(d.all);

    expect(d.restatementsGate.ask).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'security-prices',
        restatements: [
          expect.objectContaining({ id: '99000001' }),
          expect.objectContaining({ id: '99000002' }),
          expect.objectContaining({ id: '99000009' }),
        ],
      }),
    );
    // The full history, from the earliest fetchFrom of each approved security.
    const [targets] = d.getSecurityPrices.mock.calls[1]! as unknown as [
      Array<{ key: string; fromDate: Date }>,
    ];
    expect(targets.map(t => [t.key, t.fromDate.getMonth(), t.fromDate.getDate()])).toEqual([
      ['99000001', 0, 5],
      ['99000002', 1, 1],
    ]);
    expect(d.uploadClient.applyPoalimSecurityPriceRestatements.mock.calls).toEqual([
      [
        [
          {
            securityKey: '99000001',
            basedOnRestatementId: 'r-2',
            prices: [expect.objectContaining({ securityKey: '99000001', source: 'HISTORY' })],
          },
        ],
      ],
      [
        [
          {
            securityKey: '99000002',
            basedOnRestatementId: 'r-3',
            prices: [expect.objectContaining({ securityKey: '99000002', source: 'HISTORY' })],
          },
        ],
      ],
    ]);
    expect(doneOf(d.messages, SECURITY_PRICE_RESTATEMENTS_STEP)).toEqual([
      expect.objectContaining({ inserted: 6, skipped: 0 }),
    ]);
  });

  it("keeps a refusal with its security: the server's message is a warning, the others apply", async () => {
    const d = deps();
    d.uploadClient.uploadPoalimSecurityPrices.mockResolvedValueOnce({
      inserted: 0,
      updated: 0,
      unchanged: 0,
      pendingRestatements: [restatement('r-1', '99000001'), restatement('r-3', '99000002')],
    });
    d.restatementsGate.ask.mockResolvedValueOnce(['99000001', '99000002']);
    d.uploadClient.applyPoalimSecurityPriceRestatements.mockRejectedValueOnce(
      new UploadError(
        'Security 99000001 has a newer restatement than r-1: the bank rewrote its history again, so fetch it again',
      ),
    );
    await runPoalimSecurityPrices(d.all);

    expect(d.uploadClient.applyPoalimSecurityPriceRestatements).toHaveBeenCalledTimes(2);
    expect(warningsOf(d.messages, SECURITY_PRICE_RESTATEMENTS_STEP)).toEqual([
      expect.stringMatching(/NOT applied: .*newer restatement.* offered again on the next scrape/),
    ]);
    expect(doneOf(d.messages, SECURITY_PRICE_RESTATEMENTS_STEP)).toEqual([
      expect.objectContaining({ inserted: 3 }),
    ]);
  });

  it('fetches an approved history up to today, read after the user answers, and applies all of it', async () => {
    const answeredAt = new Date(2026, 11, 1, 9, 30); // the review took past midnight
    const now = vi.fn().mockReturnValueOnce(TO).mockReturnValue(answeredAt);
    const d = deps({ now });
    d.uploadClient.uploadPoalimSecurityPrices.mockResolvedValueOnce({
      inserted: 0,
      updated: 0,
      unchanged: 0,
      pendingRestatements: [restatement('r-1', '99000001', { fetchFrom: '2026-01-05' })],
    });
    d.restatementsGate.ask.mockResolvedValueOnce(['99000001']);
    d.getSecurityPrices
      .mockImplementationOnce(async targets => priceResult(targets.map(t => t.key)))
      .mockImplementationOnce(async (_targets, { toDate }) =>
        result(
          [
            history(
              '99000001',
              [
                { date: '2026-01-05', close: 20 },
                { date: '2026-11-30', close: 21 },
                { date: '2026-12-01', close: 22 },
              ],
              { fromDate: new Date(2026, 0, 5), toDate },
            ),
          ],
          [table(['99000001'], [usd('99000001')])],
        ),
      );
    await runPoalimSecurityPrices(d.all);

    const [, options] = d.getSecurityPrices.mock.calls[1]! as unknown as [unknown, { toDate: Date }];
    expect(options.toDate).toBe(answeredAt);
    const [[applied]] = d.uploadClient.applyPoalimSecurityPriceRestatements.mock.calls as unknown as [
      [Array<{ prices: Array<{ date: string }> }>],
    ];
    expect(applied![0]!.prices.map(p => p.date)).toEqual(['2026-01-05', '2026-11-30', '2026-12-01']);
  });

  it("warns NOT applied with the server's reason when the history stops short, and goes on", async () => {
    const reason =
      'The history applied to security 99000001 ends on 2026-11-04, before its close on 2026-11-27 stored before the rewrite: applying it would keep that close on the old basis';
    const d = deps();
    d.uploadClient.uploadPoalimSecurityPrices.mockResolvedValueOnce({
      inserted: 0,
      updated: 0,
      unchanged: 0,
      pendingRestatements: [restatement('r-1', '99000001'), restatement('r-3', '99000002')],
    });
    d.restatementsGate.ask.mockResolvedValueOnce(['99000001', '99000002']);
    d.uploadClient.applyPoalimSecurityPriceRestatements.mockRejectedValueOnce(
      new UploadError(`applyPoalimSecurityPriceRestatements failed: ${reason}`, 'Code: BAD_USER_INPUT', {
        code: 'BAD_USER_INPUT',
        serverMessage: reason,
      }),
    );
    await expect(runPoalimSecurityPrices(d.all)).resolves.toBeUndefined();

    expect(warningsOf(d.messages, SECURITY_PRICE_RESTATEMENTS_STEP)).toEqual([
      `The rewritten price history of security 99000001 was NOT applied: Accounter refused it: ${reason}. It is offered again on the next scrape.`,
    ]);
    expect(d.uploadClient.applyPoalimSecurityPriceRestatements).toHaveBeenCalledTimes(2);
    expect(doneOf(d.messages, SECURITY_PRICE_RESTATEMENTS_STEP)).toEqual([
      expect.objectContaining({ inserted: 3, skipped: 0 }),
    ]);
  });

  it('uploads no price of a key whose latest-prices row has no currency code', async () => {
    const d = deps();
    d.getSecurityPrices.mockImplementationOnce(async () => {
      const { CurrencyCode: _renamed, ...noCode } = usd('99000002');
      return result(
        [
          history('99000001', [{ date: '2026-11-04', close: 12 }]),
          history('99000002', [{ date: '2026-11-04', close: 13 }]),
        ],
        [table(['99000001', '99000002'], [usd('99000001'), noCode])],
      );
    });
    await runPoalimSecurityPrices(d.all);

    const [[uploaded]] = d.uploadClient.uploadPoalimSecurityPrices.mock.calls as unknown as [
      [Array<{ securityKey: string }>],
    ];
    expect(uploaded!.map(p => p.securityKey)).toEqual(['99000001']);
    expect(warningsOf(d.messages, SECURITY_PRICES_STEP)).toEqual([
      expect.stringMatching(/^1 security has no currency code, .* NOT uploaded\.$/),
    ]);
  });

  it('applies no rewritten history of a key whose latest-prices row has no currency code', async () => {
    const d = deps();
    d.uploadClient.uploadPoalimSecurityPrices.mockResolvedValueOnce({
      inserted: 0,
      updated: 0,
      unchanged: 0,
      pendingRestatements: [restatement('r-1', '99000001'), restatement('r-3', '99000002')],
    });
    d.restatementsGate.ask.mockResolvedValueOnce(['99000001', '99000002']);
    d.getSecurityPrices
      .mockImplementationOnce(async targets => priceResult(targets.map(t => t.key)))
      .mockImplementationOnce(async () => {
        const { CurrencyCode: _renamed, ...noCode } = usd('99000001');
        return result(
          [
            history('99000001', [{ date: '2026-11-04', close: 12 }]),
            history('99000002', [{ date: '2026-11-04', close: 13 }]),
          ],
          [table(['99000001', '99000002'], [noCode, usd('99000002')])],
        );
      });
    await runPoalimSecurityPrices(d.all);

    expect(d.uploadClient.applyPoalimSecurityPriceRestatements.mock.calls).toEqual([
      [[expect.objectContaining({ securityKey: '99000002' })]],
    ]);
    expect(warningsOf(d.messages, SECURITY_PRICE_RESTATEMENTS_STEP)).toEqual([
      expect.stringMatching(/^1 security has no currency code, .* NOT applied\.$/),
      expect.stringMatching(/^The rewritten price history of security 99000001 was NOT applied: .* offered again/),
    ]);
    expect(doneOf(d.messages, SECURITY_PRICE_RESTATEMENTS_STEP)).toHaveLength(1);
  });

  it('applies nothing for a security whose full history has a date with no usable close', async () => {
    const d = deps();
    d.uploadClient.uploadPoalimSecurityPrices.mockResolvedValueOnce({
      inserted: 0,
      updated: 0,
      unchanged: 0,
      pendingRestatements: [restatement('r-1', '99000001'), restatement('r-3', '99000002')],
    });
    d.restatementsGate.ask.mockResolvedValueOnce(['99000001', '99000002']);
    d.getSecurityPrices
      .mockImplementationOnce(async targets => priceResult(targets.map(t => t.key)))
      .mockImplementationOnce(async () =>
        result(
          [
            history('99000001', [
              { date: '2026-11-03', close: 11 },
              { date: '2026-11-04', close: null },
              { date: '2026-11-05', close: 12 },
            ]),
            history('99000002', [{ date: '2026-11-04', close: 13 }]),
          ],
          [table(['99000001', '99000002'], [usd('99000001'), usd('99000002')])],
        ),
      );
    await runPoalimSecurityPrices(d.all);

    // Applying 99000001 would delete its stored close of the dropped date.
    expect(d.uploadClient.applyPoalimSecurityPriceRestatements.mock.calls).toEqual([
      [[expect.objectContaining({ securityKey: '99000002' })]],
    ]);
    expect(warningsOf(d.messages, SECURITY_PRICE_RESTATEMENTS_STEP)).toEqual([
      "The rewritten price history of security 99000001 was NOT applied: the bank's full history has 1 date with no usable close. It is offered again on the next scrape, and stays NOT applied until the bank publishes a close for that date.",
    ]);
    expect(doneOf(d.messages, SECURITY_PRICE_RESTATEMENTS_STEP)).toHaveLength(1);
  });

  it('says how many stored closes an apply removed', async () => {
    const d = deps();
    d.uploadClient.uploadPoalimSecurityPrices.mockResolvedValueOnce({
      inserted: 0,
      updated: 0,
      unchanged: 0,
      pendingRestatements: [restatement('r-1', '99000001')],
    });
    d.restatementsGate.ask.mockResolvedValueOnce(['99000001']);
    d.uploadClient.applyPoalimSecurityPriceRestatements.mockResolvedValueOnce({
      inserted: 0,
      updated: 4,
      unchanged: 1,
      removed: 2,
    });
    await runPoalimSecurityPrices(d.all);

    expect(warningsOf(d.messages, SECURITY_PRICE_RESTATEMENTS_STEP)).toEqual([
      "Applying the rewritten price history of security 99000001 removed 2 stored closes: the bank's new history has no close on those dates.",
    ]);
    expect(doneOf(d.messages, SECURITY_PRICE_RESTATEMENTS_STEP)).toEqual([
      expect.objectContaining({ inserted: 4, skipped: 1 }),
    ]);
  });

  it('fetches and applies nothing when the user skips', async () => {
    const d = deps();
    d.uploadClient.uploadPoalimSecurityPrices.mockResolvedValueOnce({
      inserted: 0,
      updated: 0,
      unchanged: 0,
      pendingRestatements: [restatement('r-1', '99000001')],
    });
    await runPoalimSecurityPrices(d.all);
    expect(d.getSecurityPrices).toHaveBeenCalledOnce();
    expect(d.uploadClient.applyPoalimSecurityPriceRestatements).not.toHaveBeenCalled();
  });

  it('says the rewrites were NOT applied when nobody answered, unlike an explicit skip', async () => {
    const d = deps();
    d.uploadClient.uploadPoalimSecurityPrices.mockResolvedValueOnce({
      inserted: 0,
      updated: 0,
      unchanged: 0,
      pendingRestatements: [restatement('r-1', '99000001'), restatement('r-2', '99000002')],
    });
    d.restatementsGate.askForAnswer.mockResolvedValueOnce({ updateIds: [], answered: false });
    await runPoalimSecurityPrices(d.all);
    expect(d.getSecurityPrices).toHaveBeenCalledOnce();
    expect(warningsOf(d.messages, SECURITY_PRICE_RESTATEMENTS_STEP)).toEqual([
      '2 price-history rewrites were NOT applied: no answer was given; they will be offered again on the next scrape.',
    ]);

    // An explicit skip stays silent.
    const skipped = deps();
    skipped.uploadClient.uploadPoalimSecurityPrices.mockResolvedValueOnce({
      inserted: 0,
      updated: 0,
      unchanged: 0,
      pendingRestatements: [restatement('r-1', '99000001')],
    });
    await runPoalimSecurityPrices(skipped.all);
    expect(warningsOf(skipped.messages, SECURITY_PRICE_RESTATEMENTS_STEP)).toEqual([]);
  });

  it('says it in the singular for one unanswered rewrite', async () => {
    const d = deps();
    d.uploadClient.uploadPoalimSecurityPrices.mockResolvedValueOnce({
      inserted: 0,
      updated: 0,
      unchanged: 0,
      pendingRestatements: [restatement('r-1', '99000001')],
    });
    d.restatementsGate.askForAnswer.mockResolvedValueOnce({ updateIds: [], answered: false });
    await runPoalimSecurityPrices(d.all);
    expect(warningsOf(d.messages, SECURITY_PRICE_RESTATEMENTS_STEP)).toEqual([
      '1 price-history rewrite was NOT applied: no answer was given; it will be offered again on the next scrape.',
    ]);
  });

  it('fails on a closed browser instead of warning, in the price fetch and the full-history fetch', async () => {
    const gone = Object.assign(new Error('Target page, context or browser has been closed'), {
      name: 'TargetClosedError',
    });
    const d = deps();
    d.getSecurityPrices.mockRejectedValueOnce(gone);
    await expect(runPoalimSecurityPrices(d.all)).rejects.toBe(gone);
    expect(warningsOf(d.messages, SECURITY_PRICES_STEP)).toEqual([]);

    const later = deps();
    later.uploadClient.uploadPoalimSecurityPrices.mockResolvedValueOnce({
      inserted: 0,
      updated: 0,
      unchanged: 0,
      pendingRestatements: [restatement('r-1', '99000001')],
    });
    later.restatementsGate.ask.mockResolvedValueOnce(['99000001']);
    later.getSecurityPrices
      .mockImplementationOnce(async targets => priceResult(targets.map(t => t.key)))
      .mockRejectedValueOnce(gone);
    await expect(runPoalimSecurityPrices(later.all)).rejects.toBe(gone);
    expect(warningsOf(later.messages, SECURITY_PRICE_RESTATEMENTS_STEP)).toEqual([]);
  });

  it('warns NOT applied when the full-history fetch fails', async () => {
    const d = deps();
    d.uploadClient.uploadPoalimSecurityPrices.mockResolvedValueOnce({
      inserted: 0,
      updated: 0,
      unchanged: 0,
      pendingRestatements: [restatement('r-1', '99000001')],
    });
    d.restatementsGate.ask.mockResolvedValueOnce(['99000001']);
    d.getSecurityPrices
      .mockImplementationOnce(async targets => priceResult(targets.map(t => t.key)))
      .mockRejectedValueOnce(new Error('session ended'));
    await runPoalimSecurityPrices(d.all);
    expect(warningsOf(d.messages, SECURITY_PRICE_RESTATEMENTS_STEP)).toEqual([
      expect.stringMatching(/NOT applied.*offered again/),
    ]);
    expect(doneOf(d.messages, SECURITY_PRICE_RESTATEMENTS_STEP)).toHaveLength(1);
  });
});
