import { depreciationCategoryRow } from '../../../../test-utils/depreciation-category-row.js';
import type { Injector } from 'graphql-modules';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { currentTenantYear } from '../../../../shared/helpers/index.js';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { ChargesProvider } from '../../../charges/providers/charges.provider.js';
import { DepreciationCategoriesProvider } from '../../../depreciation/providers/depreciation-categories.provider.js';
import { DepreciationDisposalsProvider } from '../../../depreciation/providers/depreciation-disposals.provider.js';
import { DepreciationProvider } from '../../../depreciation/providers/depreciation.provider.js';
import type {
  IGetAllDepreciationCategoriesResult,
  IGetDepreciationDisposalsByIdsResult,
  IGetDepreciationRecordsByDatesResult,
} from '../../../depreciation/types.js';
import { depreciationReportResolvers } from '../../resolvers/depreciation-report.resolver.js';
import type { ReportsModule } from '../../types.js';
import {
  DEPRECIATION_REPORT_OPTIONAL_AMOUNT_KEYS,
  DEPRECIATION_REPORT_REQUIRED_AMOUNT_KEYS,
  getDepreciationReport,
  getRoundedDepreciationReport,
  roundDepreciationReport,
  roundDepreciationReportAmounts,
  roundOptionalReportAmount,
  roundReportAmount,
  type DepreciationReportAmounts,
  type DepreciationReportAssetRecord,
  type DepreciationReportData,
  type DepreciationReportOptionalAmountKey,
  type DepreciationReportRequiredAmountKey,
} from '../depreciation-report-data.helper.js';

// A charge ID of the form `charge-YYYY-MM-DD` has that purchase date; any other has none
vi.mock('../../../charges/helpers/common.helper.js', () => ({
  getChargeTransactionsMeta: vi.fn(async (chargeId: string) => ({
    transactionsMinDebitDate: chargeId.startsWith('charge-20') ? chargeId.slice(7) : null,
  })),
}));

const ALL_AMOUNT_KEYS = [
  ...DEPRECIATION_REPORT_OPTIONAL_AMOUNT_KEYS,
  ...DEPRECIATION_REPORT_REQUIRED_AMOUNT_KEYS,
];

const fractionalAmounts: DepreciationReportAmounts = {
  originalCost: 592_000,
  reportYearDelta: 100.5,
  reportYearDisposedCost: 0.4,
  reportYearRefundedCost: 59_200,
  totalDepreciableCosts: 532_800.2,
  reportYearClaimedDepreciation: 175_824.6,
  pastYearsAccumulatedDepreciation: 71_720.5,
  reportYearDisposedDepreciation: 0,
  reportYearDepreciationCorrection: 7172.1,
  totalDepreciation: 240_373.4,
  netValue: 292_426.8,
  // an exact 2111.5 with float residue: rounds up, on the screen and in the rounded report alike
  reportYearDisposalProceeds: 2111.4999999999995,
  reportYearDisposalGainLoss: -12.5,
};

const roundedFractionalAmounts = {
  originalCost: 592_000,
  reportYearDelta: 101,
  // a non-zero amount that rounds to 0 is 0, not null, as the field resolver returns it
  reportYearDisposedCost: 0,
  reportYearRefundedCost: 59_200,
  totalDepreciableCosts: 532_800,
  reportYearClaimedDepreciation: 175_825,
  pastYearsAccumulatedDepreciation: 71_721,
  reportYearDisposedDepreciation: null,
  reportYearDepreciationCorrection: 7172,
  totalDepreciation: 240_373,
  netValue: 292_427,
  reportYearDisposalProceeds: 2112,
  reportYearDisposalGainLoss: -12,
};

describe('roundReportAmount', () => {
  it('rounds to whole shekels and keeps 0', () => {
    expect(roundReportAmount(1234.5)).toBe(1235);
    expect(roundReportAmount(1234.49)).toBe(1234);
    expect(roundReportAmount(-10.6)).toBe(-11);
    expect(roundReportAmount(0)).toBe(0);
  });

  it('strips the floating-point residue before rounding an exact half', () => {
    // 333.33 + 777.77 + 1000.1 + 0.2 + 0.1 is exactly 2111.5, but sums to this in floating point
    // (amounts that carry agorot into a total, such as disposal proceeds, can land on this)
    expect(roundReportAmount(2111.4999999999995)).toBe(2112);
    expect(roundReportAmount(2111.4999)).toBe(2111);
  });

  it('keeps Math.round for negative halves (towards +∞)', () => {
    expect(roundReportAmount(-2.5)).toBe(-2);
    expect(roundReportAmount(-2.5000000000004)).toBe(-2);
    expect(roundReportAmount(-2.51)).toBe(-3);
  });
});

describe('roundOptionalReportAmount', () => {
  it('rounds to whole shekels', () => {
    expect(roundOptionalReportAmount(7172.4)).toBe(7172);
    expect(roundOptionalReportAmount(-0.6)).toBe(-1);
  });

  it('strips the floating-point residue before rounding an exact half', () => {
    expect(roundOptionalReportAmount(2111.4999999999995)).toBe(2112);
  });

  it('turns 0 and missing amounts into null', () => {
    expect(roundOptionalReportAmount(0)).toBeNull();
    expect(roundOptionalReportAmount(null)).toBeNull();
    expect(roundOptionalReportAmount(undefined)).toBeNull();
  });
});

describe('roundDepreciationReportAmounts', () => {
  it('rounds required amounts and turns 0 optional amounts into null', () => {
    const zeros = Object.fromEntries(
      ALL_AMOUNT_KEYS.map(key => [key, 0]),
    ) as DepreciationReportAmounts;

    expect(roundDepreciationReportAmounts(zeros)).toEqual({
      originalCost: null,
      reportYearDelta: null,
      reportYearDisposedCost: null,
      reportYearRefundedCost: null,
      reportYearDisposedDepreciation: null,
      reportYearDepreciationCorrection: null,
      reportYearDisposalProceeds: null,
      reportYearDisposalGainLoss: null,
      totalDepreciableCosts: 0,
      reportYearClaimedDepreciation: 0,
      pastYearsAccumulatedDepreciation: 0,
      totalDepreciation: 0,
      netValue: 0,
    });
    expect(roundDepreciationReportAmounts(fractionalAmounts)).toEqual(roundedFractionalAmounts);
  });
});

describe('the GraphQL amount field resolvers', () => {
  type CoreAmountField = Exclude<keyof ReportsModule.DepreciationCoreRecord, 'id'>;
  type NullableCoreAmountField = {
    [K in CoreAmountField]-?: null extends ReportsModule.DepreciationCoreRecord[K] ? K : never;
  }[CoreAmountField];

  it('cover exactly the schema amounts, split by nullability (checked by tsc)', () => {
    expectTypeOf<NullableCoreAmountField>().toEqualTypeOf<DepreciationReportOptionalAmountKey>();
    expectTypeOf<
      Exclude<CoreAmountField, NullableCoreAmountField>
    >().toEqualTypeOf<DepreciationReportRequiredAmountKey>();
  });

  it.each(['DepreciationReportRecord', 'DepreciationReportSummaryRecord'] as const)(
    '%s rounds every amount as roundDepreciationReportAmounts does',
    typeName => {
      const fieldResolvers = depreciationReportResolvers[typeName] as Record<
        string,
        (parent: unknown) => unknown
      >;
      expect(Object.keys(fieldResolvers).sort()).toEqual([...ALL_AMOUNT_KEYS].sort());

      const expected = roundDepreciationReportAmounts(fractionalAmounts);
      for (const key of ALL_AMOUNT_KEYS) {
        expect(fieldResolvers[key](fractionalAmounts), key).toBe(expected[key]);
      }
    },
  );
});

describe('roundDepreciationReport', () => {
  it('rounds every row and total and keeps everything else', () => {
    const disposal = { id: 'disposal-1' } as IGetDepreciationDisposalsByIdsResult;
    const record: DepreciationReportAssetRecord = {
      ...fractionalAmounts,
      id: 'asset-1',
      chargeId: 'charge-1',
      description: 'Laptop',
      purchaseDate: '2023-01-02',
      activationDate: '2023-01-05',
      statutoryDepreciationRate: 33,
      claimedDepreciationRate: 16.5,
      disposals: [disposal],
      disposedCostById: { [disposal.id]: 1 },
      closedByDisposal: false,
      costRefunds: [],
    };
    const category = depreciationCategoryRow({ id: 'category', name: 'Computers', percentage: '33' });
    const data: DepreciationReportData = {
      id: 'entity-2023',
      ownerId: 'entity',
      year: 2023,
      categories: [
        {
          id: 'entity-category-2023',
          category,
          records: [record],
          summary: { id: 'entity-category-2023', ...fractionalAmounts },
        },
      ],
      summary: { id: 'entity-2023', ...fractionalAmounts },
    };

    expect(roundDepreciationReport(data)).toEqual({
      id: 'entity-2023',
      ownerId: 'entity',
      year: 2023,
      categories: [
        {
          id: 'entity-category-2023',
          category,
          records: [
            {
              ...roundedFractionalAmounts,
              id: 'asset-1',
              chargeId: 'charge-1',
              description: 'Laptop',
              purchaseDate: '2023-01-02',
              activationDate: '2023-01-05',
              statutoryDepreciationRate: 33,
              claimedDepreciationRate: 16.5,
              disposals: [disposal],
              disposedCostById: { [disposal.id]: 1 },
              closedByDisposal: false,
              costRefunds: [],
            },
          ],
          summary: { id: 'entity-category-2023', ...roundedFractionalAmounts },
        },
      ],
      summary: { id: 'entity-2023', ...roundedFractionalAmounts },
    });
    // the raw report is left as it was
    expect(data.summary.totalDepreciableCosts).toBe(532_800.2);
  });
});

/* ---------------------------------- provider-backed tests ---------------------------------- */

const OWNER_ID = 'owner-business';

const categories: IGetAllDepreciationCategoriesResult[] = [
  depreciationCategoryRow({ id: 'category-furniture', name: 'Furniture', percentage: '12.5' }),
  depreciationCategoryRow({ id: 'category-trademarks', name: 'Trademarks', percentage: '0' }),
  depreciationCategoryRow({ id: 'category-computers', name: 'Computers', percentage: '33' }),
  // same rate as furniture: ordered by name, so before it
  depreciationCategoryRow({ id: 'category-appliances', name: 'Appliances', percentage: '12.5' }),
];

function asset(
  id: string,
  category: string,
  amount: number,
  activationDate: string,
  purchaseDate?: string,
): IGetDepreciationRecordsByDatesResult {
  return {
    id,
    activation_date: activationDate,
    amount: String(amount),
    asset_tax_category_id: null,
    category,
    charge_id: purchaseDate ? `charge-${purchaseDate}` : `charge-of-${id}`,
    currency: null,
    owner_id: OWNER_ID,
    type: 'GENERAL_AND_MANAGEMENT',
  } as unknown as IGetDepreciationRecordsByDatesResult;
}

const records = [
  asset('computer-may-10', 'category-computers', 1000.1, '2023-05-10', '2023-05-01'),
  asset('computer-feb', 'category-computers', 333.33, '2023-06-01', '2023-02-01'),
  // same purchase date as computer-may-10, activated earlier
  asset('computer-may-04', 'category-computers', 777.77, '2023-04-01', '2023-05-01'),
  // no purchase date: falls back to the activation date; same dates, ordered by ID
  asset('computer-z', 'category-computers', 0.1, '2023-07-01'),
  asset('computer-a', 'category-computers', 0.2, '2023-07-01'),
  asset('furniture', 'category-furniture', 5000.55, '2023-03-01', '2023-03-01'),
  asset('appliance', 'category-appliances', 2500.45, '2023-03-01', '2023-03-01'),
  asset('trademark', 'category-trademarks', 9000, '2023-03-01', '2023-03-01'),
];

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Providers that return `assetRecords` and `categoryRows` in the given order, and finish each
 * asset's loads after `delayMs(id)`, so the rows' loads finish in a chosen order
 */
function makeInjector(
  assetRecords: IGetDepreciationRecordsByDatesResult[],
  categoryRows: IGetAllDepreciationCategoriesResult[],
  delayMs: (id: string) => number = () => 0,
) {
  const providers = new Map<unknown, unknown>([
    [AdminContextProvider, { getVerifiedAdminContext: async () => ({ ownerId: OWNER_ID }) }],
    [DepreciationProvider, { getDepreciationRecordsByDates: async () => assetRecords }],
    [DepreciationCategoriesProvider, { getAllDepreciationCategories: async () => categoryRows }],
    [
      DepreciationDisposalsProvider,
      {
        getDisposalsByDepreciationIdLoader: {
          load: async (id: string) => {
            await sleep(delayMs(id));
            return [];
          },
        },
      },
    ],
    [
      ChargesProvider,
      { getChargeByIdLoader: { load: async (id: string) => ({ id, user_description: null }) } },
    ],
  ]);
  return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
}

/** Loads that finish in the order the provider returned the rows */
function inReturnOrder(rows: IGetDepreciationRecordsByDatesResult[]) {
  return (id: string) => rows.findIndex(row => row.id === id) * 3;
}

const FILTERS = { year: 2023, financialEntityId: OWNER_ID };

describe('getDepreciationReport ordering', () => {
  it('orders categories and rows the same whatever order the providers and loads return', async () => {
    const reversedRecords = [...records].reverse();
    const forward = await getDepreciationReport(
      makeInjector(records, categories, inReturnOrder(records)),
      FILTERS,
    );
    const reversed = await getDepreciationReport(
      makeInjector(reversedRecords, [...categories].reverse(), inReturnOrder(reversedRecords)),
      FILTERS,
    );

    for (const report of [forward, reversed]) {
      expect(report.categories.map(group => group.category.id)).toEqual([
        'category-computers',
        'category-appliances',
        'category-furniture',
      ]);
      expect(report.categories[0].records.map(record => record.id)).toEqual([
        'computer-feb',
        'computer-may-04',
        'computer-may-10',
        'computer-a',
        'computer-z',
      ]);
    }
    // the same rows and the same floating-point totals, summed in the same order
    expect(reversed).toEqual(forward);
  });

  it('sums the totals from the sorted rows', async () => {
    const report = await getDepreciationReport(makeInjector(records, categories), FILTERS);

    const computers = report.categories[0];
    expect(computers.summary.reportYearDelta).toBe(
      computers.records.reduce((sum, record) => sum + record.reportYearDelta, 0),
    );
    expect(report.summary.reportYearDelta).toBe(
      report.categories.reduce((sum, group) => sum + group.summary.reportYearDelta, 0),
    );
  });
});

describe('getDepreciationReport with rates stored at four decimals', () => {
  it('computes the same report as with the two-decimal values the column held before', async () => {
    const stored = (decimals: number) =>
      categories.map(category => ({
        ...category,
        percentage: Number(category.percentage).toFixed(decimals),
      }));
    expect(stored(4).map(category => category.percentage)).toEqual([
      '12.5000',
      '0.0000',
      '33.0000',
      '12.5000',
    ]);

    const before = await getDepreciationReport(makeInjector(records, stored(2)), FILTERS);
    const after = await getDepreciationReport(makeInjector(records, stored(4)), FILTERS);

    const withoutStoredRate = (report: typeof before) => ({
      ...report,
      categories: report.categories.map(group => ({
        ...group,
        category: { ...group.category, percentage: Number(group.category.percentage) },
      })),
    });
    expect(withoutStoredRate(after)).toEqual(withoutStoredRate(before));
    // the 0% category is still left off as not depreciated
    expect(after.categories.map(group => group.category.id)).not.toContain('category-trademarks');
  });
});

describe('getRoundedDepreciationReport', () => {
  it('is the report rounded by roundDepreciationReport', async () => {
    const raw = await getDepreciationReport(makeInjector(records, categories), FILTERS);
    const rounded = await getRoundedDepreciationReport(makeInjector(records, categories), FILTERS);

    expect(rounded).toEqual(roundDepreciationReport(raw));
    // Each row's cost is already whole shekels (calculateAssetYear rounds it): 333.33, 777.77,
    // 1000.1, 0.2 and 0.1 become 333 + 778 + 1000 + 0 + 0, so the total is the sum of the rows as
    // shown, not round(2111.5)
    expect(raw.categories[0].records.map(record => record.reportYearDelta)).toEqual([
      333, 778, 1000, 0, 0,
    ]);
    expect(rounded.categories[0].summary.reportYearDelta).toBe(2111);
  });
});

describe('getDepreciationReport owner scoping', () => {
  const SECOND_BUSINESS_ID = 'second-business';

  /** An asset of another business the user is a member of, which row-level security lets through */
  function secondBusinessAsset(id: string, category: string, amount: number) {
    return {
      ...asset(id, category, amount, '2023-03-01', '2023-03-01'),
      charge_id: `charge-of-${id}`,
      owner_id: SECOND_BUSINESS_ID,
    };
  }

  const secondBusinessRecords = [
    secondBusinessAsset('second-computer', 'category-computers', 4000),
    secondBusinessAsset('second-furniture', 'category-furniture', 8000),
  ];

  it("keeps only the admin context owner's assets in the rows and totals", async () => {
    const chargeLoads: string[] = [];
    const base = makeInjector([...records, ...secondBusinessRecords], categories);
    const injector = {
      get: (token: unknown) =>
        token === ChargesProvider
          ? {
              getChargeByIdLoader: {
                load: async (id: string) => {
                  chargeLoads.push(id);
                  return { id, user_description: null };
                },
              },
            }
          : base.get(token as never),
    } as unknown as Injector;

    const mixed = await getDepreciationReport(injector, FILTERS);
    const ownerOnly = await getDepreciationReport(makeInjector(records, categories), FILTERS);

    const rowIds = mixed.categories.flatMap(group => group.records.map(record => record.id));
    expect(rowIds).not.toContain('second-computer');
    expect(rowIds).not.toContain('second-furniture');
    // the same rows and totals as a report of the owner's assets alone
    expect(mixed).toEqual(ownerOnly);
    // the other business's charges are not even loaded
    expect(chargeLoads).not.toContain('charge-of-second-computer');
    expect(chargeLoads).not.toContain('charge-of-second-furniture');
  });

  it('keeps the other business off even when the filter names it', async () => {
    const report = await getDepreciationReport(
      makeInjector(secondBusinessRecords, categories),
      { year: 2023, financialEntityId: SECOND_BUSINESS_ID },
    );

    expect(report.categories.flatMap(group => group.records)).toEqual([]);
    expect(report.summary.totalDepreciableCosts).toBe(0);
  });
});

describe('getDepreciationReport filters', () => {
  const injector = makeInjector([], categories);

  it('rejects missing filters and a missing or out-of-range year', async () => {
    await expect(getDepreciationReport(injector, null)).rejects.toThrow('No filters provided');
    await expect(getDepreciationReport(injector, { year: 0 })).rejects.toThrow(
      'Year filter is required',
    );
    await expect(getDepreciationReport(injector, { year: 1999 })).rejects.toThrow(
      'Invalid year provided',
    );
    await expect(
      getDepreciationReport(injector, { year: currentTenantYear() + 6 }),
    ).rejects.toThrow('Invalid year provided');
  });

  it('accepts 2000 up to five years ahead, and defaults the entity to the admin context owner', async () => {
    await expect(getDepreciationReport(injector, { year: 2000 })).resolves.toMatchObject({
      id: `${OWNER_ID}-2000`,
    });
    const ahead = currentTenantYear() + 5;
    await expect(
      getDepreciationReport(injector, { year: ahead, financialEntityId: 'other-entity' }),
    ).resolves.toMatchObject({ id: `other-entity-${ahead}` });
  });

  it('carries the admin context owner, whatever entity the filter names', async () => {
    await expect(getDepreciationReport(injector, { year: 2020 })).resolves.toMatchObject({
      ownerId: OWNER_ID,
    });
    await expect(
      getDepreciationReport(injector, { year: 2020, financialEntityId: 'other-entity' }),
    ).resolves.toMatchObject({ id: 'other-entity-2020', ownerId: OWNER_ID });
  });
});
