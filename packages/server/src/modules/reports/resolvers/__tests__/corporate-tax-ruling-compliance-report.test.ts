import type { Injector } from 'graphql-modules';
import { describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { DeelContractsProvider } from '../../../deel/providers/deel-contracts.provider.js';
import { DocumentsProvider } from '../../../documents/providers/documents.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { FinancialEntitiesProvider } from '../../../financial-entities/providers/financial-entities.provider.js';
import { LedgerProvider } from '../../../ledger/providers/ledger.provider.js';
import { TaxIncentivesProvider } from '../../../tax-incentives/providers/tax-incentives.provider.js';
import { TaxRulingConditionsProvider } from '../../../tax-incentives/providers/tax-ruling-conditions.provider.js';
import { corporateTaxRulingComplianceReport } from '../reports/corporate-tax-ruling-compliance-report.js';

/**
 * Characterisation of the compliance report's R&D classification by sort code (invented data):
 * 920, 922 to 925 are development (local or foreign by the admin context's tax categories), 921 is
 * business trips, 930 and 931 are R&D salaries, everything else is not R&D. Written before the
 * classification moved to `rnd-classification.helper.ts`, and kept to show the report did not change.
 */

// the main business of a charge, for an accrual line (see `loadRndLines`)
const chargeMainBusiness = vi.hoisted(() => new Map<string, string>());
vi.mock('../../../charges/helpers/common.helper.js', () => ({
  getChargeBusinesses: async (chargeId: string) => ({
    mainBusinessId: chargeMainBusiness.get(chargeId) ?? null,
  }),
}));
// the payment platform of the tenant (its Deel integration), an invented business
const PLATFORM = 'platform';
vi.mock('../../../deel/helpers/deel.helper.js', () => ({
  getDeelBusinessId: async () => 'platform',
  isDeelDocument: (document: { creditor_id: string | null }, platformId: string) =>
    document.creditor_id === platformId,
}));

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

interface Setup {
  regimes?: { id: string; from_year: number; to_year: number | null }[];
  conditions?: Record<string, unknown>[];
  businesses?: Record<string, { name: string; country: string; city: string | null }>;
  overrides?: Map<string, Record<string, unknown>>;
  /** Documents by charge, for a charge paid through the platform */
  documents?: Record<string, Record<string, unknown>[]>;
  /** The worker linked to each platform document */
  workers?: Record<string, string>;
}

const loader = <T>(value: T) => ({ load: async () => value });

function injector(setup: Setup = {}, ledger: Record<string, unknown>[] = records): Injector {
  const businesses = setup.businesses ?? {};
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          ownerId: 'owner',
          defaultLocalCurrency: 'ILS',
          crossYear: {
            expensesToPayTaxCategoryId: 'expenses-to-pay',
            expensesInAdvanceTaxCategoryId: 'expenses-in-advance',
            incomeToCollectTaxCategoryId: 'income-to-collect',
            incomeInAdvanceTaxCategoryId: 'income-in-advance',
          },
          general: {
            taxCategories: {
              developmentForeignTaxCategoryId: FOREIGN,
              developmentLocalTaxCategoryId: LOCAL,
            },
          },
        }),
      },
    ],
    [LedgerProvider, { getLedgerRecordsByDates: async () => ledger }],
    [FinancialEntitiesProvider, { getAllFinancialEntities: async () => entities }],
    [
      TaxIncentivesProvider,
      {
        getRegimesByOwnerIdLoader: loader(
          (setup.regimes ?? []).map(regime => ({
            owner_id: 'owner',
            regime: 'PREFERRED_TECHNOLOGY_ENTERPRISE',
            is_industrial: false,
            development_area: null,
            area_a_share: null,
            election_year: null,
            form_908_filed_on: null,
            notice_date: null,
            tax_ruling_reference: null,
            approval_status: null,
            approval_authority: null,
            approval_date: null,
            ...regime,
          })),
        ),
      },
    ],
    [
      TaxRulingConditionsProvider,
      {
        getConditionsByOwnerIdLoader: loader(setup.conditions ?? []),
        getDevelopmentAreasByOwnerIdLoader: loader(setup.overrides ?? new Map()),
      },
    ],
    [
      DocumentsProvider,
      {
        getDocumentsByChargeIdLoader: {
          load: async (chargeId: string) => setup.documents?.[chargeId] ?? [],
        },
      },
    ],
    [
      DeelContractsProvider,
      {
        getEmployeeIdByDocumentIdLoader: {
          load: async (documentId: string) => setup.workers?.[documentId] ?? null,
        },
        isFeeDocumentLoader: { load: async () => false },
      },
    ],
    [
      BusinessesProvider,
      {
        getBusinessByIdLoader: {
          loadMany: async (ids: string[]) =>
            ids.map(id => (businesses[id] ? { id, ...businesses[id] } : undefined)),
        },
      },
    ],
  ]);
  return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
}

const runReport = (years: number[], inj: Injector) =>
  (
    corporateTaxRulingComplianceReport as unknown as (
      parent: unknown,
      args: { years: number[] },
      context: { injector: Injector },
    ) => Promise<Record<string, any>[]>
  )(null, { years }, { injector: inj });

describe('corporateTaxRulingComplianceReport', () => {
  it('classifies the R&D sort codes as before', async () => {
    const reports = await runReport([2024], injector());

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
      ['c1', 'c10', 'c11', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9'].toSorted(),
    );
  });
});

/**
 * Conditions from the regime setup and the development area of subcontractors (invented data). In
 * 2025: income 100,000; R&D 10,000, of which local development 2,200 paid to three subcontractors:
 * Supplier A in an area A locality (1,000), Supplier B in a locality outside area A (800) and
 * Supplier C with no city (400); the rest is R&D salaries (7,800).
 */
describe('corporateTaxRulingComplianceReport conditions', () => {
  const conditionEntities = [
    'biz-a',
    'biz-b',
    'biz-c',
    'biz-d',
    'worker-e',
    PLATFORM,
    'expenses-to-pay',
  ].map(id =>
    entity(id, null),
  );
  entities.push(...conditionEntities);

  const ledger2025 = [
    record({ charge_id: 'i1', invoice_date: '2025-03-01', credit_entity1: 'revenue', credit_local_amount1: '100000', debit_entity1: 'supplier', debit_local_amount1: '100000' }),
    record({ charge_id: 'l1', invoice_date: '2025-03-01', debit_entity1: LOCAL, debit_local_amount1: '1000', credit_entity1: 'biz-a', credit_local_amount1: '1000' }),
    record({ charge_id: 'l2', invoice_date: '2025-03-01', debit_entity1: LOCAL, debit_local_amount1: '800', credit_entity1: 'biz-b', credit_local_amount1: '800' }),
    record({ charge_id: 'l3', invoice_date: '2025-03-01', debit_entity1: LOCAL, debit_local_amount1: '400', credit_entity1: 'biz-c', credit_local_amount1: '400' }),
    record({ charge_id: 's1', invoice_date: '2025-03-01', debit_entity1: 'salary', debit_local_amount1: '7800', credit_entity1: 'supplier', credit_local_amount1: '7800' }),
  ];
  const businesses = {
    // Be'er Sheva and Tel Aviv are public locality names of the official lists
    'biz-a': { name: 'Supplier A', country: 'ISR', city: 'באר שבע' },
    'biz-b': { name: 'Supplier B', country: 'ISR', city: 'Tel Aviv' },
    'biz-c': { name: 'Supplier C', country: 'ISR', city: null },
    'biz-d': { name: 'Supplier D Inc', country: 'USA', city: 'Example City' },
    'worker-e': { name: 'Worker E', country: 'ISR', city: 'Tel Aviv' },
    [PLATFORM]: { name: 'Example Payroll Platform Inc', country: 'USA', city: 'Example City' },
  };
  const regime = { id: 'regime-1', from_year: 2024, to_year: null };
  const condition = (overrides: Record<string, unknown>) => ({
    id: 'condition-local',
    owner_id: 'owner',
    regime_id: 'regime-1',
    kind: 'LOCAL_SUBCONTRACTING_SHARE_OF_RND',
    direction: 'UNDER',
    threshold_percent: '15.0000',
    from_year: null,
    to_year: null,
    exclude_area_a: true,
    ...overrides,
  });

  const localCheck = (report: Record<string, any>) =>
    report.conditions.find(
      (entry: { kind: string }) => entry.kind === 'LOCAL_SUBCONTRACTING_SHARE_OF_RND',
    );

  it('checks against the threshold of the regime setup instead of the default 10%', async () => {
    const [report] = await runReport(
      [2025],
      injector({ regimes: [regime], conditions: [condition({})], businesses }, ledger2025),
    );
    expect(report.usesDefaultConditions).toBe(false);
    expect(report.conditions).toHaveLength(1);
    const check = localCheck(report);
    expect(check.thresholdPercent).toBe(15);
    // 1,200 of 10,000 = 12%: under 15%, though not under the default 10%
    expect(check.ratio.value).toBeCloseTo(0.12);
    expect(check.isCompliant).toBe(true);
    expect(report.localDevelopmentRelativeToRnd.isCompliant).toBe(true);
    expect(report.localDevelopmentRelativeToRnd.rule).toContain('15%');
    // the report's own local development figure is still the whole category
    expect(report.localDevelopmentExpenses.raw).toBe(2200);
  });

  it('leaves a development area A subcontractor out of the local base', async () => {
    const [report] = await runReport(
      [2025],
      injector({ regimes: [regime], conditions: [condition({})], businesses }, ledger2025),
    );
    const check = localCheck(report);
    expect(check.numerator.raw).toBe(1200);
    expect(check.excludedAreaAAmount.raw).toBe(1000);
    const supplierA = check.base.find((line: { counterpartyId: string }) => line.counterpartyId === 'biz-a');
    expect(supplierA).toMatchObject({ developmentArea: 'AREA_A', developmentAreaSource: 'CITY', inBase: false });
    const supplierB = check.base.find((line: { counterpartyId: string }) => line.counterpartyId === 'biz-b');
    expect(supplierB).toMatchObject({ developmentArea: 'OUTSIDE_AREA_A', inBase: true });
  });

  it('counts the whole category when the condition does not exclude area A', async () => {
    const [report] = await runReport(
      [2025],
      injector(
        { regimes: [regime], conditions: [condition({ exclude_area_a: false })], businesses },
        ledger2025,
      ),
    );
    const check = localCheck(report);
    expect(check.numerator.raw).toBe(2200);
    expect(check.isCompliant).toBe(false);
  });

  it('flags a subcontractor with no city and counts it in the base', async () => {
    const [report] = await runReport(
      [2025],
      injector({ regimes: [regime], conditions: [condition({})], businesses }, ledger2025),
    );
    const check = localCheck(report);
    expect(check.unknownAreaCount).toBe(1);
    const supplierC = check.base.find((line: { counterpartyId: string }) => line.counterpartyId === 'biz-c');
    expect(supplierC).toMatchObject({ developmentArea: 'UNKNOWN', inBase: true });
    expect(supplierC.developmentAreaNote).toMatch(/No city/);
  });

  it('lets a development area set on the business override its city', async () => {
    const overrides = new Map([
      ['biz-b', { business_id: 'biz-b', development_area: 'AREA_A', note: 'Located in an area A industrial zone' }],
    ]);
    const [report] = await runReport(
      [2025],
      injector({ regimes: [regime], conditions: [condition({})], businesses, overrides }, ledger2025),
    );
    const check = localCheck(report);
    expect(check.numerator.raw).toBe(400);
    const supplierB = check.base.find((line: { counterpartyId: string }) => line.counterpartyId === 'biz-b');
    expect(supplierB).toMatchObject({ developmentArea: 'AREA_A', developmentAreaSource: 'OVERRIDE', inBase: false });
  });

  it('falls back to the default conditions in a year the setup does not cover', async () => {
    const reports = await runReport(
      [2025, 2026],
      injector(
        { regimes: [regime], conditions: [condition({ from_year: 2026 })], businesses },
        ledger2025,
      ),
    );
    const [report2025, report2026] = reports;
    expect(report2025.usesDefaultConditions).toBe(true);
    expect(report2025.conditions.map((entry: { kind: string; thresholdPercent: number }) => [entry.kind, entry.thresholdPercent])).toEqual([
      ['RND_SHARE_OF_INCOME', 7],
      ['LOCAL_SUBCONTRACTING_SHARE_OF_RND', 10],
      ['FOREIGN_SUBCONTRACTING_SHARE_OF_RND', 10],
    ]);
    expect(report2025.conditions.every((entry: { rule: string }) => entry.rule.endsWith('(default)'))).toBe(true);
    // 12% is not under the default 10%
    expect(localCheck(report2025).isCompliant).toBe(false);
    // R&D 10,000 of income 100,000 = 10%, at least 7%
    expect(report2025.rndRelativeToIncome.isCompliant).toBe(true);
    expect(report2026.usesDefaultConditions).toBe(false);
    // no figures in 2026: the ratio is undefined, not a pass
    expect(localCheck(report2026).ratio).toBeNull();
    expect(localCheck(report2026).isCompliant).toBeNull();
  });

  it('shows the amount still unknown and the list the areas come from', async () => {
    const [report] = await runReport(
      [2025],
      injector({ regimes: [regime], conditions: [condition({})], businesses }, ledger2025),
    );
    const check = localCheck(report);
    expect(check.unknownAreaAmount.raw).toBe(400);
    expect(report.developmentAreaList).toMatch(/^2024-2027: /);
    const [report2023] = await runReport(
      [2023],
      injector({ regimes: [regime], conditions: [], businesses }, []),
    );
    expect(report2023.developmentAreaList).toBeNull();
  });

  it('records who set an area and when', async () => {
    const setAt = new Date('2025-06-01T00:00:00Z');
    const overrides = new Map([
      [
        'biz-c',
        {
          business_id: 'biz-c',
          development_area: 'OTHER',
          note: 'Invoice address',
          set_by_email: 'reviewer@example.com',
          set_by_user_id: null,
          set_at: setAt,
        },
      ],
    ]);
    const [report] = await runReport(
      [2025],
      injector({ regimes: [regime], conditions: [condition({})], businesses, overrides }, ledger2025),
    );
    const supplierC = localCheck(report).base.find(
      (line: { counterpartyId: string }) => line.counterpartyId === 'biz-c',
    );
    expect(supplierC).toMatchObject({
      developmentArea: 'OUTSIDE_AREA_A',
      developmentAreaSource: 'OVERRIDE',
      developmentAreaNote: 'Invoice address',
      developmentAreaSetBy: 'reviewer@example.com',
      developmentAreaSetAt: setAt,
    });
  });

  describe('a year-end accrual on the local development category', () => {
    // 500 accrued against "expenses to pay", from invoice INV-1 of its charge
    const accrual = record({
      charge_id: 'accrual-1',
      invoice_date: '2025-12-31',
      reference1: 'INV-1',
      debit_entity1: LOCAL,
      debit_local_amount1: '500',
      credit_entity1: 'expenses-to-pay',
      credit_local_amount1: '500',
    });
    const platformInvoice = {
      id: 'doc-1',
      creditor_id: PLATFORM,
      debtor_id: 'owner',
      type: 'INVOICE',
      serial_number: 'INV-1',
      total_amount: 500,
    };
    const run = (setup: Partial<Setup>) =>
      runReport(
        [2025],
        injector(
          { regimes: [regime], conditions: [condition({})], businesses, ...setup },
          [...ledger2025, accrual],
        ),
      ).then(([report]) => report);
    const lineOf = (check: { base: { counterpartyId: string }[] }, id: string) =>
      check.base.find(entry => entry.counterpartyId === id) as Record<string, unknown> | undefined;

    it('paid through a payment platform, is attributed to the worker of its document', async () => {
      chargeMainBusiness.set('accrual-1', PLATFORM);
      const report = await run({
        documents: { 'accrual-1': [platformInvoice] },
        workers: { 'doc-1': 'worker-e' },
      });
      const check = localCheck(report);
      expect(lineOf(check, 'worker-e')).toMatchObject({
        counterpartyName: 'Worker E',
        developmentArea: 'OUTSIDE_AREA_A',
        misclassification: null,
        inBase: true,
      });
      expect(lineOf(check, PLATFORM)).toBeUndefined();
      expect(lineOf(check, 'expenses-to-pay')).toBeUndefined();
      expect(check.misclassifiedCount).toBe(0);
      // a result, not an undecided check: 1,700 of 10,500 (16.19%) is not under 15%
      expect(check.ratio.formatted).toBe('16.19%');
      expect(check.isCompliant).toBe(false);
    });

    it('with no worker linked, stays on the platform as UNKNOWN, not as a foreign supplier', async () => {
      chargeMainBusiness.set('accrual-1', PLATFORM);
      const report = await run({ documents: { 'accrual-1': [platformInvoice] } });
      const check = localCheck(report);
      const line = lineOf(check, PLATFORM);
      expect(line).toMatchObject({ developmentArea: 'UNKNOWN', misclassification: null, inBase: true });
      expect(line?.developmentAreaNote).toMatch(/payment platform: link the worker/);
      expect(check.misclassifiedCount).toBe(0);
      expect(check.unknownAreaAmount.raw).toBe(400 + 500);
    });

    it('from a supplier abroad (no platform), is flagged as booked to the wrong category', async () => {
      chargeMainBusiness.set('accrual-1', 'biz-d');
      const report = await run({});
      const check = localCheck(report);
      expect(lineOf(check, 'biz-d')).toMatchObject({
        counterpartyName: 'Supplier D Inc',
        developmentArea: 'ABROAD',
        misclassification: 'MOVE_TO_FOREIGN',
        inBase: true,
      });
      expect(check.misclassifiedCount).toBe(1);
      expect(check.misclassifiedAmount.raw).toBe(500);
      // no result while a line is on the wrong category
      expect(check.isCompliant).toBeNull();
      expect(check.undecidedReason).toMatch(/foreign development category/);
      expect(report.localDevelopmentRelativeToRnd.isCompliant).toBe(false);
    });
  });

  it('flags an Israeli counterparty on the foreign development category', async () => {
    const foreignLine = record({
      charge_id: 'f1',
      invoice_date: '2025-03-01',
      debit_entity1: FOREIGN,
      debit_local_amount1: '300',
      credit_entity1: 'biz-b',
      credit_local_amount1: '300',
    });
    const [report] = await runReport(
      [2025],
      injector(
        {
          regimes: [regime],
          conditions: [condition({ kind: 'FOREIGN_SUBCONTRACTING_SHARE_OF_RND', id: 'c-foreign' })],
          businesses,
        },
        [...ledger2025, foreignLine],
      ),
    );
    const [check] = report.conditions;
    expect(check.base[0]).toMatchObject({ counterpartyId: 'biz-b', misclassification: 'MOVE_TO_LOCAL' });
    expect(check.isCompliant).toBeNull();
  });
});
