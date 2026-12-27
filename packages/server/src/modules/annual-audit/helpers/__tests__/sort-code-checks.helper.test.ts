import { describe, expect, it } from 'vitest';
import { netAmountsByFinancialEntity } from '../../../reports/helpers/shaam6111-computation.helper.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import {
  buildSortCodeChecks as buildChecks,
  type SortCodeAccount,
  type SortCodeLedgerRecord,
} from '../sort-code-checks.helper.js';

const OWNER = 'owner';
const DEFAULT_CATEGORY = 'default-category';
/** A 6111 profit and loss line */
const LEAF_CODE = 1010;
/** A 6111 summary line, always computed from its lines: the report cannot place a balance on it */
const SUMMARY_CODE = 1000;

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
  invoiceDate: TimelessDateString = '2025-06-30',
): SortCodeLedgerRecord {
  return {
    charge_id: chargeId,
    invoice_date: invoiceDate,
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
}: Omit<Parameters<typeof buildChecks>[0], 'yearLedgerRecords' | 'cumulativeNetByEntity'> & {
  ledgerRecords: SortCodeLedgerRecord[];
  earlierRecords?: SortCodeLedgerRecord[];
}) {
  return buildChecks({
    ...rest,
    yearLedgerRecords: ledgerRecords,
    cumulativeNetByEntity: netAmountsByFinancialEntity([...earlierRecords, ...ledgerRecords]),
  });
}

/** Every account has a 6111 line here unless a test says otherwise */
const ALL_MAPPED = new Map(ACCOUNTS.map(account => [account.id, LEAF_CODE]));
/** Only the owner and supplier B are placed */
const SOME_MAPPED = new Map([
  [OWNER, LEAF_CODE],
  ['supplier-b', LEAF_CODE],
]);

describe('buildSortCodeChecks', () => {
  describe('missing sort codes', () => {
    it('lists the accounts without a sort code, by name, with their balances, and blocks', () => {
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

    it('lists an account missing from the entity list by its id, as a business without a sort code', () => {
      const checks = buildSortCodeChecks({
        ledgerRecords: [record('unknown-entity', OWNER, 100)],
        accountsById: ACCOUNTS_BY_ID,
        irsCodeByEntity: ALL_MAPPED,
      });
      expect(checks.missingSortCode).toMatchObject([
        { id: 'unknown-entity', name: 'unknown-entity', kind: 'BUSINESS', blocking: true },
      ]);
    });
  });

  describe('accounts form 6111 cannot place', () => {
    it('blocks on a missing IRS code with a balance, and warns when it closes at zero', () => {
      const checks = buildSortCodeChecks({
        ledgerRecords: [
          record('supplier-b', OWNER, 100),
          record('supplier-c', OWNER, 100),
          record(OWNER, 'supplier-c', 99.8),
        ],
        accountsById: ACCOUNTS_BY_ID,
        irsCodeByEntity: new Map([[OWNER, LEAF_CODE]]),
      });
      expect(checks.missingIrsCode).toMatchObject([
        {
          id: 'supplier-b',
          sortCode: 300,
          irsCode: null,
          irsCodeProblem: 'NO_IRS_CODE',
          yearBalance: 100,
          blocking: true,
        },
        { id: 'supplier-c', sortCode: 300, irsCodeProblem: 'NO_IRS_CODE', blocking: false },
      ]);
      expect(checks.missingIrsCode[1].yearBalance).toBeCloseTo(0.2);
      expect(checks.status).toBe('PENDING');

      const zeroBalanceOnly = buildSortCodeChecks({
        ledgerRecords: [record('supplier-c', OWNER, 100), record(OWNER, 'supplier-c', 100)],
        accountsById: ACCOUNTS_BY_ID,
        irsCodeByEntity: new Map([[OWNER, LEAF_CODE]]),
      });
      expect(zeroBalanceOnly.missingIrsCode).toMatchObject([{ id: 'supplier-c', blocking: false }]);
      expect(zeroBalanceOnly.status).toBe('COMPLETED');
    });

    it('treats an IRS code that is not a 6111 line like a missing one', () => {
      const checks = buildSortCodeChecks({
        ledgerRecords: [record('supplier-b', OWNER, 100)],
        accountsById: ACCOUNTS_BY_ID,
        irsCodeByEntity: new Map([
          [OWNER, LEAF_CODE],
          ['supplier-b', SUMMARY_CODE],
        ]),
      });
      expect(checks.missingIrsCode).toMatchObject([
        {
          id: 'supplier-b',
          irsCode: SUMMARY_CODE,
          irsCodeProblem: 'NOT_A_REPORT_LINE',
          blocking: true,
        },
      ]);
      expect(checks.status).toBe('PENDING');
    });

    it('blocks on a balance-sheet account with an opening balance, no postings in the year and no IRS code', () => {
      const checks = buildSortCodeChecks({
        // a deposit made before the year and still open, and a mapped supplier in the year
        earlierRecords: [record('supplier-c', OWNER, 5000, 'charge-0', '2024-03-01')],
        ledgerRecords: [record('supplier-b', OWNER, 100)],
        accountsById: ACCOUNTS_BY_ID,
        irsCodeByEntity: SOME_MAPPED,
      });
      expect(checks.missingIrsCode).toEqual([
        {
          id: 'supplier-c',
          name: 'Supplier C',
          kind: 'BUSINESS',
          sortCode: 300,
          irsCode: null,
          irsCodeProblem: 'NO_IRS_CODE',
          yearBalance: 0,
          closingBalance: 5000,
          blocking: true,
        },
      ]);
      expect(checks.status).toBe('PENDING');
    });

    it('blocks on a year balance even when the year nets an opening balance to zero', () => {
      // the year's profit and loss misses the 100 the account moved in the year
      const checks = buildSortCodeChecks({
        earlierRecords: [record('supplier-c', OWNER, 100, 'charge-0', '2024-03-01')],
        ledgerRecords: [record(OWNER, 'supplier-c', 100)],
        accountsById: ACCOUNTS_BY_ID,
        irsCodeByEntity: new Map([[OWNER, LEAF_CODE]]),
      });
      expect(checks.missingIrsCode).toMatchObject([
        { id: 'supplier-c', yearBalance: -100, closingBalance: 0, blocking: true },
      ]);
      expect(checks.status).toBe('PENDING');
    });

    it('rounds as the report does, on its credit − debit net', () => {
      // a debit of exactly half a shekel nets to -0.5, which the report rounds to zero
      const halfDebit = buildSortCodeChecks({
        ledgerRecords: [record('supplier-c', OWNER, 0.5)],
        accountsById: ACCOUNTS_BY_ID,
        irsCodeByEntity: new Map([[OWNER, LEAF_CODE]]),
      });
      expect(halfDebit.missingIrsCode).toMatchObject([{ id: 'supplier-c', blocking: false }]);
      // a credit of half a shekel nets to +0.5, which the report rounds to one shekel
      const halfCredit = buildSortCodeChecks({
        ledgerRecords: [record(OWNER, 'supplier-c', 0.5)],
        accountsById: ACCOUNTS_BY_ID,
        irsCodeByEntity: new Map([[OWNER, LEAF_CODE]]),
      });
      expect(halfCredit.missingIrsCode).toMatchObject([{ id: 'supplier-c', blocking: true }]);
    });
  });

  describe('the default tax category', () => {
    it('is reported on its own, never as missing a code, with its charges by date', () => {
      const checks = buildSortCodeChecks({
        ledgerRecords: [
          record(DEFAULT_CATEGORY, OWNER, 100, 'charge-b', '2025-05-01'),
          record(DEFAULT_CATEGORY, OWNER, 50, 'charge-a', '2025-08-01'),
          record(OWNER, DEFAULT_CATEGORY, 20, 'charge-b', '2025-02-01'),
          record('supplier-b', OWNER, 10, 'charge-c'),
        ],
        accountsById: ACCOUNTS_BY_ID,
        // the default category has neither a sort code default nor an IRS code of its own here
        irsCodeByEntity: SOME_MAPPED,
        defaultTaxCategoryId: DEFAULT_CATEGORY,
      });
      expect(checks.missingSortCode).toEqual([]);
      expect(checks.missingIrsCode).toEqual([]);
      expect(checks.defaultTaxCategory).toEqual({
        taxCategoryId: DEFAULT_CATEGORY,
        name: 'Not categorised',
        ledgerRecordCount: 3,
        charges: [
          { chargeId: 'charge-b', invoiceDate: '2025-02-01', yearBalance: 80 },
          { chargeId: 'charge-a', invoiceDate: '2025-08-01', yearBalance: 50 },
        ],
        yearBalance: 130,
        closingBalance: 130,
        blocking: true,
      });
      expect(checks.status).toBe('PENDING');
    });

    it('only warns when its postings net to zero', () => {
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

    it('blocks on an open balance carried into the year', () => {
      const checks = buildSortCodeChecks({
        earlierRecords: [record(DEFAULT_CATEGORY, OWNER, 70, 'charge-0', '2024-03-01')],
        ledgerRecords: [record('supplier-b', OWNER, 100)],
        accountsById: ACCOUNTS_BY_ID,
        irsCodeByEntity: ALL_MAPPED,
        defaultTaxCategoryId: DEFAULT_CATEGORY,
      });
      expect(checks.defaultTaxCategory).toMatchObject({
        ledgerRecordCount: 0,
        charges: [],
        yearBalance: 0,
        closingBalance: 70,
        blocking: true,
      });
      expect(checks.status).toBe('PENDING');
    });
  });

  it('is completed with nothing to report when every account is placed', () => {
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
