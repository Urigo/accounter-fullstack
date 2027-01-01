import { describe, expect, it, vi } from 'vitest';
import type { Injector } from 'graphql-modules';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { AdminBusinessesProvider } from '../../../financial-entities/providers/admin-businesses.provider.js';
import { BusinessesProvider } from '../../../financial-entities/providers/businesses.provider.js';
import { ClientsProvider } from '../../../financial-entities/providers/clients.provider.js';
import { Report1214ProfileProvider } from '../../../report-1214/providers/report-1214-profile.provider.js';
import { Shaam6111SettingsProvider } from '../../providers/shaam6111-settings.provider.js';
import { EMPTY_CLASSIFICATION_TIMELINE } from '../../../financial-entities/helpers/classification-history.helper.js';
import { loadAnnualTaxData } from '../annual-tax-data.helper.js';
import { loadCompanyIdentity } from '../company-identity.helper.js';
import { calculateDepreciationAmount } from '../depreciation-report.helper.js';
import { SHAAM6111_MISSING_ADMIN_CONTEXT_MESSAGE } from '../shaam6111-computation.helper.js';
import { getShaam6111Data } from '../shaam6111.helper.js';

vi.mock('../annual-tax-data.helper.js', () => ({ loadAnnualTaxData: vi.fn() }));
vi.mock('../company-identity.helper.js', () => ({ loadCompanyIdentity: vi.fn() }));
vi.mock('../depreciation-report.helper.js', () => ({ calculateDepreciationAmount: vi.fn() }));
vi.mock('../shaam6111-tax-rate.helper.js', () => ({
  taxRateConsistencyIssues: vi.fn().mockResolvedValue([]),
}));

const SESSION_OWNER = 'session-owner';
const REPORTED_BUSINESS = 'reported-business';

function injectorWith(
  reportedAdminContext: unknown,
  taxAdjustmentOverrides: Record<string, number> = {},
): Injector {
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({ ownerId: SESSION_OWNER }),
        adminContextByOwnerIdLoader: { load: async () => reportedAdminContext },
      },
    ],
    [
      BusinessesProvider,
      {
        getBusinessByIdLoader: { load: async () => ({ id: REPORTED_BUSINESS, vat_number: '1' }) },
        getAllBusinesses: async () => [],
      },
    ],
    [ClientsProvider, { getAllClients: async () => [] }],
    [AdminBusinessesProvider, { getAdminBusinessByIdLoader: { load: async () => null } }],
    [Report1214ProfileProvider, { getProfileByOwnerAndYearLoader: { load: async () => null } }],
    [
      Shaam6111SettingsProvider,
      { getSettings: async () => ({ header: {}, taxAdjustmentOverrides }) },
    ],
  ]);
  return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
}

describe('getShaam6111Data', () => {
  it("refuses a business without admin settings instead of using the session's", async () => {
    await expect(getShaam6111Data(injectorWith(null), REPORTED_BUSINESS, 2025)).rejects.toThrow(
      SHAAM6111_MISSING_ADMIN_CONTEXT_MESSAGE,
    );
    expect(loadAnnualTaxData).not.toHaveBeenCalled();
  });

  describe('book depreciation (lines 120 / 130)', () => {
    const YEAR = 2025;
    const DEPRECIATION_CATEGORIES = {
      accumulatedDepreciationTaxCategoryId: 'accumulated-depreciation',
      rndDepreciationExpensesTaxCategoryId: 'rnd-depreciation',
      gnmDepreciationExpensesTaxCategoryId: 'gnm-depreciation',
      marketingDepreciationExpensesTaxCategoryId: null,
    };
    const NO_DEPRECIATION_CATEGORIES = {
      accumulatedDepreciationTaxCategoryId: null,
      rndDepreciationExpensesTaxCategoryId: null,
      gnmDepreciationExpensesTaxCategoryId: null,
      marketingDepreciationExpensesTaxCategoryId: null,
    };

    const record = (debit: string, credit: string, amount: number) => ({
      debit_entity1: debit,
      debit_local_amount1: String(amount),
      credit_entity1: credit,
      credit_local_amount1: String(amount),
      debit_entity2: null,
      debit_local_amount2: null,
      credit_entity2: null,
      credit_local_amount2: null,
    });
    const entity = (id: string, irs_code: number) => ({
      id,
      irs_code,
      sort_code: null,
      owner_id: REPORTED_BUSINESS,
      type: 'tax_category',
      name: id,
    });

    /** The year's own depreciation: 300 of R&D assets and 120 of the office's */
    const YEAR_DEPRECIATION = [
      record('rnd-depreciation', 'accumulated-depreciation', 300),
      record('gnm-depreciation', 'accumulated-depreciation', 120),
    ];
    /** Depreciation of the year before that was missed then, booked in this year */
    const PRIOR_YEAR_CATCH_UP = record('rnd-depreciation', 'accumulated-depreciation', 45);

    async function report(
      yearRecords: ReturnType<typeof record>[],
      depreciationCategories: unknown,
      manualAmounts: Record<string, number> = {},
      companyIdentity: object = {},
      { donations = 0, taxRate = 0.23 }: { donations?: number; taxRate?: number } = {},
    ) {
      const ledger = [record('bank', 'revenue', 5000), ...yearRecords];
      const expenses = yearRecords.reduce((sum, r) => sum + Number(r.debit_local_amount1), 0);
      const rndBooked = yearRecords
        .filter(r => r.debit_entity1 === 'rnd-depreciation')
        .reduce((sum, r) => sum + Number(r.debit_local_amount1), 0);
      vi.mocked(loadAnnualTaxData).mockResolvedValue({
        ledgerRecords: ledger,
        ledgerByYear: new Map([[YEAR, ledger]]),
        financialEntities: [
          entity('bank', 7110),
          entity('revenue', 1030),
          entity('rnd-depreciation', 2550),
          entity('gnm-depreciation', 3580),
          entity('accumulated-depreciation', 8150),
        ],
        financialEntitiesById: new Map(),
        sortCodes: [],
        classificationTimeline: EMPTY_CLASSIFICATION_TIMELINE,
        profitLoss: { profitBeforeTax: { amount: 5000 - expenses } },
        // as the tax computation gives them: the whole R&D of the books added back, a third deducted
        researchAndDevelopmentAddBack: rndBooked,
        taxAmounts: {
          researchAndDevelopmentExpensesForTax: -rndBooked / 3,
          fines: { amount: 0 },
          untaxableGifts: { amount: 0 },
          businessTripsExcessExpensesAmount: 0,
          salaryExcessExpensesAmount: 0,
          reserves: { amount: 0 },
          nontaxableLinkage: { amount: 0 },
          securitiesFairValue: { amount: 0 },
          donations: { amount: donations },
          priorPeriodAdjustments: { amount: 0 },
          taxableIncomeAmount: 5000 - expenses + rndBooked - rndBooked / 3 + donations,
          taxRate,
          specialTaxRate: 0.23,
        },
      } as never);
      vi.mocked(loadCompanyIdentity).mockResolvedValue(companyIdentity as never);
      // the depreciation report knows the year's own depreciation only
      vi.mocked(calculateDepreciationAmount).mockResolvedValue({
        rndDepreciationYearlyAmount: 300,
        gnmDepreciationYearlyAmount: 120,
        marketingDepreciationYearlyAmount: 0,
        totalDepreciationYearlyAmount: 420,
      } as never);

      const { reportData, issues, companyName } = await getShaam6111Data(
        injectorWith({
          ownerId: REPORTED_BUSINESS,
          defaultLocalCurrency: 'ILS',
          dividends: { dividendTaxCategoryId: null },
          depreciation: depreciationCategories,
        }, manualAmounts),
        REPORTED_BUSINESS,
        YEAR,
      );
      const line = (code: number) =>
        reportData.taxAdjustment.find(entry => entry.code === code)?.amount;
      return {
        line,
        lines: Object.fromEntries(
          [100, 120, 130, 190, 200, 370, 400, 500].map(code => [code, line(code)]),
        ),
        rndDepreciationLine: reportData.profitAndLoss.find(entry => entry.code === 2550)?.amount,
        note: issues.find(issue => issue.path === 'taxAdjustment.120'),
        companyName,
        companyNameWarning: issues.find(issue => issue.path === 'header.companyName'),
        errors: issues.filter(issue => issue.severity === 'ERROR').map(issue => issue.path),
      };
    }

    it('equals the depreciation report when the books carry exactly the year', async () => {
      const { lines, note } = await report(YEAR_DEPRECIATION, DEPRECIATION_CATEGORIES);

      expect(lines).toEqual({
        100: 4580,
        120: 420,
        130: 420,
        190: 300,
        200: 100,
        370: 200,
        400: 4780,
        500: 4780,
      });
      expect(note).toBeUndefined();
    });

    it('counts the donations once: on 183, in 500, and in 510 at a preferred rate', async () => {
      const { line } = await report(YEAR_DEPRECIATION, DEPRECIATION_CATEGORIES, {}, {}, {
        donations: 700,
        taxRate: 0.075,
      });
      expect([line(183), line(500), line(510)]).toEqual([700, 5480, 5480]);
    });

    it('follows the books when a catch-up of an earlier year is booked in the year', async () => {
      const { lines, rndDepreciationLine, note } = await report(
        [...YEAR_DEPRECIATION, PRIOR_YEAR_CATCH_UP],
        DEPRECIATION_CATEGORIES,
      );

      expect(lines).toEqual({
        100: 4535,
        // the ledger's 465, not the depreciation report's 420; tax depreciation equals it
        120: 465,
        130: 465,
        // the whole R&D depreciation of the books, catch-up included, added back and spread
        190: 345,
        200: 115,
        370: 230,
        400: 4765,
        500: 4765,
      });
      expect(rndDepreciationLine).toBe(345);
      expect(note).toMatchObject({ severity: 'WARNING' });
      expect(note?.message).toContain('465');
      expect(note?.message).toContain('420');
    });

    it('moves nothing but 120 and 130 against the depreciation report figure', async () => {
      const records = [...YEAR_DEPRECIATION, PRIOR_YEAR_CATCH_UP];
      const books = await report(records, DEPRECIATION_CATEGORIES);
      const depreciationReport = await report(records, NO_DEPRECIATION_CATEGORIES);

      expect(depreciationReport.lines).toEqual({ ...books.lines, 120: 420, 130: 420 });
    });

    it('shows a manual 0 on line 120 on both lines, without blocking the file, and says so', async () => {
      const records = [...YEAR_DEPRECIATION, PRIOR_YEAR_CATCH_UP];
      const computed = await report(records, DEPRECIATION_CATEGORIES);
      const manual = await report(records, DEPRECIATION_CATEGORIES, { '120': 0 });

      expect(manual.lines).toEqual({ ...computed.lines, 120: 0, 130: 0 });
      expect(manual.errors).toEqual(computed.errors);
      expect(manual.note?.message).toContain('in the ledger for the year is 465');
      expect(manual.note?.message).toContain('(120) takes the manual amount 0.');
    });

    it('reports 0 on both lines when the reversals of the year exceed its charge', async () => {
      const { lines, note } = await report(
        [
          record('gnm-depreciation', 'accumulated-depreciation', 100),
          record('accumulated-depreciation', 'gnm-depreciation', 150),
        ],
        DEPRECIATION_CATEGORIES,
      );

      expect(lines[120]).toBe(0);
      expect(lines[130]).toBe(0);
      expect(note).toMatchObject({ severity: 'WARNING' });
      expect(note?.message).toContain('is negative (-50)');
    });

    it('shows the Hebrew name of the company identity, like the other annual forms', async () => {
      const { companyName, companyNameWarning } = await report(
        YEAR_DEPRECIATION,
        DEPRECIATION_CATEGORIES,
        {},
        { companyName: 'דוגמה תוכנה בע"מ', hebrewName: 'דוגמה תוכנה בע"מ', name: 'Example Software Ltd' },
      );

      expect(companyName).toBe('דוגמה תוכנה בע"מ');
      expect(companyNameWarning).toBeUndefined();
    });

    it('keeps the name of the books when no Hebrew name is stored, and says where to set one', async () => {
      const { companyName, companyNameWarning, errors } = await report(
        YEAR_DEPRECIATION,
        DEPRECIATION_CATEGORIES,
        {},
        { companyName: 'Example Software Ltd', name: 'Example Software Ltd' },
      );

      expect(companyName).toBe('Example Software Ltd');
      expect(companyNameWarning?.severity).toBe('WARNING');
      expect(companyNameWarning?.message).toContain('"Example Software Ltd"');
      expect(companyNameWarning?.message).toContain('Hebrew name');
      expect(errors).not.toContain('header.companyName');
    });

    it('takes a registered name of the form 1214 profile without asking for a Hebrew name', async () => {
      const { companyName, companyNameWarning } = await report(
        YEAR_DEPRECIATION,
        DEPRECIATION_CATEGORIES,
        {},
        { companyName: 'דוגמה רשומה בע"מ', name: 'Example Software Ltd' },
      );

      expect(companyName).toBe('דוגמה רשומה בע"מ');
      expect(companyNameWarning).toBeUndefined();
    });

    it('keeps the depreciation report figure for a business with no depreciation expense category', async () => {
      const { lines, note } = await report(
        [...YEAR_DEPRECIATION, PRIOR_YEAR_CATCH_UP],
        NO_DEPRECIATION_CATEGORIES,
      );

      expect(lines[120]).toBe(420);
      expect(lines[130]).toBe(420);
      expect(note).toBeUndefined();
    });
  });
});
