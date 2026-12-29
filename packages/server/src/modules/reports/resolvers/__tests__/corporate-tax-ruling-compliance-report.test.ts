import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import { corporateTaxRulingComplianceReport } from '../reports/corporate-tax-ruling-compliance-report.js';
import { EMPTY_CLASSIFICATION_TIMELINE } from '../../../financial-entities/helpers/classification-history.helper.js';
import { ClassificationHistoryProvider } from '../../../financial-entities/providers/classification-history.provider.js';

/**
 * Characterisation of the compliance report's R&D classification by sort code (invented data):
 * 920, 922 to 925 are development (local or foreign by the admin context's tax categories), 921 is
 * business trips, 930 and 931 are R&D salaries, everything else is not R&D. Written before the
 * classification moved to `rnd-classification.helper.ts`, and kept to show the report did not change.
 */

const LOCAL = 'tc-local';
const FOREIGN = 'tc-foreign';
const entity = (id: string, sort_code: number | null) => ({ id, sort_code });

const entities = [
  entity(LOCAL, 920),
  entity(FOREIGN, 922),
  entity('trips', 921),
  entity('sub', 924),
  entity('salary', 930),
  entity('salary-2', 931),
  entity('tools', 925),
  entity('revenue', 810),
  entity('other-8xx', 820),
  entity('office', 940),
  entity('supplier', 600),
  entity('no-code', null),
];

function record(overrides: Record<string, unknown>) {
  return {
    charge_id: 'charge',
    invoice_date: '2024-05-01',
    credit_entity1: null,
    credit_entity2: null,
    credit_local_amount1: null,
    credit_local_amount2: null,
    debit_entity1: null,
    debit_entity2: null,
    debit_local_amount1: null,
    debit_local_amount2: null,
    ...overrides,
  };
}

const records = [
  // revenue 10,000 (credit side)
  record({ charge_id: 'c1', credit_entity1: 'revenue', credit_local_amount1: '10000', debit_entity1: 'supplier', debit_local_amount1: '10000' }),
  // an 8xx sort code that is not on the P&L Revenue line (800, 810): not income
  record({ charge_id: 'c13', credit_entity1: 'other-8xx', credit_local_amount1: '4000', debit_entity1: 'supplier', debit_local_amount1: '4000' }),
  // local development 1,000
  record({ charge_id: 'c2', debit_entity1: LOCAL, debit_local_amount1: '1000', credit_entity1: 'supplier', credit_local_amount1: '1000' }),
  // foreign development 300
  record({ charge_id: 'c3', debit_entity1: FOREIGN, debit_local_amount1: '300', credit_entity1: 'supplier', credit_local_amount1: '300' }),
  // subcontractors 200, tools 50 (development, neither the local nor the foreign category)
  record({ charge_id: 'c4', debit_entity1: 'sub', debit_local_amount1: '200', credit_entity1: 'supplier', credit_local_amount1: '200' }),
  record({ charge_id: 'c5', debit_entity1: 'tools', debit_local_amount1: '50', credit_entity1: 'supplier', credit_local_amount1: '50' }),
  // trips 120
  record({ charge_id: 'c6', debit_entity1: 'trips', debit_local_amount1: '120', credit_entity1: 'supplier', credit_local_amount1: '120' }),
  // salaries 400 + 100
  record({ charge_id: 'c7', debit_entity1: 'salary', debit_local_amount1: '400', credit_entity1: 'supplier', credit_local_amount1: '400' }),
  record({ charge_id: 'c8', debit_entity1: 'salary-2', debit_local_amount1: '100', credit_entity1: 'supplier', credit_local_amount1: '100' }),
  // not R&D
  record({ charge_id: 'c9', debit_entity1: 'office', debit_local_amount1: '777', credit_entity1: 'supplier', credit_local_amount1: '777' }),
  record({ charge_id: 'c10', debit_entity1: 'no-code', debit_local_amount1: '5', credit_entity1: 'supplier', credit_local_amount1: '5' }),
  // a refund of local development: credit side of an R&D category lowers the expense
  record({ charge_id: 'c11', credit_entity1: LOCAL, credit_local_amount1: '100', debit_entity1: 'supplier', debit_local_amount1: '100' }),
  // another year: not in the requested years
  record({ charge_id: 'c12', invoice_date: '2023-05-01', debit_entity1: LOCAL, debit_local_amount1: '9999', credit_entity1: 'supplier', credit_local_amount1: '9999' }),
];

function injector(): Injector {
  const providers = new Map<unknown, unknown>([
    // no classification was ever changed from a tax year on
    [ClassificationHistoryProvider, { getTimeline: async () => EMPTY_CLASSIFICATION_TIMELINE }],
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          defaultLocalCurrency: 'ILS',
          general: {
            taxCategories: {
              developmentForeignTaxCategoryId: FOREIGN,
              developmentLocalTaxCategoryId: LOCAL,
            },
          },
        }),
      },
    ],
    [LedgerProvider, { getLedgerRecordsByDates: async () => records }],
    [FinancialEntitiesProvider, { getAllFinancialEntities: async () => entities }],
  ]);
  return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
}

const run = (years: number[]) =>
  (corporateTaxRulingComplianceReport as unknown as (
    parent: unknown,
    args: { years: number[] },
    context: { injector: Injector },
  ) => Promise<Record<string, any>[]>)(null, { years }, { injector: injector() });

describe('corporateTaxRulingComplianceReport', () => {
  it('gives each rule an id of its own in every year, as its result differs between them', async () => {
    const reports = await run([2023, 2024]);
    const ids = reports.flatMap(report => [
      report.rndRelativeToIncome.id,
      report.localDevelopmentRelativeToRnd.id,
      report.foreignDevelopmentRelativeToRnd.id,
    ]);
    expect(new Set(ids).size).toBe(6);
  });

  it('classifies the R&D sort codes as before', async () => {
    const reports = await run([2024]);

    expect(reports).toHaveLength(1);
    const [report] = reports;
    expect(report.year).toBe(2024);
    // 1,000 - 100 local, 300 foreign, 200 + 50 other development, 120 trips, 500 salaries
    expect(report.localDevelopmentExpenses.raw).toBe(900);
    expect(report.foreignDevelopmentExpenses.raw).toBe(300);
    expect(report.businessTripRndExpenses.raw).toBe(120);
    expect(report.researchAndDevelopmentExpenses.raw).toBe(900 + 300 + 200 + 50 + 120 + 500);
    expect(report.totalIncome.raw).toBe(10000);
    expect([...report.chargeIds].toSorted()).toEqual(
      ['c1', 'c10', 'c11', 'c13', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9'].toSorted(),
    );
  });
});
