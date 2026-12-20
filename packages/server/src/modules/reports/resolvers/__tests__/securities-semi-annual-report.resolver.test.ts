import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { CorporateTaxesProvider } from '../../../corporate-taxes/providers/corporate-taxes.provider.js';
import { AdminBusinessesProvider } from '../../../financial-entities/providers/admin-businesses.provider.js';
import type {
  SemiAnnualIncomeItem,
  SemiAnnualSale,
} from '../../helpers/securities-semi-annual-report-data.helper.js';
import { securitiesSemiAnnualReportResolvers } from '../securities-semi-annual-report.resolver.js';

/*
 * The semi-annual securities report with a capital loss offset selection. The data helpers are
 * mocked: what they read off the books has tests of its own. All values are made up.
 */

const OWNER_ID = 'owner-business';
const YEAR = 2025;

const data = vi.hoisted(() => ({
  sales: [] as SemiAnnualSale[],
  income: [] as SemiAnnualIncomeItem[],
}));

vi.mock('../../helpers/securities-semi-annual-report-data.helper.js', () => ({
  collectHalfDisposals: vi.fn(async () => ({ sales: data.sales, issues: [] })),
  collectHalfSecuritiesIncome: vi.fn(async () => ({ income: data.income, issues: [] })),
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
  capitalLossOffsetAgainstIncome: { raw: number };
  foreignTaxCredit: { raw: number } | null;
  taxLiability: { raw: number } | null;
  incomeItems: {
    id: string;
    executionId: string | null;
    capitalLossOffsetEligible: boolean;
    capitalLossOffset: { raw: number };
  }[];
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
    data.sales = [sale(-10_000)];
    data.income = [dividend('a', 2500, '00000000-0000-0000-0000-00000000000a'), dividend('b', 0)];
  });

  it('offsets only the selected items, and says how much each took', async () => {
    const result = await report({
      capitalLossOffset: { rule: 'SELECTED_ITEMS', itemIds: ['charge-b'] },
    });

    expect(result.capitalLossOffsetRule).toBe('SELECTED_ITEMS');
    expect(result.capitalLossOffsetAgainstIncome.raw).toBe(10_000);
    expect(
      result.incomeItems.map(item => ({
        id: item.id,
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
    const result = await report({ capitalLossOffset: { rule: 'NO_FOREIGN_TAX_WITHHELD' } });

    expect(result.capitalLossOffsetRule).toBe('NO_FOREIGN_TAX_WITHHELD');
    expect(result.incomeItems.map(item => item.capitalLossOffset.raw)).toEqual([0, 10_000]);
  });

  it('offsets all taxable income when no selection is given', async () => {
    const result = await report();

    expect(result.capitalLossOffsetRule).toBe('ALL_TAXABLE_INCOME');
    expect(result.incomeItems.every(item => item.capitalLossOffsetEligible)).toBe(true);
    expect(result.capitalLossOffsetAgainstIncome.raw).toBe(10_000);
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

  it('refuses item ids with a rule that does not take them', async () => {
    await expect(
      report({ capitalLossOffset: { rule: 'NO_FOREIGN_TAX_WITHHELD', itemIds: ['a'] } }),
    ).rejects.toThrow('itemIds can only be given with the SELECTED_ITEMS rule');
  });
});
