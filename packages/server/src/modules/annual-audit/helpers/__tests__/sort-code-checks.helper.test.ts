import { describe, expect, it } from 'vitest';
import { netAmountsByFinancialEntity } from '../../../reports/helpers/shaam6111-computation.helper.js';
import {
  buildSortCodeChecks as buildChecks,
  type SortCodeAccount,
  type SortCodeLedgerRecord,
} from '../sort-code-checks.helper.js';

const OWNER = 'owner';
const DEFAULT_CATEGORY = 'default-category';

const ACCOUNTS: SortCodeAccount[] = [
  { id: OWNER, name: 'Example Ltd', type: 'business', sort_code: 100 },
  { id: 'supplier-a', name: 'Supplier A', type: 'business', sort_code: null },
  { id: 'supplier-b', name: 'Supplier B', type: 'business', sort_code: 300 },
  { id: 'supplier-c', name: 'Supplier C', type: 'business', sort_code: 300 },
  { id: 'expenses', name: 'Example expenses', type: 'tax_category', sort_code: null },
  { id: DEFAULT_CATEGORY, name: 'Not categorised', type: 'tax_category', sort_code: 500 },
];
const ACCOUNTS_BY_ID = new Map(ACCOUNTS.map(account => [account.id, account]));

/** One ledger record moving `amount` from `credit` to `debit` */
function record(
  debit: string,
  credit: string,
  amount: number,
  chargeId = 'charge-1',
): SortCodeLedgerRecord {
  return {
    charge_id: chargeId,
    debit_entity1: debit,
    debit_local_amount1: String(amount),
    credit_entity1: credit,
    credit_local_amount1: String(amount),
    debit_entity2: null,
    debit_local_amount2: null,
    credit_entity2: null,
    credit_local_amount2: null,
  };
}

/**
 * The check over the year's records, with `earlierRecords` from before the year: the closing
 * balance nets both, as the 6111 report does
 */
function buildSortCodeChecks({
  ledgerRecords,
  earlierRecords = [],
  ...rest
}: Omit<
  Parameters<typeof buildChecks>[0],
  'yearLedgerRecords' | 'cumulativeNetByEntity'
> & { ledgerRecords: SortCodeLedgerRecord[]; earlierRecords?: SortCodeLedgerRecord[] }) {
  return buildChecks({
    ...rest,
    yearLedgerRecords: ledgerRecords,
    cumulativeNetByEntity: netAmountsByFinancialEntity([...earlierRecords, ...ledgerRecords]),
  });
}

/** Every account of the owner has an IRS code here unless a test says otherwise */
const ALL_MAPPED = new Map(ACCOUNTS.map(account => [account.id, 1000]));

describe('buildSortCodeChecks', () => {
  it('lists the accounts without a sort code, by name, with their year balance, and blocks', () => {
    const checks = buildSortCodeChecks({
      ledgerRecords: [record('supplier-a', OWNER, 100), record('expenses', 'supplier-a', 40)],
      accountsById: ACCOUNTS_BY_ID,
      irsCodeByEntity: ALL_MAPPED,
    });
    expect(checks.missingSortCode).toEqual([
      {
        id: 'expenses',
        name: 'Example expenses',
        kind: 'TAX_CATEGORY',
        sortCode: null,
        yearBalance: 40,
        closingBalance: 40,
        blocking: true,
      },
      {
        id: 'supplier-a',
        name: 'Supplier A',
        kind: 'BUSINESS',
        sortCode: null,
        yearBalance: 60,
        closingBalance: 60,
        blocking: true,
      },
    ]);
    expect(checks.status).toBe('PENDING');
  });

  it('blocks on a missing sort code even when the year balance is zero', () => {
    const checks = buildSortCodeChecks({
      ledgerRecords: [record('supplier-a', OWNER, 100), record(OWNER, 'supplier-a', 100)],
      accountsById: ACCOUNTS_BY_ID,
      irsCodeByEntity: ALL_MAPPED,
    });
    expect(checks.missingSortCode).toMatchObject([{ id: 'supplier-a', yearBalance: 0 }]);
    expect(checks.status).toBe('PENDING');
  });

  it('blocks on a missing IRS code only when the year balance reaches the report', () => {
    const irsCodes = new Map([[OWNER, 1000]]);
    const checks = buildSortCodeChecks({
      ledgerRecords: [
        record('supplier-b', OWNER, 100),
        record('supplier-c', OWNER, 100),
        record(OWNER, 'supplier-c', 99.8),
      ],
      accountsById: ACCOUNTS_BY_ID,
      irsCodeByEntity: irsCodes,
    });
    expect(checks.missingIrsCode).toMatchObject([
      { id: 'supplier-b', sortCode: 300, yearBalance: 100, blocking: true },
      { id: 'supplier-c', sortCode: 300, blocking: false },
    ]);
    expect(checks.missingIrsCode[1].yearBalance).toBeCloseTo(0.2);
    expect(checks.status).toBe('PENDING');

    const zeroBalanceOnly = buildSortCodeChecks({
      ledgerRecords: [record('supplier-c', OWNER, 100), record(OWNER, 'supplier-c', 100)],
      accountsById: ACCOUNTS_BY_ID,
      irsCodeByEntity: irsCodes,
    });
    expect(zeroBalanceOnly.missingIrsCode).toMatchObject([{ id: 'supplier-c', blocking: false }]);
    expect(zeroBalanceOnly.status).toBe('COMPLETED');
  });

  it('reports the default tax category on its own, never as missing a code', () => {
    const checks = buildSortCodeChecks({
      ledgerRecords: [
        record(DEFAULT_CATEGORY, OWNER, 100, 'charge-1'),
        record(DEFAULT_CATEGORY, OWNER, 50, 'charge-2'),
        record(OWNER, DEFAULT_CATEGORY, 20, 'charge-1'),
        record('supplier-b', OWNER, 10, 'charge-3'),
      ],
      accountsById: ACCOUNTS_BY_ID,
      // the default category has neither a sort code default nor an IRS code of its own here
      irsCodeByEntity: new Map([
        [OWNER, 1000],
        ['supplier-b', 1000],
      ]),
      defaultTaxCategoryId: DEFAULT_CATEGORY,
    });
    expect(checks.missingSortCode).toEqual([]);
    expect(checks.missingIrsCode).toEqual([]);
    expect(checks.defaultTaxCategory).toEqual({
      taxCategoryId: DEFAULT_CATEGORY,
      name: 'Not categorised',
      ledgerRecordCount: 3,
      chargeIds: ['charge-1', 'charge-2'],
      yearBalance: 130,
      closingBalance: 130,
      blocking: true,
    });
    expect(checks.status).toBe('PENDING');
  });

  it('only warns about the default tax category when its postings net to zero', () => {
    const checks = buildSortCodeChecks({
      ledgerRecords: [
        record(DEFAULT_CATEGORY, OWNER, 100, 'charge-1'),
        record(OWNER, DEFAULT_CATEGORY, 100, 'charge-2'),
      ],
      accountsById: ACCOUNTS_BY_ID,
      irsCodeByEntity: ALL_MAPPED,
      defaultTaxCategoryId: DEFAULT_CATEGORY,
    });
    expect(checks.defaultTaxCategory).toMatchObject({
      ledgerRecordCount: 2,
      yearBalance: 0,
      blocking: false,
    });
    expect(checks.status).toBe('COMPLETED');
  });

  it('blocks on a balance-sheet account with an opening balance, no postings in the year and no IRS code', () => {
    const checks = buildSortCodeChecks({
      // a deposit made before the year and still open, and a mapped supplier in the year
      earlierRecords: [record('supplier-c', OWNER, 5000, 'charge-0')],
      ledgerRecords: [record('supplier-b', OWNER, 100)],
      accountsById: ACCOUNTS_BY_ID,
      irsCodeByEntity: new Map([
        [OWNER, 1000],
        ['supplier-b', 1000],
      ]),
    });
    expect(checks.missingIrsCode).toEqual([
      {
        id: 'supplier-c',
        name: 'Supplier C',
        kind: 'BUSINESS',
        sortCode: 300,
        yearBalance: 0,
        closingBalance: 5000,
        blocking: true,
      },
    ]);
    expect(checks.status).toBe('PENDING');
  });

  it('goes by the closing balance: a year that nets an opening balance to zero does not block', () => {
    const checks = buildSortCodeChecks({
      earlierRecords: [record('supplier-c', OWNER, 100, 'charge-0')],
      ledgerRecords: [record(OWNER, 'supplier-c', 100)],
      accountsById: ACCOUNTS_BY_ID,
      irsCodeByEntity: new Map([[OWNER, 1000]]),
    });
    expect(checks.missingIrsCode).toMatchObject([
      { id: 'supplier-c', yearBalance: -100, closingBalance: 0, blocking: false },
    ]);
    expect(checks.status).toBe('COMPLETED');
  });

  it('blocks on an open balance carried in the default tax category', () => {
    const checks = buildSortCodeChecks({
      earlierRecords: [record(DEFAULT_CATEGORY, OWNER, 70, 'charge-0')],
      ledgerRecords: [record('supplier-b', OWNER, 100)],
      accountsById: ACCOUNTS_BY_ID,
      irsCodeByEntity: ALL_MAPPED,
      defaultTaxCategoryId: DEFAULT_CATEGORY,
    });
    expect(checks.defaultTaxCategory).toMatchObject({
      ledgerRecordCount: 0,
      yearBalance: 0,
      closingBalance: 70,
      blocking: true,
    });
    expect(checks.status).toBe('PENDING');
  });

  it('is completed with nothing to report when every account is mapped', () => {
    expect(
      buildSortCodeChecks({
        ledgerRecords: [record('supplier-b', OWNER, 100)],
        accountsById: ACCOUNTS_BY_ID,
        irsCodeByEntity: ALL_MAPPED,
        defaultTaxCategoryId: DEFAULT_CATEGORY,
      }),
    ).toEqual({
      status: 'COMPLETED',
      missingSortCode: [],
      missingIrsCode: [],
      defaultTaxCategory: null,
    });
  });
});
