import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import type { RawBusinessTransactionsSum } from '../../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../../admin-context/providers/admin-context.provider.js';
import { FinancialEntitiesProvider } from '../../../../financial-entities/providers/financial-entities.provider.js';
import { businessTransactionsSumFromLedgerRecords } from '../../../../financial-entities/resolvers/business-transactions-sum-from-ledger-records.resolver.js';
import type { IGetAllFinancialEntitiesResult } from '../../../../financial-entities/types.js';
import { LedgerProvider } from '../../../../ledger/providers/ledger.provider.js';
import type { IGetLedgerRecordsByDatesResult } from '../../../../ledger/types.js';
import { yearlyLedgerReport } from '../yearly-ledger-report.resolver.js';
import { EMPTY_CLASSIFICATION_TIMELINE } from '../../../../financial-entities/helpers/classification-history.helper.js';
import { ClassificationHistoryProvider } from '../../../../financial-entities/providers/classification-history.provider.js';

/**
 * The yearly ledger report (כרטסת) with invented figures. The fake ledger provider answers as the
 * SQL does: records by invoice date within the range, both ends included, and balances from the
 * records dated strictly before the given date. That SQL is pinned against a real database in
 * `ledger-balances-before-date.integration.test.ts`.
 *
 * Profit and loss accounts (sort codes 800 to 999) open every year at zero, and their result from
 * the earlier years is `priorYearsResult`, as on the year-end trial balance. The last block runs
 * both reports over the same books and fails when they disagree.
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
    charge_id: `charge-${nextId}`,
    owner_id: OWNER_ID,
    currency: 'ILS',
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
    debit_foreign_amount1: null,
    debit_foreign_amount2: null,
    credit_foreign_amount1: null,
    credit_foreign_amount2: null,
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
  // not classified yet: no sort code
  { id: 'unclassified', name: 'Unclassified', sort_code: null },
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

function fakeInjector(ledger = LEDGER, retainedEarningsTaxCategoryId: string | null = null) {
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
    // no classification was ever changed from a tax year on
    [ClassificationHistoryProvider, { getTimeline: async () => EMPTY_CLASSIFICATION_TIMELINE }],
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          ownerId: OWNER_ID,
          defaultLocalCurrency: 'ILS',
          general: { taxCategories: { retainedEarningsTaxCategoryId } },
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

async function run(
  year: number,
  ledger?: typeof LEDGER,
  retainedEarningsTaxCategoryId: string | null = null,
) {
  const fake = fakeInjector(ledger, retainedEarningsTaxCategoryId);
  const result = await yearlyLedgerReport(
    {},
    { year },
    { injector: fake.injector } as unknown as GraphQLModules.Context,
    {} as never,
  );
  const report = result as unknown as {
    financialEntitiesInfo: Card[];
    priorYearsResult: { raw: number };
    retainedEarningsAccount: { id: string } | null;
  };
  const cards = report.financialEntitiesInfo;
  const byEntity = new Map(cards.map(card => [card.entity.id, card]));
  return {
    ...fake,
    cards,
    byEntity,
    priorYearsResult: report.priorYearsResult.raw,
    retainedEarningsAccount: report.retainedEarningsAccount,
  };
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
  });

  it('counts a profit and loss entry dated 31 December of the year before in the prior years result, not in the year', async () => {
    const { byEntity, priorYearsResult } = await run(2024);

    // revenue 1200, revaluation 150 and expenses 400, all booked on 2023-12-31
    expect(priorYearsResult).toBe(1750);
    expect(byEntity.get('revenue')?.openingBalance.raw).toBe(0);
    expect(byEntity.get('revenue')?.records.map(r => r.amount.raw)).toEqual([900]);
  });

  it('opens a profit and loss account with activity in earlier years at zero', async () => {
    const { byEntity } = await run(2024);

    const revenue = byEntity.get('revenue');
    expect(revenue?.openingBalance.raw).toBe(0);
    expect(revenue?.closingBalance.raw).toBe(900);

    const expenses = byEntity.get('expenses');
    expect(expenses?.openingBalance.raw).toBe(0);
    expect(expenses?.records.map(r => [r.amount.raw, r.balance])).toEqual([[-500, -500]]);
    expect(expenses?.closingBalance.raw).toBe(-500);
  });

  it('gives a profit and loss account with no movement in the year no card', async () => {
    const { byEntity } = await run(2024);

    // 150 in 2023, nothing in 2024: it opens at zero and has nothing to show
    expect(byEntity.has('revaluation')).toBe(false);
  });

  it('reports the sum of the earlier profit and loss balances as the prior years result', async () => {
    const first = await run(2023);
    const second = await run(2024);
    const third = await run(2025);

    const profitLoss = new Set(['revenue', 'revaluation', 'expenses']);
    const yearResult = (cards: Card[]) =>
      cards
        .filter(card => profitLoss.has(card.entity.id))
        .reduce((sum, card) => sum + card.closingBalance.raw, 0);

    expect(second.priorYearsResult).toBeCloseTo(yearResult(first.cards), 6);
    // 2024: revenue 900, expenses -500
    expect(third.priorYearsResult).toBeCloseTo(1750 + 400, 6);
    expect(third.priorYearsResult).toBeCloseTo(
      second.priorYearsResult + yearResult(second.cards),
      6,
    );
  });

  it('opens the first year of the books at zero everywhere, with no prior years result', async () => {
    const { cards, priorYearsResult, byEntity } = await run(2023);

    expect(priorYearsResult).toBe(0);
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) {
      expect(card.openingBalance.raw, card.entity.id).toBe(0);
    }
    expect(byEntity.get('revenue')?.closingBalance.raw).toBe(1200);
    expect(byEntity.get('bank')?.closingBalance.raw).toBe(-7000);
  });

  it('carries an account with no sort code forward as a balance-sheet account', async () => {
    const ledger = [
      record('2023-05-01', 'unclassified', 'bank', 70),
      record('2023-06-01', 'expenses', 'bank', 30),
      record('2024-02-01', 'bank', 'revenue', 50),
    ];
    const { byEntity, cards, priorYearsResult } = await run(2024, ledger);

    expect(byEntity.get('unclassified')?.openingBalance.raw).toBe(-70);
    expect(byEntity.get('unclassified')?.closingBalance.raw).toBe(-70);
    expect(priorYearsResult).toBe(-30);
    const openings = cards.reduce((sum, card) => sum + card.openingBalance.raw, 0);
    expect(openings + priorYearsResult).toBeCloseTo(0, 6);
  });

  it('gives an account with an opening balance and no movement in the year a card of its own', async () => {
    const { byEntity } = await run(2024);

    for (const [id, opening] of [
      ['deposit', -3150],
      ['prepaid', -400],
      ['equity', 10_000],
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

  it('opens every balance-sheet account where it closed the year before, and the openings with the prior years result add up to zero', async () => {
    for (const year of [2024, 2025]) {
      const previous = await run(year - 1);
      const current = await run(year);

      const openings = current.cards.reduce((sum, card) => sum + card.openingBalance.raw, 0);
      expect(openings + current.priorYearsResult, String(year)).toBeCloseTo(0, 6);
      // the openings alone do not: the profit and loss accounts were closed into the prior years
      expect(openings, String(year)).toBeCloseTo(-current.priorYearsResult, 6);

      const sortCodes = new Map(FINANCIAL_ENTITIES.map(e => [e.id, e.sort_code]));
      const isProfitLoss = (id: string) => (sortCodes.get(id) ?? 0) >= 800;

      for (const card of previous.cards) {
        const id = card.entity.id;
        if (isProfitLoss(id)) {
          expect(current.byEntity.get(id)?.openingBalance.raw ?? 0, id).toBe(0);
        } else {
          expect(current.byEntity.get(id)?.openingBalance.raw, id).toBeCloseTo(
            card.closingBalance.raw,
            6,
          );
        }
      }
      // and no account opens the year with a balance that the year before did not close with
      for (const card of current.cards) {
        if (card.openingBalance.raw !== 0) {
          expect(previous.byEntity.has(card.entity.id), card.entity.id).toBe(true);
        }
      }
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
    ]);
  });
});

/**
 * The yearly ledger takes its balances before the year from a SQL aggregate, the trial balance
 * sums the earlier records itself. Both close the profit and loss accounts with
 * `closeProfitLossBalances`; this runs the two resolvers over the same books and fails when an
 * opening or a closing balance differs.
 */
describe('yearlyLedgerReport with a retained earnings account', () => {
  it("opens the account's card with the prior years' result on top of its own balance", async () => {
    const without = await run(2024);
    const withAccount = await run(2024, undefined, 'equity');

    expect(without.retainedEarningsAccount).toBeNull();
    expect(withAccount.retainedEarningsAccount?.id).toBe('equity');
    expect(withAccount.priorYearsResult).toBe(without.priorYearsResult);

    const before = without.byEntity.get('equity')!;
    const after = withAccount.byEntity.get('equity')!;
    expect(before.openingBalance.raw).toBe(10_000);
    expect(after.openingBalance.raw).toBe(10_000 + without.priorYearsResult);
    expect(after.closingBalance.raw).toBe(before.closingBalance.raw + without.priorYearsResult);
  });

  it('changes no other card, and the openings of the cards alone add up to zero', async () => {
    const without = await run(2024);
    const withAccount = await run(2024, undefined, 'equity');

    expect(withAccount.cards.map(card => card.entity.id)).toEqual(
      without.cards.map(card => card.entity.id),
    );
    for (const card of without.cards.filter(card => card.entity.id !== 'equity')) {
      const other = withAccount.byEntity.get(card.entity.id)!;
      expect(other.openingBalance.raw).toBe(card.openingBalance.raw);
      expect(other.closingBalance.raw).toBe(card.closingBalance.raw);
    }

    const sum = (cards: Card[]) => cards.reduce((total, c) => total + c.openingBalance.raw, 0);
    expect(sum(without.cards) + without.priorYearsResult).toBeCloseTo(0);
    expect(sum(withAccount.cards)).toBeCloseTo(0);
  });

  it('gives the account a card even when it has no balance or movement of its own', async () => {
    const ledger = LEDGER.filter(r => r.credit_entity1 !== 'equity');
    const { byEntity, priorYearsResult } = await run(2024, ledger, 'equity');

    expect(byEntity.get('equity')?.openingBalance.raw).toBe(priorYearsResult);
    expect(byEntity.get('equity')?.records).toEqual([]);
  });

  it('treats an account with a profit and loss sort code as not set', async () => {
    const { retainedEarningsAccount, byEntity } = await run(2024, undefined, 'revenue');

    expect(retainedEarningsAccount).toBeNull();
    expect(byEntity.get('revenue')?.openingBalance.raw).toBe(0);
  });
});

describe('yearlyLedgerReport and the year-end trial balance', () => {
  // More shapes than LEDGER: an unclassified account, a remainder under one agora, three years.
  const BOOKS = [
    ...LEDGER,
    record('2023-07-01', 'unclassified', 'bank', 70),
    record('2023-08-01', 'expenses', 'bank', 33.337),
    record('2024-08-01', 'bank', 'expenses', 33.33),
    record('2025-02-01', 'bank', 'revenue', 250),
    record('2025-12-31', 'expenses', 'prepaid', 400),
  ];

  async function trialBalance(year: number) {
    const providers = new Map<unknown, unknown>([
      // no classification was ever changed from a tax year on
      [ClassificationHistoryProvider, { getTimeline: async () => EMPTY_CLASSIFICATION_TIMELINE }],
      [
        AdminContextProvider,
        {
          getVerifiedAdminContext: async () => ({
            ownerId: OWNER_ID,
            defaultLocalCurrency: 'ILS',
            general: { taxCategories: { retainedEarningsTaxCategoryId: null } },
          }),
        },
      ],
      [
        LedgerProvider,
        {
          getLedgerRecordsByEntities: async ({
            fromDate,
            toDate,
          }: {
            fromDate?: string | null;
            toDate?: string | null;
          }) =>
            BOOKS.filter(
              r =>
                (!fromDate || r.invoice_date >= fromDate) && (!toDate || r.invoice_date <= toDate),
            ),
        },
      ],
      [
        FinancialEntitiesProvider,
        {
          getAllFinancialEntities: async () => FINANCIAL_ENTITIES,
          getFinancialEntityByIdLoader: {
            loadMany: async (ids: string[]) =>
              ids.map(id => FINANCIAL_ENTITIES.find(entity => entity.id === id)),
          },
        },
      ],
    ]);
    const result = await businessTransactionsSumFromLedgerRecords!(
      {},
      {
        filters: {
          ownerIds: [OWNER_ID],
          fromDate: `${year}-01-01`,
          toDate: `${year}-12-31`,
          includeOpeningBalances: true,
        },
      } as never,
      { injector: { get: (token: unknown) => providers.get(token) } } as never,
      {} as never,
    );
    if (!('businessTransactionsSum' in result)) {
      throw new Error('expected a successful trial balance');
    }
    const accounts = new Map(
      (result.businessTransactionsSum as RawBusinessTransactionsSum[]).map(sum => [
        sum.businessId,
        {
          opening: sum.openingBalance ?? 0,
          closing: (sum.openingBalance ?? 0) + sum.ILS.total,
        },
      ]),
    );
    return { accounts, priorYearsResult: (result.priorYearsResult as { raw: number }).raw };
  }

  it.each([2023, 2024, 2025])(
    'agree on every opening and closing balance for %i',
    async year => {
      const ledger = await run(year, BOOKS);
      const trial = await trialBalance(year);

      expect(ledger.priorYearsResult).toBeCloseTo(trial.priorYearsResult, 6);

      // An account missing from one report has nothing to show there: it opens and closes at
      // zero, or (yearly ledger only) at a remainder under one agora with no movement.
      const ids = new Set([...ledger.byEntity.keys(), ...trial.accounts.keys()]);
      expect(ids.size).toBeGreaterThan(5);
      for (const id of ids) {
        const card = ledger.byEntity.get(id);
        const account = trial.accounts.get(id);
        const precision = card && account ? 6 : 1;
        expect(card?.openingBalance.raw ?? 0, `${id} opening`).toBeCloseTo(
          account?.opening ?? 0,
          precision,
        );
        expect(card?.closingBalance.raw ?? 0, `${id} closing`).toBeCloseTo(
          account?.closing ?? 0,
          precision,
        );
      }
    },
  );

  it('both open a profit and loss account at zero and carry an unclassified one forward', async () => {
    const ledger = await run(2025, BOOKS);
    const trial = await trialBalance(2025);

    expect(ledger.byEntity.get('revenue')?.openingBalance.raw).toBe(0);
    expect(trial.accounts.get('revenue')?.opening).toBe(0);
    expect(ledger.byEntity.get('unclassified')?.openingBalance.raw).toBe(-70);
    expect(trial.accounts.get('unclassified')?.opening).toBe(-70);
  });
});
