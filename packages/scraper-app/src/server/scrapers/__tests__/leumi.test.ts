import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerMessage } from '../../../shared/ws-protocol.js';
import { scrapeLeumi, type LeumiFound } from '../leumi.js';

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
    getIlsTransactions: vi.fn(async (accountIndex: number) => {
      calls.push(`ils ${accountIndex}`);
      return ok({ HistoryTransactionsItems: [] });
    }),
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
      return ok({ currency: 'USD', transactions: [] });
    }),
  };
}

let calls: string[];
let emitted: ServerMessage[];
const emit = (msg: ServerMessage) => emitted.push(msg);

beforeEach(async () => {
  calls = [];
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
