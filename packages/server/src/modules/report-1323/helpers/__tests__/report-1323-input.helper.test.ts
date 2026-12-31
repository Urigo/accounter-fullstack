import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { loadReport1322Data } from '../../../report-1322/helpers/report-1322-data.helper.js';
import { buildReport1322 } from '../../../report-1322/helpers/report-1322.helper.js';
import { Report1322Provider } from '../../../report-1322/providers/report-1322.provider.js';
import { isForeignTaxAlone } from '../../../reports/helpers/foreign-tax-withheld.helper.js';
import { collectHalfSecuritiesIncome } from '../../../reports/helpers/securities-semi-annual-report-data.helper.js';
import { loadReport1323Source } from '../report-1323-input.helper.js';

vi.mock('../../../reports/helpers/securities-semi-annual-report-data.helper.js', () => ({
  collectHalfSecuritiesIncome: vi.fn(),
}));
vi.mock('../../../report-1322/helpers/report-1322-data.helper.js', () => ({
  loadReport1322Data: vi.fn(),
}));
vi.mock('../../../report-1322/helpers/report-1322.helper.js', () => ({
  buildReport1322: vi.fn(),
  DEFAULT_REPORT_1322_SETTINGS: {},
}));

/** What a mocked helper is told to answer; the tests give only the fields the loader reads */
const answer = (mocked: unknown, value: unknown) =>
  (mocked as ReturnType<typeof vi.fn>).mockResolvedValue(value);

const incomeItem = (overrides: Record<string, unknown>) => ({
  kind: 'DIVIDEND',
  locality: 'FOREIGN',
  issuerCountry: 'US',
  gross: 100,
  foreignTaxWithheld: 15,
  israeliTaxWithheld: 8,
  ...overrides,
});
const sale = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  security: `Made-up ${id}`,
  tradeDate: '2025-02-02',
  consideration: 1000,
  foreignTaxWithheld: 0,
  ...overrides,
});

const load = (adminContext: unknown = {}) => {
  const providers = new Map<unknown, unknown>([
    [AdminContextProvider, { adminContextByOwnerIdLoader: { load: async () => adminContext } }],
    [Report1322Provider, { getSettings: async () => null }],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  return loadReport1323Source(injector, { ownerId: 'owner', year: 2025 });
};

describe('loadReport1323Source', () => {
  beforeEach(() => {
    answer(collectHalfSecuritiesIncome, {
      income: [
        incomeItem({}),
        incomeItem({ gross: 50, foreignTaxWithheld: 0 }),
        incomeItem({ issuerCountry: 'XS', gross: 10, foreignTaxWithheld: 1 }),
        incomeItem({ locality: 'LOCAL', gross: 5000 }),
        incomeItem({ kind: 'INTEREST', issuerCountry: 'GB', gross: 30, foreignTaxWithheld: 3 }),
      ],
      issues: [{ message: 'An issue' }],
    });
    answer(loadReport1322Data, {
      company: { name: 'Form Example Ltd', taxFileNumber: null },
      taxRate: 23,
      input: {
        turnover: {
          sales: [
            sale('abroad', { foreignTaxWithheld: 7 }),
            sale('unconverted', { foreignTaxWithheld: null }),
            sale('local'),
            sale('taxed-local', { foreignTaxWithheld: 2 }),
          ],
          nonTradedSales: [sale('not-traded', { foreignTaxWithheld: 4 })],
          executionsById: new Map([
            ['abroad', { issuer_country_code: 'US' }],
            ['unconverted', { issuer_country_code: null, isin: 'XS0000000001' }],
          ]),
        },
      },
    });
    (buildReport1322 as ReturnType<typeof vi.fn>).mockReturnValue({
      forms: [
        {
          foreignAsset: true,
          rows: [{ saleId: 'abroad' }, { saleId: 'unconverted' }],
          salesTotal: 2000,
          lossesCarriedForward: 60,
        },
        {
          foreignAsset: false,
          rows: [{ saleId: 'local' }, { saleId: 'taxed-local' }],
          salesTotal: 9,
          lossesCarriedForward: 9,
        },
      ],
      checks: [
        { status: 'FAIL', message: 'A failed check' },
        { status: 'PASS', message: 'A passed check' },
      ],
    });
  });

  it('sums foreign dividends and interest by country, with Israeli tax apart', async () => {
    const { input } = await load();
    expect(input.books.dividends).toEqual({
      gross: new Map([
        ['US', 150],
        ['UNKNOWN', 10],
      ]),
      foreignTax: new Map([
        ['US', 15],
        ['UNKNOWN', 1],
      ]),
    });
    expect(input.books.interest).toEqual({ gross: new Map([['GB', 30]]), foreignTax: 3 });
    expect(input.israeliTax).toEqual({ DIVIDEND: 24, INTEREST: 8 });
    expect(input.incomeIssues).toEqual(['An issue']);
    expect(collectHalfSecuritiesIncome).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        period: { fromDate: '2025-01-01', toDate: '2025-12-31' },
        isForeignTaxAlone,
      }),
    );
  });

  it('takes the sales and the losses of the forms of assets abroad', async () => {
    const { input } = await load();
    expect(input.books.sales).toEqual({
      total: 2000,
      turnover: new Map([
        ['US', 1000],
        ['UNKNOWN', 1000],
      ]),
      foreignTax: 7,
    });
    expect(input.books.capitalLoss).toBe(60);
    expect(input.failedChecks1322).toEqual(['A failed check']);
    expect(input.unconvertedTaxSales).toEqual(['Made-up unconverted, 2025-02-02']);
    expect(input.taxedSalesElsewhere).toEqual([
      'Made-up taxed-local, 2025-02-02',
      'Made-up not-traded, 2025-02-02',
    ]);
  });

  it('refuses a business without an admin context', async () => {
    await expect(load(null)).rejects.toThrow('No admin context');
  });
});
