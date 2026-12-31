import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { CorporateTaxesProvider } from '../../../corporate-taxes/providers/corporate-taxes.provider.js';
import { AdminBusinessesProvider } from '../../../financial-entities/providers/admin-businesses.provider.js';
import { isForeignTaxAlone } from '../../helpers/foreign-tax-withheld.helper.js';
import {
  collectHalfSecuritiesIncome,
  type SemiAnnualIncomeItem,
  type SemiAnnualSale,
} from '../../helpers/securities-semi-annual-report-data.helper.js';
import { securitiesSemiAnnualReportResolvers } from '../securities-semi-annual-report.resolver.js';

/*
 * The semi-annual securities report with a capital loss offset selection. The data helpers are
 * mocked: what they read off the books has tests of its own. All values are made up.
 */

const OWNER_ID = 'owner-business';
const YEAR = 2025;

type Half = 'H1' | 'H2';
const data = vi.hoisted(() => ({
  sales: { H1: [], H2: [] } as Record<Half, SemiAnnualSale[]>,
  income: { H1: [], H2: [] } as Record<Half, SemiAnnualIncomeItem[]>,
}));

vi.mock('../../helpers/securities-semi-annual-report-data.helper.js', () => ({
  collectHalfDisposals: vi.fn(async (_injector: unknown, { period }: { period: { half: Half } }) => ({
    sales: data.sales[period.half],
    issues: [],
  })),
  collectHalfSecuritiesIncome: vi.fn(
    async (_injector: unknown, { period }: { period: { half: Half } }) => ({
      income: data.income[period.half],
      issues: [],
    }),
  ),
  collectHalfSecuritiesExpenses: vi.fn(async () => ({ expenses: [], issues: [] })),
}));

const sale = (realGain: number): SemiAnnualSale =>
  ({
    id: 'sale',
    securityBusinessId: null,
    tradeDate: `${YEAR}-03-01`,
    tradeType: 'SELL',
    security: 'MOCK',
    quantity: 1,
    consideration: 10_000,
    cost: 10_000 - realGain,
    nominalGain: realGain,
    realGain,
    inflationaryAmount: 0,
    israeliTaxWithheld: 0,
    foreignTaxWithheld: null,
    error: null,
  }) as SemiAnnualSale;

const dividend = (
  id: string,
  foreignTaxWithheld: number,
  executionId: string | null = null,
): SemiAnnualIncomeItem => ({
  id,
  kind: 'DIVIDEND',
  locality: 'FOREIGN',
  chargeId: `charge-${id}`,
  executionId,
  date: `${YEAR}-04-01`,
  security: id,
  issuerCountry: null,
  description: null,
  gross: 10_000,
  foreignTaxWithheld,
  israeliTaxWithheld: 0,
});

function makeInjector(): Injector {
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      {
        adminContextByOwnerIdLoader: {
          load: async () => ({ defaultLocalCurrency: Currency.Ils }),
        },
        getVerifiedAdminContext: async () => ({ ownerId: OWNER_ID }),
      },
    ],
    [
      AdminBusinessesProvider,
      { getAdminBusinessByIdLoader: { load: async () => ({ id: OWNER_ID }) } },
    ],
    [
      CorporateTaxesProvider,
      {
        getCorporateTaxesByCorporateIdLoader: {
          load: async () => [{ date: '2000-01-01', original_tax_rate: '23' }],
        },
      },
    ],
  ]);
  return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
}

type AnyResolver = (...args: unknown[]) => Promise<unknown>;
type Report = {
  id: string;
  capitalLossOffsetRule: string;
  capitalLossOffsetUnmatchedItemIds: string[];
  capitalLossOffsetAgainstIncome: { raw: number };
  foreignTaxCredit: { raw: number } | null;
  taxLiability: { raw: number } | null;
  lossesCarriedForward: { raw: number };
  firstHalfCapitalLossOffsetAgainstOwnIncome: { raw: number } | null;
  incomeItems: ReportIncomeItem[];
  firstHalfIncomeItems: ReportIncomeItem[] | null;
  issues: { message: string }[];
};
type ReportIncomeItem = {
  id: string;
  ledgerRecordId: string;
  executionId: string | null;
  capitalLossOffsetEligible: boolean;
  capitalLossOffset: { raw: number };
};

async function report(args: Record<string, unknown> = {}) {
  const resolver = (securitiesSemiAnnualReportResolvers.Query as Record<string, AnyResolver>)
    .securitiesSemiAnnualReport!;
  return (await resolver(
    {},
    { year: YEAR, half: 'H1', ...args },
    { injector: makeInjector() },
    {},
  )) as Report;
}

describe('securitiesSemiAnnualReport: the income the capital loss offsets', () => {
  beforeEach(() => {
    // a capital loss of 10,000; dividend A had 2,500 of foreign tax withheld, B none
    data.sales = { H1: [sale(-10_000)], H2: [] };
    data.income = {
      H1: [dividend('a', 2500, '00000000-0000-0000-0000-00000000000a'), dividend('b', 0)],
      H2: [],
    };
  });

  it('offsets only the selected items, and says how much each took', async () => {
    const result = await report({
      capitalLossOffset: { rule: 'SELECTED_ITEMS', itemIds: ['charge-b'] },
    });

    expect(result.capitalLossOffsetRule).toBe('SELECTED_ITEMS');
    expect(result.capitalLossOffsetAgainstIncome.raw).toBe(10_000);
    expect(
      result.incomeItems.map(item => ({
        id: item.ledgerRecordId,
        eligible: item.capitalLossOffsetEligible,
        offset: item.capitalLossOffset.raw,
      })),
    ).toEqual([
      { id: 'a', eligible: false, offset: 0 },
      { id: 'b', eligible: true, offset: 10_000 },
    ]);
    expect(result.incomeItems[0]!.executionId).toBe('00000000-0000-0000-0000-00000000000a');
    // dividend A is taxed, and its foreign tax credited
    expect(result.foreignTaxCredit?.raw).toBe(2300);
    expect(result.taxLiability?.raw).toBe(0);
  });

  it('applies a rule', async () => {
    const result = await report({ capitalLossOffset: { rule: 'ALL_TAXABLE_INCOME' } });

    expect(result.capitalLossOffsetRule).toBe('ALL_TAXABLE_INCOME');
    expect(result.incomeItems.map(item => item.capitalLossOffset.raw)).toEqual([0, 10_000]);
    // the dividends left carry 2,500 of foreign tax, of which the tax on 10,000 credits 2,300
    expect(result.foreignTaxCredit?.raw).toBe(2300);
  });

  it('by default offsets only the income the foreign tax credit does not cover', async () => {
    const result = await report();

    // 2,500 of foreign tax covers the tax on 2,500 / 23% = 10,870 of the 20,000 of dividends
    expect(result.capitalLossOffsetRule).toBe('NOT_COVERED_BY_FOREIGN_TAX_CREDIT');
    expect(result.capitalLossOffsetAgainstIncome.raw).toBe(9130);
    expect(
      result.incomeItems.map(item => ({
        id: item.ledgerRecordId,
        eligible: item.capitalLossOffsetEligible,
        offset: item.capitalLossOffset.raw,
      })),
    ).toEqual([
      { id: 'a', eligible: false, offset: 0 },
      { id: 'b', eligible: true, offset: 9130 },
    ]);
    // all the foreign tax is credited
    expect(result.foreignTaxCredit?.raw).toBe(2500);
  });

  it('gives each selection a report id of its own, whatever the order of the ids', async () => {
    const all = await report();
    const selected = await report({
      capitalLossOffset: { rule: 'SELECTED_ITEMS', itemIds: ['charge-b', 'a'] },
    });
    const reordered = await report({
      capitalLossOffset: { rule: 'SELECTED_ITEMS', itemIds: ['a', 'charge-b'] },
    });

    expect(selected.id).not.toBe(all.id);
    expect(reordered.id).toBe(selected.id);
  });

  it("gives each income record an id of its own in each report, since its offset depends on the selection", async () => {
    const all = await report();
    const selected = await report({
      capitalLossOffset: { rule: 'SELECTED_ITEMS', itemIds: ['charge-b'] },
    });

    expect(all.incomeItems[1]!.ledgerRecordId).toBe('b');
    expect(selected.incomeItems[1]!.ledgerRecordId).toBe('b');
    expect(selected.incomeItems[1]!.id).not.toBe(all.incomeItems[1]!.id);
    expect(all.incomeItems[1]!.id.startsWith(all.id)).toBe(true);
  });

  it('refuses item ids with a rule that does not take them', async () => {
    await expect(
      report({ capitalLossOffset: { rule: 'ALL_TAXABLE_INCOME', itemIds: ['a'] } }),
    ).rejects.toThrow('itemIds can only be given with the SELECTED_ITEMS rule');
  });

  it('names the selected items that match no record of the year', async () => {
    data.income.H2 = [dividend('c', 0)];
    const result = await report({
      capitalLossOffset: {
        rule: 'SELECTED_ITEMS',
        // b is the first half's, c the second's; the other two are of no record
        itemIds: ['charge-b', 'c', 'gone-record', 'gone-charge'],
      },
    });

    const unmatched = result.issues.filter(issue =>
      issue.message.includes('match no dividend or interest record'),
    );
    expect(unmatched).toHaveLength(1);
    expect(unmatched[0]!.message).toMatch(/: gone-record, gone-charge$/);
    expect(result.capitalLossOffsetUnmatchedItemIds).toEqual(['gone-record', 'gone-charge']);
  });

  it('finds a selected first-half record from the second half', async () => {
    data.sales = { H1: [sale(-10_000)], H2: [] };
    const result = await report({
      half: 'H2',
      capitalLossOffset: { rule: 'SELECTED_ITEMS', itemIds: ['charge-b'] },
    });

    expect(
      result.issues.some(issue => issue.message.includes('match no dividend or interest record')),
    ).toBe(false);
  });

  it("reads the foreign tax as the annual computation does, in both halves", async () => {
    // a withholding line edited down to the foreign tax alone must not be split again into
    // foreign and Israeli tax, or the default would leave out other covered income than the annual
    vi.mocked(collectHalfSecuritiesIncome).mockClear();
    await report({ half: 'H2' });

    const calls = vi.mocked(collectHalfSecuritiesIncome).mock.calls;
    expect(calls.map(([, params]) => params.period.fromDate).sort()).toEqual([
      `${YEAR}-01-01`,
      `${YEAR}-07-01`,
    ]);
    for (const [, params] of calls) {
      expect(params.isForeignTaxAlone).toBe(isForeignTaxAlone);
    }
  });

  describe('second half', () => {
    beforeEach(() => {
      // H1: the loss of 10,000 and dividends A and B; H2: a gain of 10,000 and dividend C
      data.sales = { H1: [sale(-10_000)], H2: [sale(10_000)] };
      data.income = {
        H1: [dividend('a', 2500), dividend('b', 0)],
        H2: [dividend('c', 0)],
      };
    });

    it("lists the first half's records with what the selection let its loss offset there", async () => {
      const result = await report({
        half: 'H2',
        capitalLossOffset: { rule: 'SELECTED_ITEMS', itemIds: ['charge-b'] },
      });

      expect(result.firstHalfCapitalLossOffsetAgainstOwnIncome?.raw).toBe(10_000);
      expect(
        result.firstHalfIncomeItems?.map(item => [item.ledgerRecordId, item.capitalLossOffset.raw]),
      ).toEqual([
        ['a', 0],
        ['b', 10_000],
      ]);
      expect(result.lossesCarriedForward.raw).toBe(0);
      expect(result.incomeItems.map(item => item.ledgerRecordId)).toEqual(['c']);
    });

    it("warns that the selection re-settles the first half, and shows a mismatch's effect", async () => {
      // only H2's record ticked: the first half's loss offsets none of its income and all carries
      const result = await report({
        half: 'H2',
        capitalLossOffset: { rule: 'SELECTED_ITEMS', itemIds: ['charge-c'] },
      });

      expect(result.firstHalfCapitalLossOffsetAgainstOwnIncome?.raw).toBe(0);
      expect(result.lossesCarriedForward.raw).toBe(10_000);
      expect(result.issues.map(issue => issue.message)).toContainEqual(
        expect.stringContaining('Check that this matches the first half\'s report as filed'),
      );
    });

    it('has no first-half records in the first half', async () => {
      const result = await report();

      expect(result.firstHalfIncomeItems).toBeNull();
      expect(result.firstHalfCapitalLossOffsetAgainstOwnIncome).toBeNull();
      expect(result.issues.map(issue => issue.message)).not.toContainEqual(
        expect.stringContaining('as filed'),
      );
    });
  });
});
