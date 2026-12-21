import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../../admin-context/providers/admin-context.provider.js';
import { FinancialEntitiesProvider } from '../../../../financial-entities/providers/financial-entities.provider.js';
import type { IGetAllFinancialEntitiesResult } from '../../../../financial-entities/types.js';
import { LedgerProvider } from '../../../../ledger/providers/ledger.provider.js';
import type { IGetLedgerRecordsByDatesResult } from '../../../../ledger/types.js';
import { yearlyLedgerReport } from '../yearly-ledger-report.resolver.js';

/**
 * The yearly ledger report (כרטסת) with invented figures. The fake ledger provider answers as the
 * SQL does: records by invoice date within the range, both ends included, and balances from the
 * records dated strictly before the given date. That SQL is pinned against a real database in
 * `ledger-balances-before-date.integration.test.ts`.
 */

const OWNER_ID = 'owner-1';

let nextId = 0;

function record(
  invoiceDate: string,
  debit: string,
  credit: string,
  amount: number,
): IGetLedgerRecordsByDatesResult {
  nextId += 1;
  return {
    id: `record-${String(nextId).padStart(3, '0')}`,
    invoice_date: invoiceDate,
    value_date: invoiceDate,
    description: `${debit} / ${credit}`,
    reference1: null,
    debit_entity1: debit,
    debit_local_amount1: String(amount),
    credit_entity1: credit,
    credit_local_amount1: String(amount),
    debit_entity2: null,
    debit_local_amount2: null,
    credit_entity2: null,
    credit_local_amount2: null,
  } as unknown as IGetLedgerRecordsByDatesResult;
}

const FINANCIAL_ENTITIES = [
  { id: 'bank', name: 'Bank', sort_code: 100 },
  { id: 'accrued-income', name: 'Accrued income', sort_code: 140 },
  { id: 'deposit', name: 'Deposit', sort_code: 150 },
  { id: 'prepaid', name: 'Prepaid expenses', sort_code: 160 },
  { id: 'equity', name: 'Equity', sort_code: 300 },
  { id: 'revenue', name: 'Revenue', sort_code: 800 },
  { id: 'revaluation', name: 'Revaluation', sort_code: 990 },
  { id: 'expenses', name: 'Expenses', sort_code: 940 },
] as unknown as IGetAllFinancialEntitiesResult[];

const LEDGER = [
  record('2023-01-10', 'bank', 'equity', 10_000),
  record('2023-06-01', 'deposit', 'bank', 3000),
  // booked on the last day of the year, as year-end revaluations and accruals are
  record('2023-12-31', 'accrued-income', 'revenue', 1200),
  record('2023-12-31', 'deposit', 'revaluation', 150),
  record('2023-12-31', 'prepaid', 'expenses', 400),
  // 2024: the deposit, the prepaid expenses and equity have no movement at all
  record('2024-01-01', 'bank', 'accrued-income', 1200),
  record('2024-03-15', 'expenses', 'bank', 500),
  record('2024-12-31', 'accrued-income', 'revenue', 900),
];

function fakeInjector(ledger = LEDGER) {
  const getLedgerRecordsByDates = vi.fn(
    async ({ fromDate, toDate }: { fromDate: string; toDate: string }) =>
      ledger.filter(r => r.invoice_date >= fromDate && r.invoice_date <= toDate),
  );
  const getLedgerBalancesBeforeDate = vi.fn(async ({ beforeDate }: { beforeDate: string }) => {
    const sums = new Map<string, number>();
    const add = (entity: string | null, amount: number) => {
      if (entity) {
        sums.set(entity, (sums.get(entity) ?? 0) + amount);
      }
    };
    for (const r of ledger.filter(r => r.invoice_date < beforeDate)) {
      add(r.credit_entity1, Number(r.credit_local_amount1));
      add(r.debit_entity1, -Number(r.debit_local_amount1));
    }
    return Array.from(sums, ([entity_id, sum]) => ({ entity_id, sum: String(sum) }));
  });
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          ownerId: OWNER_ID,
          defaultLocalCurrency: 'ILS',
        }),
      },
    ],
    [LedgerProvider, { getLedgerRecordsByDates, getLedgerBalancesBeforeDate }],
    [FinancialEntitiesProvider, { getAllFinancialEntities: async () => FINANCIAL_ENTITIES }],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  return { injector, getLedgerRecordsByDates, getLedgerBalancesBeforeDate };
}

interface Card {
  entity: { id: string };
  openingBalance: { raw: number };
  closingBalance: { raw: number };
  totalCredit: { raw: number };
  totalDebit: { raw: number };
  records: { id: string; amount: { raw: number }; balance: number }[];
}

async function run(year: number, ledger?: typeof LEDGER) {
  const fake = fakeInjector(ledger);
  const result = await yearlyLedgerReport(
    {},
    { year },
    { injector: fake.injector } as unknown as GraphQLModules.Context,
    {} as never,
  );
  const cards = (result as unknown as { financialEntitiesInfo: Card[] }).financialEntitiesInfo;
  const byEntity = new Map(cards.map(card => [card.entity.id, card]));
  return { ...fake, cards, byEntity };
}

describe('yearlyLedgerReport', () => {
  it("asks for the owner's balances before 1 January and the records of the whole year", async () => {
    const { getLedgerRecordsByDates, getLedgerBalancesBeforeDate } = await run(2024);

    expect(getLedgerBalancesBeforeDate).toHaveBeenCalledWith({
      beforeDate: '2024-01-01',
      ownerId: OWNER_ID,
    });
    expect(getLedgerRecordsByDates).toHaveBeenCalledWith({
      fromDate: '2024-01-01',
      toDate: '2024-12-31',
      ownerId: OWNER_ID,
    });
  });

  it('counts the entries dated 31 December of the year before in the opening balance', async () => {
    const { byEntity } = await run(2024);

    expect(byEntity.get('accrued-income')?.openingBalance.raw).toBe(-1200);
    expect(byEntity.get('deposit')?.openingBalance.raw).toBe(-3150);
    expect(byEntity.get('prepaid')?.openingBalance.raw).toBe(-400);
    expect(byEntity.get('revenue')?.openingBalance.raw).toBe(1200);
  });

  it('gives an account with an opening balance and no movement in the year a card of its own', async () => {
    const { byEntity } = await run(2024);

    for (const [id, opening] of [
      ['deposit', -3150],
      ['prepaid', -400],
      ['equity', 10_000],
      ['revaluation', 150],
    ] as const) {
      const card = byEntity.get(id);
      expect(card, id).toBeDefined();
      expect(card?.records).toEqual([]);
      expect(card?.openingBalance.raw).toBe(opening);
      expect(card?.closingBalance.raw).toBe(opening);
      expect(card?.totalCredit.raw).toBe(0);
      expect(card?.totalDebit.raw).toBe(0);
    }
  });

  it('opens every account where it closed the year before, and the openings add up to zero', async () => {
    const previous = await run(2023);
    const current = await run(2024);

    const openings = current.cards.map(card => card.openingBalance.raw);
    expect(openings.reduce((sum, balance) => sum + balance, 0)).toBeCloseTo(0, 6);

    for (const card of previous.cards) {
      expect(current.byEntity.get(card.entity.id)?.openingBalance.raw, card.entity.id).toBeCloseTo(
        card.closingBalance.raw,
        6,
      );
    }
    // and no account opens 2024 with a balance that 2023 did not close with
    for (const card of current.cards) {
      expect(previous.byEntity.has(card.entity.id), card.entity.id).toBe(true);
    }
  });

  it('runs the balance from the opening through the movements of the year', async () => {
    const { byEntity } = await run(2024);
    const accruedIncome = byEntity.get('accrued-income');

    expect(accruedIncome?.records.map(r => [r.amount.raw, r.balance])).toEqual([
      [1200, 0],
      [-900, -900],
    ]);
    expect(accruedIncome?.closingBalance.raw).toBe(-900);
    expect(accruedIncome?.totalCredit.raw).toBe(1200);
    expect(accruedIncome?.totalDebit.raw).toBe(900);
  });

  it('leaves out an account whose opening is zero and that has no movement in the year', async () => {
    const ledger = [
      record('2023-02-01', 'bank', 'equity', 100),
      record('2023-03-01', 'equity', 'bank', 100),
      record('2024-02-01', 'expenses', 'revenue', 50),
    ];
    const { cards } = await run(2024, ledger);

    expect(cards.map(card => card.entity.id).sort()).toEqual(['expenses', 'revenue']);
  });

  it('leaves out an account with no movement whose opening is a remainder under one agora', async () => {
    const ledger = [
      record('2023-02-01', 'bank', 'equity', 100),
      record('2023-03-01', 'equity', 'bank', 99.992),
      record('2023-04-01', 'deposit', 'prepaid', 0.01),
      record('2024-02-01', 'expenses', 'revenue', 50),
    ];
    const { cards } = await run(2024, ledger);

    // equity and bank are 0.008 off zero: no cards. A whole agora is a balance: cards.
    expect(cards.map(card => card.entity.id).sort()).toEqual([
      'deposit',
      'expenses',
      'prepaid',
      'revenue',
    ]);
  });

  it('opens a card at the exact balance when the opening is a remainder under one agora', async () => {
    const ledger = [
      record('2023-02-01', 'bank', 'equity', 100),
      record('2023-03-01', 'equity', 'bank', 99.992),
      record('2024-02-01', 'bank', 'revenue', 50),
    ];
    const { byEntity } = await run(2024, ledger);
    const bank = byEntity.get('bank');

    expect(bank?.openingBalance.raw).toBeCloseTo(-0.008, 6);
    expect(bank?.closingBalance.raw).toBeCloseTo(-50.008, 6);
    expect(byEntity.has('equity')).toBe(false);
  });

  it('sorts the cards by sort code, then by name', async () => {
    const { cards } = await run(2024);

    expect(cards.map(card => card.entity.id)).toEqual([
      'bank',
      'accrued-income',
      'deposit',
      'prepaid',
      'equity',
      'revenue',
      'expenses',
      'revaluation',
    ]);
  });
});
