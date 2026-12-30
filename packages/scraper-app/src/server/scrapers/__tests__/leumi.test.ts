import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerMessage } from '../../../shared/ws-protocol.js';
import {
  leumiIlsWindows,
  mergeLeumiIlsWindows,
  scrapeLeumi,
  type LeumiFound,
} from '../leumi.js';

vi.mock('@accounter/modern-poalim-scraper', () => ({ init: vi.fn() }));

const CREDS = { id: 'leumi-1', username: 'u', password: 'p' };
const FROM = new Date(2026, 0, 1);
const TO = new Date(2026, 0, 20);

const ok = <T>(data: T) => ({ isValid: true as const, data });

const account = (
  accountIndex: number,
  number: string,
  maskedNumber: string,
  currencyCode: string | null,
) => ({ accountIndex, number, maskedNumber, maskedParentForeignAccNumber: null, currencyCode });

/** A bank with two shekel accounts (the second with a card), and one dollar account. */
function fakeBank(calls: string[]) {
  return {
    getAllAccounts: vi.fn(async () => {
      calls.push('accounts');
      return ok({
        RequestsItems: [
          {
            requestDescription: 'CheckingAccounts',
            AccountsItems: [
              account(0, '111', '800-111', '80'),
              account(1, '222', '801-222', '80'),
            ],
          },
          {
            requestDescription: 'ForeignAccounts',
            AccountsItems: [account(2, '333', 'USD 333', '1')],
          },
        ],
      });
    }),
    getCreditCards: vi.fn(async (accountIndex: number) => {
      calls.push(`cards ${accountIndex}`);
      return ok({
        CreditCardsItems:
          accountIndex === 1
            ? [{ CardIndex: 0, CardLast4Digits: '9999', RelatedAccountNumber: '222' }]
            : [],
      });
    }),
    getIlsTransactions: vi.fn(
      async (accountIndex: number, range: { fromDate: Date; toDate: Date }) => {
        calls.push(`ils ${accountIndex}`);
        ilsRanges.push(range);
        // One row per window, named by the window's last day.
        return ok({
          HistoryTransactionsItems: [
            { FITID: range.toDate.toDateString(), Amount: -5.5, RunningBalance: 100 },
          ],
        });
      },
    ),
    getCreditCardTransactions: vi.fn(async ({ cardIndex }: { cardIndex: number }) => {
      calls.push(`card ${cardIndex}`);
      return ok({ Activity: null });
    }),
    getForeignAccounts: vi.fn(async () => {
      calls.push('foreign accounts');
      return [{ value: '2' }];
    }),
    getForeignTransactions: vi.fn(async () => {
      calls.push('foreign');
      return ok({ currency: 'USD', fromDate: '01/01/26', transactions: [] });
    }),
  };
}

let calls: string[];
let ilsRanges: { fromDate: Date; toDate: Date }[];
let emitted: ServerMessage[];
const emit = (msg: ServerMessage) => emitted.push(msg);

beforeEach(async () => {
  calls = [];
  ilsRanges = [];
  emitted = [];
  const { init } = await import('@accounter/modern-poalim-scraper');
  vi.mocked(init).mockResolvedValue({
    leumi: vi.fn(async () => fakeBank(calls)),
    close: vi.fn(async () => {}),
  } as unknown as Awaited<ReturnType<typeof init>>);
});

describe('scrapeLeumi with an account gate', () => {
  it('lists every account and card, then asks the gate, before reading any transactions', async () => {
    let found: LeumiFound | undefined;
    await scrapeLeumi(CREDS, FROM, TO, true, emit, async f => {
      found = f;
      calls.push('gate');
      return new Set();
    });

    expect(calls.slice(0, 4)).toEqual(['accounts', 'cards 0', 'cards 1', 'gate']);
    expect(found).toEqual({
      accounts: [
        { accountNumber: '111', branchNumber: 800, kind: 'ils', currency: 'ILS' },
        { accountNumber: '222', branchNumber: 801, kind: 'ils', currency: 'ILS' },
        { accountNumber: '333', branchNumber: null, kind: 'foreign', currency: 'USD' },
      ],
      cards: [{ cardLast4: '9999', relatedAccountNumber: '222' }],
    });
    expect(calls).toContain('ils 0');
    expect(calls).toContain('foreign');
  });

  it('does not read what the gate says to skip, and marks those accounts ignored', async () => {
    const result = await scrapeLeumi(
      CREDS,
      FROM,
      TO,
      true,
      emit,
      async () => new Set(['222', '9999', '333']),
    );

    expect(calls).not.toContain('ils 1');
    expect(calls).not.toContain('card 0');
    expect(calls).not.toContain('foreign');
    expect(result.ilsData.map(d => d.accountNumber)).toEqual(['111']);
    expect(result.creditCardData).toEqual([]);
    expect(result.foreignData).toEqual([]);
    expect(emitted.filter(m => m.type === 'task-account-vault-checked')).toEqual([
      { type: 'task-account-vault-checked', sourceId: 'leumi-1', accountId: '801-222', status: 'ignored' },
      { type: 'task-account-vault-checked', sourceId: 'leumi-1', accountId: '333', status: 'ignored' },
      { type: 'task-account-vault-checked', sourceId: 'leumi-1', accountId: '9999', status: 'ignored' },
    ]);
  });

  it('reads nothing when the gate gives up', async () => {
    await expect(
      scrapeLeumi(CREDS, FROM, TO, true, emit, async () => {
        throw new Error('blocked');
      }),
    ).rejects.toThrow('blocked');

    expect(calls).toEqual(['accounts', 'cards 0', 'cards 1']);
  });
});

/** A booked shekel row with the fields these tests tell rows apart by. */
const ilsRow = (FITID: string, Amount: number, RunningBalance: number) =>
  ({ FITID, Amount, RunningBalance }) as Parameters<typeof mergeLeumiIlsWindows>[0][number][number];

describe('leumiIlsWindows', () => {
  it('splits a long range into month windows, newest first, from end to start', () => {
    const from = new Date(2024, 11, 11);
    const to = new Date(2026, 11, 11);
    const windows = leumiIlsWindows(from, to);

    expect(windows).toHaveLength(24);
    expect(windows[0]).toEqual({ fromDate: new Date(2026, 10, 11), toDate: to });
    expect(windows.at(-1)).toEqual({ fromDate: from, toDate: new Date(2025, 0, 11) });
    // Every window ends on the day the one after it (older) starts: no day is left out.
    for (let i = 1; i < windows.length; i++) {
      expect(windows[i]!.toDate).toEqual(windows[i - 1]!.fromDate);
    }
  });

  it('reads a range of a month or less in one request', () => {
    expect(leumiIlsWindows(FROM, TO)).toEqual([{ fromDate: FROM, toDate: TO }]);
  });
});

describe('mergeLeumiIlsWindows', () => {
  it('keeps a row two windows both returned once, and rows that only share a reference', () => {
    const shared = ilsRow('100', -5.5, 1000);
    const merged = mergeLeumiIlsWindows([
      [ilsRow('101', 100, 1100), shared],
      [shared, ilsRow('100', -2, 1005.5)],
    ]);

    expect(merged).toEqual([ilsRow('101', 100, 1100), shared, ilsRow('100', -2, 1005.5)]);
  });
});

describe('scrapeLeumi date range', () => {
  it('reads the shekel account a month at a time over the whole range', async () => {
    const from = new Date(2026, 8, 11);
    const to = new Date(2026, 11, 11);
    const result = await scrapeLeumi(CREDS, from, to, true, emit, async () => new Set(['222']));

    expect(ilsRanges).toEqual([
      { fromDate: new Date(2026, 10, 11), toDate: to },
      { fromDate: new Date(2026, 9, 11), toDate: new Date(2026, 10, 11) },
      { fromDate: from, toDate: new Date(2026, 9, 11) },
    ]);
    expect(result.ilsData).toHaveLength(1);
    expect(result.ilsData[0]!.transactions.map(t => t.FITID)).toEqual(
      ilsRanges.map(range => range.toDate.toDateString()),
    );
  });

  it('warns on the account when the foreign-currency page starts later than asked', async () => {
    await scrapeLeumi(CREDS, new Date(2024, 0, 1), TO, true, emit, async () => new Set());

    expect(emitted).toContainEqual({
      type: 'task-account-warning',
      sourceId: 'leumi-1',
      accountId: '333',
      txnType: 'foreign',
      message:
        'Leumi serves foreign-currency activity from 01/01/26 only: earlier transactions were not read.',
    });
  });

  it('does not warn when the foreign-currency page served the whole range', async () => {
    await scrapeLeumi(CREDS, FROM, TO, true, emit, async () => new Set());

    expect(emitted.filter(m => m.type === 'task-account-warning')).toEqual([]);
  });
});
