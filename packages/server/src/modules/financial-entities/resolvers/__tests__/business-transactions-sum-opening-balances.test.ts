import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { RawBusinessTransactionsSum } from '../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import type { IGetLedgerRecordsByChargesIdsResult } from '../../../ledger/types.js';
import { FinancialEntitiesProvider } from '../../providers/financial-entities.provider.js';
import { businessTransactionsSumFromLedgerRecords } from '../business-transactions-sum-from-ledger-records.resolver.js';

/*
 * The year-end trial balance: with includeOpeningBalances and fromDate, every account gets an
 * opening balance from the records before fromDate. Balance-sheet accounts carry it forward; profit
 * and loss accounts (sort codes 800-999) open at zero and their earlier result is priorYearsResult.
 */

const SORT_CODES: Record<string, number> = {
  bank: 100,
  customer: 110,
  revenue: 800,
  expense: 940,
};

let recordCount = 0;
function record(
  chargeId: string,
  date: string,
  credit: string,
  debit: string,
  amount: number,
): IGetLedgerRecordsByChargesIdsResult {
  recordCount += 1;
  return {
    id: `record-${recordCount}`,
    charge_id: chargeId,
    owner_id: 'owner',
    credit_entity1: credit,
    credit_entity2: null,
    credit_local_amount1: String(amount),
    credit_local_amount2: null,
    credit_foreign_amount1: null,
    credit_foreign_amount2: null,
    debit_entity1: debit,
    debit_entity2: null,
    debit_local_amount1: String(amount),
    debit_local_amount2: null,
    debit_foreign_amount1: null,
    debit_foreign_amount2: null,
    currency: 'ILS',
    invoice_date: date,
    value_date: date,
    description: null,
    reference1: null,
  } as unknown as IGetLedgerRecordsByChargesIdsResult;
}

const RECORDS: IGetLedgerRecordsByChargesIdsResult[] = [
  // 2024
  record('c1', '2024-03-01', 'revenue', 'customer', 1000),
  record('c2', '2024-04-01', 'customer', 'bank', 600),
  record('c3', '2024-05-01', 'bank', 'expense', 200),
  // 2025
  record('c4', '2025-02-01', 'revenue', 'bank', 500),
  record('c5', '2025-06-01', 'bank', 'expense', 100),
  // 2026, after the period
  record('c6', '2026-01-10', 'revenue', 'bank', 999),
];

function makeContext() {
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      { getVerifiedAdminContext: async () => ({ defaultLocalCurrency: Currency.Ils }) },
    ],
    [
      ChargesProvider,
      {
        getChargesByFilters: async ({
          fromAnyDate,
          toAnyDate,
        }: {
          fromAnyDate?: string | null;
          toAnyDate?: string | null;
        }) => {
          const ids = new Set(
            RECORDS.filter(
              r =>
                (!fromAnyDate || r.invoice_date >= fromAnyDate) &&
                (!toAnyDate || r.invoice_date <= toAnyDate),
            ).map(r => r.charge_id),
          );
          return [...ids].map(id => ({ id }));
        },
      },
    ],
    [
      LedgerProvider,
      {
        getLedgerRecordsByChargesIdLoader: {
          load: async (chargeId: string) => RECORDS.filter(r => r.charge_id === chargeId),
        },
      },
    ],
    [
      FinancialEntitiesProvider,
      {
        getFinancialEntityByIdLoader: {
          loadMany: async (ids: string[]) =>
            ids.map(id => ({ id, sort_code: SORT_CODES[id] ?? null, type: 'tax_category' })),
        },
        getAllFinancialEntities: async () => [],
      },
    ],
  ]);
  return { injector: { get: (token: unknown) => providers.get(token) } } as never;
}

async function run(filters: Record<string, unknown>) {
  const result = await businessTransactionsSumFromLedgerRecords!(
    {},
    { filters },
    makeContext(),
    {} as never,
  );
  if (!('businessTransactionsSum' in result)) {
    throw new Error('expected a successful result');
  }
  const byId = Object.fromEntries(
    (result.businessTransactionsSum as RawBusinessTransactionsSum[]).map(sum => [
      sum.businessId,
      sum,
    ]),
  );
  return { byId, priorYearsResult: result.priorYearsResult };
}

const closing = (sum: RawBusinessTransactionsSum) => (sum.openingBalance ?? 0) + sum.ILS.total;

describe('businessTransactionsSumFromLedgerRecords with opening balances', () => {
  const YEAR = { fromDate: '2025-01-01', toDate: '2025-12-31' };

  it('leaves opening balances out unless asked', async () => {
    const { byId, priorYearsResult } = await run(YEAR);
    expect(byId.bank.openingBalance).toBeUndefined();
    expect(byId.customer).toBeUndefined();
    expect(priorYearsResult).toBeNull();
  });

  it('closes balance-sheet accounts at their balance from inception', async () => {
    const { byId } = await run({ ...YEAR, includeOpeningBalances: true });
    const { byId: inception } = await run({ toDate: YEAR.toDate });

    for (const id of ['bank', 'customer']) {
      expect(closing(byId[id])).toBeCloseTo(inception[id].ILS.total);
    }
    expect(byId.bank.openingBalance).toBe(-400);
    // no movement in 2025, still on the trial balance
    expect(byId.customer.openingBalance).toBe(-400);
    expect(byId.customer.ILS.debit).toBe(0);
  });

  it('shows only the year on profit and loss accounts, and the rest as prior years', async () => {
    const { byId, priorYearsResult } = await run({ ...YEAR, includeOpeningBalances: true });
    expect(byId.revenue.openingBalance).toBe(0);
    expect(closing(byId.revenue)).toBe(500);
    expect(byId.expense.openingBalance).toBe(0);
    expect(closing(byId.expense)).toBe(-100);
    expect(priorYearsResult?.raw).toBe(800);
  });

  it('balances: closing balances and the prior-years line sum to zero', async () => {
    const { byId, priorYearsResult } = await run({ ...YEAR, includeOpeningBalances: true });
    const total = Object.values(byId).reduce((sum, account) => sum + closing(account), 0);
    expect(total + (priorYearsResult?.raw ?? 0)).toBeCloseTo(0);
  });
});
