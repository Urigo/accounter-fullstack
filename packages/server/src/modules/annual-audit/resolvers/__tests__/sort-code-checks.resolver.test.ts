import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import {
  ClassificationTimeline,
  type EntityHistoryRow,
} from '../../../financial-entities/helpers/classification-history.helper.js';
import { ClassificationHistoryProvider } from '../../../financial-entities/providers/classification-history.provider.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import { SortCodesProvider } from '../../../sort-codes/providers/sort-codes.provider.js';
import { annualAuditResolvers } from '../annual-audit.resolver.js';

/**
 * Wiring of `annualAuditSortCodeChecks`: the year's ledger of the owner, and the IRS codes as the
 * 6111 report resolves them (sort code defaults, the dividend category fallback). Invented data.
 */

const { resolveReportOwnerMock } = vi.hoisted(() => ({
  resolveReportOwnerMock: vi.fn(async (_injector: unknown, ownerId: string, ..._rest: unknown[]) => ownerId),
}));

vi.mock('../../../auth/helpers/report-owner.helper.js', () => ({
  resolveReportOwner: resolveReportOwnerMock,
}));

const OWNER_ID = '00000000-0000-0000-0000-0000000000aa';
const DEFAULT_ADMIN_CONTEXT = {
  defaultTaxCategoryId: 'not-categorised',
  dividends: { dividendTaxCategoryId: 'dividends' },
};

function ledgerRecord(debit: string, credit: string, amount: number, invoiceDate = '2025-06-30') {
  return {
    charge_id: 'charge-1',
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

const entity = (id: string, name: string, sortCode: number | null, irsCode: number | null = null) => ({
  id,
  name,
  type: 'business',
  owner_id: OWNER_ID,
  sort_code: sortCode,
  irs_code: irsCode,
});

function run(adminContext: unknown = DEFAULT_ADMIN_CONTEXT, history: EntityHistoryRow[] = []) {
  const getLedgerRecordsByDates = vi.fn(async () => [
    ledgerRecord('supplier-default', OWNER_ID, 100),
    ledgerRecord('supplier-unmapped', OWNER_ID, 100),
    ledgerRecord('dividends', OWNER_ID, 100),
    ledgerRecord('not-categorised', OWNER_ID, 100),
    // an account opened in an earlier year, with no postings in this one
    ledgerRecord('loan', OWNER_ID, 300, '2023-03-01'),
  ]);
  const injector = {
    get: (token: unknown) => {
      switch (token) {
        case LedgerProvider:
          return { getLedgerRecordsByDates };
        case FinancialEntitiesProvider:
          return {
            getAllFinancialEntities: async () => [
              entity(OWNER_ID, 'Example Ltd', 100, 1010),
              entity('supplier-default', 'Supplier A', 200),
              entity('supplier-unmapped', 'Supplier B', 300),
              entity('dividends', 'Dividends', 300),
              entity('not-categorised', 'Not categorised', null),
              entity('loan', 'Example loan', 300),
            ],
          };
        case SortCodesProvider:
          return {
            getAllSortCodes: async () => [
              { owner_id: OWNER_ID, key: 200, name: 'With default', default_irs_code: 7110 },
              { owner_id: OWNER_ID, key: 300, name: 'Without default', default_irs_code: null },
            ],
          };
        case ClassificationHistoryProvider:
          return { getTimeline: async () => new ClassificationTimeline(history) };
        case AdminContextProvider:
          return {
            adminContextByOwnerIdLoader: {
              load: async () => adminContext,
            },
          };
        default:
          throw new Error(`Unexpected provider ${String(token)}`);
      }
    },
  } as unknown as Injector;
  const resolver = (annualAuditResolvers.Query as Record<string, Function>)
    .annualAuditSortCodeChecks;
  return {
    getLedgerRecordsByDates,
    result: resolver({}, { ownerId: OWNER_ID, year: 2025 }, { injector }, {}),
  };
}

describe('annualAuditSortCodeChecks', () => {
  it('reads the owner books up to the end of the year, as the 6111 report does', async () => {
    const { getLedgerRecordsByDates, result } = run();
    await result;
    expect(getLedgerRecordsByDates).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: OWNER_ID, toDate: '2025-12-31' }),
    );
  });

  it('resolves IRS codes as the 6111 report does and reports the default category apart', async () => {
    const checks = await run().result;
    expect(checks).toMatchObject({
      id: `${OWNER_ID}:2025`,
      status: 'PENDING',
      missingSortCode: [],
      // the sort code default maps supplier A, and the dividend category falls back to 9980
      // the loan has no posting in the year, but the report would leave its balance out
      missingIrsCode: [
        { id: 'loan', yearBalance: 0, closingBalance: 300, blocking: true },
        { id: 'supplier-unmapped', yearBalance: 100, closingBalance: 100, blocking: true },
      ],
      defaultTaxCategory: {
        id: `${OWNER_ID}:2025:not-categorised`,
        taxCategoryId: 'not-categorised',
        yearBalance: 100,
        blocking: true,
        charges: [
          {
            id: `${OWNER_ID}:2025:charge-1`,
            chargeId: 'charge-1',
            invoiceDate: '2025-06-30',
            yearBalance: 100,
          },
        ],
      },
    });
  });

  it('checks the owner the access check resolves, for owners and accountants only', async () => {
    // a business outside the caller's scope, or a role other than owner or accountant, is
    // refused by resolveReportOwner; whichever owner it resolves is the one whose books are read
    resolveReportOwnerMock.mockImplementationOnce(async () => 'resolved-owner');
    const { getLedgerRecordsByDates, result } = run();
    const checks = await result;
    expect(resolveReportOwnerMock).toHaveBeenCalledWith(expect.anything(), OWNER_ID, 'read', {
      allowedRoles: ['business_owner', 'accountant'],
      subject: 'annual audit',
    });
    expect(getLedgerRecordsByDates).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: 'resolved-owner' }),
    );
    expect(checks).toMatchObject({ id: 'resolved-owner:2025', ownerId: 'resolved-owner' });
  });

  it('fails when the access check refuses the caller', async () => {
    resolveReportOwnerMock.mockRejectedValueOnce(new Error('Not allowed'));
    await expect(run().result).rejects.toThrow();
  });

  it('reads the accounts as classified in the audited year', async () => {
    // supplier B had its own IRS code up to 2025, and the loan had no sort code then
    const checks = await run(DEFAULT_ADMIN_CONTEXT, [
      {
        financial_entity_id: 'supplier-unmapped',
        field: 'IRS_CODE',
        until_year: 2025,
        int_value: 1010,
        bool_value: null,
      },
      {
        financial_entity_id: 'loan',
        field: 'SORT_CODE',
        until_year: 2025,
        int_value: null,
        bool_value: null,
      },
    ]).result;
    expect(checks.missingIrsCode).toEqual([]);
    expect(checks.missingSortCode).toMatchObject([{ id: 'loan', sortCode: null, blocking: true }]);
  });

  it('without an admin context, has no default category check and no dividend fallback', async () => {
    const checks = await run(null).result;
    expect(checks.defaultTaxCategory).toBeNull();
    // the default category is then an ordinary account without a sort code
    expect(checks.missingSortCode).toMatchObject([{ id: 'not-categorised', blocking: true }]);
    expect(checks.missingIrsCode.map((entity: { id: string }) => entity.id)).toEqual([
      'dividends',
      'loan',
      'supplier-unmapped',
    ]);
  });

  it.each([1999, 2101, 2025.5])('refuses %s, a year form 6111 does not accept', async year => {
    const resolver = (annualAuditResolvers.Query as Record<string, Function>)
      .annualAuditSortCodeChecks;
    await expect(
      resolver({}, { ownerId: OWNER_ID, year }, { injector: {} as Injector }, {}),
    ).rejects.toThrow(/expected a tax year from 2000 to 2100/);
  });
});
