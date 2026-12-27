import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { RawBusinessTransactionsSum } from '../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { AdminBusinessesProvider } from '../../../financial-entities/providers/admin-businesses.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import { businessTransactionsSumFromLedgerRecords } from '../../../financial-entities/resolvers/business-transactions-sum-from-ledger-records.resolver.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import type { IGetLedgerRecordsByChargesIdsResult } from '../../../ledger/types.js';
import { SortCodesProvider } from '../../../sort-codes/providers/sort-codes.provider.js';
import { accountsForUniformFormat, toDebitPositiveBalance } from '../uniform-format.helper.js';

/*
 * The uniform format writes an account's opening balance (B110 field 1414, and 1422 for the foreign
 * currency) with a debit balance positive and a credit balance negative. The ledger sums the helper
 * reads are credit minus debit, so it has to turn them round.
 */

const SORT_CODES: Record<string, number> = {
  bank: 100,
  loan: 300,
  settled: 200,
  foreignSupplier: 210,
};

let recordCount = 0;
function record(
  date: string,
  credit: string,
  debit: string,
  amount: number,
  foreign?: { currency: string; amount: number },
): IGetLedgerRecordsByChargesIdsResult {
  recordCount += 1;
  return {
    id: `record-${recordCount}`,
    charge_id: `charge-${recordCount}`,
    owner_id: 'owner',
    credit_entity1: credit,
    credit_entity2: null,
    credit_local_amount1: String(amount),
    credit_local_amount2: null,
    credit_foreign_amount1: foreign ? String(foreign.amount) : null,
    credit_foreign_amount2: null,
    debit_entity1: debit,
    debit_entity2: null,
    debit_local_amount1: String(amount),
    debit_local_amount2: null,
    debit_foreign_amount1: foreign ? String(foreign.amount) : null,
    debit_foreign_amount2: null,
    currency: foreign?.currency ?? 'ILS',
    invoice_date: date,
    value_date: date,
    description: null,
    reference1: null,
  } as unknown as IGetLedgerRecordsByChargesIdsResult;
}

const RECORDS: IGetLedgerRecordsByChargesIdsResult[] = [
  // before the period
  record('2024-02-01', 'loan', 'bank', 400),
  record('2024-03-01', 'settled', 'bank', 100),
  record('2024-04-01', 'bank', 'settled', 100),
  record('2024-05-01', 'foreignSupplier', 'bank', 370, { currency: 'USD', amount: 100 }),
  // the period
  record('2025-02-01', 'bank', 'loan', 150),
  record('2025-06-01', 'settled', 'bank', 70),
  // after the period
  record('2026-01-10', 'loan', 'bank', 999),
];

function makeContext() {
  const entities = Object.entries(SORT_CODES).map(([id, sort_code]) => ({
    id,
    name: `Account ${id}`,
    sort_code,
    type: 'tax_category',
  }));
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          ownerId: 'owner',
          defaultLocalCurrency: Currency.Ils,
        }),
      },
    ],
    [
      LedgerProvider,
      {
        // the records in the date range, as the SQL query filters them by invoice date
        getLedgerRecordsByEntities: async ({
          fromDate,
          toDate,
        }: {
          fromDate?: string | null;
          toDate?: string | null;
        }) =>
          RECORDS.filter(
            r => (!fromDate || r.invoice_date >= fromDate) && (!toDate || r.invoice_date <= toDate),
          ),
      },
    ],
    [
      FinancialEntitiesProvider,
      {
        getAllFinancialEntities: async () => entities,
        getFinancialEntityByIdLoader: {
          loadMany: async (ids: string[]) => ids.map(id => entities.find(e => e.id === id)),
        },
      },
    ],
    [
      AdminBusinessesProvider,
      {
        getAdminBusinessByIdLoader: {
          load: async (id: string) => ({ id, name: 'Example Ltd', vat_number: '123456789' }),
        },
      },
    ],
    [
      SortCodesProvider,
      {
        getSortCodesByOwnerIdLoader: {
          load: async () =>
            Object.values(SORT_CODES).map(key => ({ key, name: `Sort code ${key}` })),
        },
      },
    ],
    [BusinessesProvider, { getBusinessByIdLoader: { loadMany: async () => [] } }],
  ]);
  return { injector: { get: (token: unknown) => providers.get(token) } } as never;
}

const PERIOD = { fromDate: '2025-01-01', toDate: '2025-12-31' } as const;

async function accountsById() {
  const accounts = await accountsForUniformFormat(
    makeContext(),
    {} as never,
    PERIOD.fromDate,
    PERIOD.toDate,
  );
  return Object.fromEntries(accounts.map(account => [account.id, account]));
}

/** Every account's balance at the end of the period, debit positive, summed from the first record */
async function closingBalancesFromInception(): Promise<Record<string, number>> {
  const result = await businessTransactionsSumFromLedgerRecords!(
    {},
    { filters: { ownerIds: ['owner'], toDate: PERIOD.toDate } },
    makeContext(),
    {} as never,
  );
  if (!('businessTransactionsSum' in result)) {
    throw new Error('expected a successful result');
  }
  return Object.fromEntries(
    (result.businessTransactionsSum as RawBusinessTransactionsSum[]).map(sum => [
      sum.businessId,
      sum.ILS.debit - sum.ILS.credit,
    ]),
  );
}

describe('toDebitPositiveBalance', () => {
  it('turns credit minus debit into debit minus credit', () => {
    expect(toDebitPositiveBalance(-400)).toBe(400);
    expect(toDebitPositiveBalance(400)).toBe(-400);
  });

  it('keeps zero a plain zero', () => {
    expect(Object.is(toDebitPositiveBalance(0), 0)).toBe(true);
    expect(Object.is(toDebitPositiveBalance(-0), 0)).toBe(true);
  });
});

describe('accountsForUniformFormat opening balances', () => {
  it('opens an account with a debit balance at a positive amount', async () => {
    const { bank } = await accountsById();
    expect(bank.accountOpeningBalance).toBe(770);
  });

  it('opens an account with a credit balance at a negative amount', async () => {
    const { loan, foreignSupplier } = await accountsById();
    expect(loan.accountOpeningBalance).toBe(-400);
    expect(foreignSupplier.accountOpeningBalance).toBe(-370);
  });

  it('opens an account with no balance before the period at zero', async () => {
    const { settled } = await accountsById();
    expect(Object.is(settled.accountOpeningBalance, 0)).toBe(true);
  });

  it('gives the foreign currency opening balance the same sign as the local one', async () => {
    const { bank, foreignSupplier, loan } = await accountsById();
    expect(bank.openingBalanceForeignCurrency).toBe(100);
    expect(bank.foreignCurrencyCode).toBe('USD');
    expect(foreignSupplier.openingBalanceForeignCurrency).toBe(-100);
    expect(foreignSupplier.foreignCurrencyCode).toBe('USD');
    expect(loan.openingBalanceForeignCurrency).toBeUndefined();
  });

  it('leaves the totals of the period as positive sums of each side', async () => {
    const { bank, loan, settled } = await accountsById();
    expect([bank.totalDebits, bank.totalCredits]).toEqual([70, 150]);
    expect([loan.totalDebits, loan.totalCredits]).toEqual([150, undefined]);
    expect([settled.totalDebits, settled.totalCredits]).toEqual([undefined, 70]);
  });

  it('adds up: opening balance plus debits minus credits is the closing balance', async () => {
    const accounts = await accountsById();
    const closing = await closingBalancesFromInception();

    expect(Object.keys(accounts).sort()).toEqual(['bank', 'foreignSupplier', 'loan', 'settled']);
    for (const account of Object.values(accounts)) {
      expect(
        account.accountOpeningBalance + (account.totalDebits ?? 0) - (account.totalCredits ?? 0),
      ).toBeCloseTo(closing[account.id]);
    }
    expect(closing).toMatchObject({ bank: 690, loan: -250, settled: -70, foreignSupplier: -370 });
  });
});
