import { beforeEach, describe, expect, it, vi } from 'vitest';
import { otsarIlsVars } from '../../graphql/mutations.js';
import type { FoundAccounts } from '../../source-gate.js';
import { scrapeOtsarHahayal, type OtsarHahayalIlsData } from '../otsar-hahayal.js';

vi.mock('@accounter/modern-poalim-scraper', () => ({ init: vi.fn() }));

const CREDS = { id: 'otsar-1', userCode: 'u', password: 'p' };
const FROM = new Date(2026, 0, 1);
const TO = new Date(2026, 0, 20);

const CARD_A = { resourceId: 'a', cardType: 1, debitDay: 2, maskedPan: '1111' };
const CARD_B = { resourceId: 'b', cardType: 1, debitDay: 2, maskedPan: '2222' };

function fakeBank(calls: string[]) {
  return {
    getAccounts: vi.fn(async () => {
      calls.push('accounts');
      return {
        data: [
          { account: '100', branch: '7', bank: '14' },
          { account: '200', branch: '7', bank: '14' },
        ],
      };
    }),
    ilsTransactions: vi.fn(async ({ accountNumber }: { accountNumber: number }) => {
      calls.push(`ils ${accountNumber}`);
      return { data: { accountType: 1, transactions: [{ bfbSource: '1' }] } };
    }),
    foreignTransactions: vi.fn(async () => {
      calls.push('foreign');
      return [
        { metadata: { account: 100, subAccount: '1', branch: 7 }, transactions: [] },
        { metadata: { account: 100, subAccount: '2', branch: 7 }, transactions: [] },
      ];
    }),
    getCreditCards: vi.fn(async () => {
      calls.push('cards');
      return { data: { cards: [CARD_A, CARD_B] } };
    }),
    getCreditCardTransactions: vi.fn(async ({ resourceId }: { resourceId: string }, month: string) => {
      calls.push(`card ${resourceId} ${month}`);
      return { data: { localDeals: { deals: [{ id: resourceId, month }] } } };
    }),
    close: vi.fn(async () => {}),
  };
}

let calls: string[];

beforeEach(async () => {
  calls = [];
  const { init } = await import('@accounter/modern-poalim-scraper');
  vi.mocked(init).mockResolvedValue({
    otsarHahayal: vi.fn(async () => fakeBank(calls)),
    close: vi.fn(async () => {}),
  } as unknown as Awaited<ReturnType<typeof init>>);
});

describe('scrapeOtsarHahayal with an account gate', () => {
  it('checks each kind of account as soon as it is listed', async () => {
    const seen: FoundAccounts[] = [];
    await scrapeOtsarHahayal(CREDS, FROM, TO, true, () => {}, async found => {
      seen.push(found);
      calls.push('gate');
      return new Set();
    });

    expect(calls).toEqual([
      'accounts',
      'gate',
      'ils 100',
      'ils 200',
      'foreign',
      'gate',
      'cards',
      'gate',
      'card a 2026-01-01',
      'card a 2026-02-01',
      'card b 2026-01-01',
      'card b 2026-02-01',
    ]);
    expect(seen).toEqual([
      [
        {
          sourceType: 'otsar-hahayal',
          payload: [
            { account: '100', branch: '7' },
            { account: '200', branch: '7' },
          ],
        },
      ],
      [
        {
          sourceType: 'otsar-hahayal',
          payload: [
            { account: '100-1', branch: '7' },
            { account: '100-2', branch: '7' },
          ],
        },
      ],
      [{ sourceType: 'otsar-hahayal-credit-card', payload: [{ card: CARD_A }, { card: CARD_B }] }],
    ]);
  });

  it('skips what the user ignores, and shows each of those as ignored', async () => {
    const checked: unknown[] = [];
    const result = await scrapeOtsarHahayal(
      CREDS,
      FROM,
      TO,
      true,
      msg => {
        if (msg.type === 'task-account-vault-checked') checked.push([msg.accountId, msg.status]);
      },
      async () => new Set(['7-200', '7-100-2', '2222']),
    );

    expect(calls).not.toContain('ils 200');
    expect(calls.filter(c => c.startsWith('card b'))).toEqual([]);
    expect(result.ilsData.map(d => d.account.account)).toEqual(['100']);
    expect(result.foreignData.map(d => d.metadata.subAccount)).toEqual(['1']);
    expect(result.creditCardData.map(d => d.card.maskedPan)).toEqual(['1111', '1111']);
    expect(checked).toEqual([
      ['7-200', 'ignored'],
      ['7-100-2', 'ignored'],
      ['2222', 'ignored'],
    ]);
  });
});

describe('scrapeOtsarHahayal credit card billing months', () => {
  it('reads the billing month after dateTo, where deals not yet debited are', async () => {
    // A deal made on 1 Dec 2026 and debited on 2 Jan 2027 is in January's billing period.
    const result = await scrapeOtsarHahayal(
      CREDS,
      new Date(2026, 10, 15),
      new Date(2026, 11, 9),
      true,
      () => {},
    );

    expect(calls.filter(c => c.startsWith('card a'))).toEqual([
      'card a 2026-11-01',
      'card a 2026-12-01',
      'card a 2027-01-01',
    ]);
    expect(
      result.creditCardData
        .filter(d => d.card.maskedPan === '1111')
        .flatMap(d => d.transactions.map(t => (t as unknown as { month: string }).month)),
    ).toEqual(['2026-11-01', '2026-12-01', '2027-01-01']);
  });
});

const CARD_BREAKDOWN = {
  T20C2211: { 'OUT-DATA': { 'ALL-CARDS': { 'KARTIS-DETAILS': { 'OUT-MSKART': '1234' } } } },
};

function ilsTransaction(overrides: Record<string, unknown> = {}) {
  return {
    ActionCode: 0,
    bfbSource: '77',
    closingBalance: 1000,
    comments: null,
    CorrespondentAccount: 0,
    CorrespondentAccountType: 0,
    CorrespondentBank: 0,
    CorrespondentBranch: 0,
    creditAmount: 0,
    CustomerName: ' ',
    dateOfBusinessDay: '2026-01-10T00:00:00',
    dateOfRegistration: '2026-01-10T00:00:00',
    debitAmount: 150,
    DepositorId: 0,
    description: 'CARD DEBIT',
    drillDownUrl: '/drill?SUGBAKA=211&ID=1',
    firstTransactionOfDay: true,
    lastTransactionOfDay: true,
    Name: ' ',
    openingBalance: 1150,
    OprationSource: ' ',
    reference: 42,
    SalaryInd: 0,
    transactionSource: ' ',
    TransactionReason: ' ',
    ...overrides,
  };
}

async function getInitMock() {
  const mod = await import('@accounter/modern-poalim-scraper');
  return mod.init as ReturnType<typeof vi.fn>;
}

const noop = () => {};

describe('scrapeOtsarHahayal', () => {
  it('asks the scraper for the card-debit details', async () => {
    const otsarHahayal = vi.fn().mockResolvedValue({
      getAccounts: vi.fn().mockResolvedValue({ data: [] }),
      close: vi.fn().mockResolvedValue(undefined),
    });
    const initMock = await getInitMock();
    initMock.mockResolvedValue({ otsarHahayal, close: vi.fn().mockResolvedValue(undefined) });

    await scrapeOtsarHahayal(CREDS, FROM, TO, true, noop);

    expect(otsarHahayal).toHaveBeenCalledWith(
      { userCode: 'u', password: 'p' },
      expect.objectContaining({ fetchCardDebitDetails: true }),
    );
  });
});

describe('otsarIlsVars', () => {
  it('passes the card hint and its drill-down data on to the server', () => {
    const ilsData = [
      {
        account: { account: '123456', bank: '014', branch: '001', kinuy: '', name: '', selected: true },
        accountType: 409,
        transactions: [
          ilsTransaction({ originReference: '1234', drillDownData: CARD_BREAKDOWN }),
          ilsTransaction({ reference: 43, drillDownUrl: '' }),
        ],
      },
    ] as unknown as OtsarHahayalIlsData[];

    const { transactions } = otsarIlsVars(ilsData);
    const rows = Array.isArray(transactions) ? transactions : [transactions];

    expect(rows[0]).toMatchObject({
      originReference: '1234',
      drillDownData: JSON.stringify(CARD_BREAKDOWN),
    });
    expect(rows[1]?.originReference).toBeUndefined();
    expect(rows[1]?.drillDownData).toBeUndefined();
  });
});
