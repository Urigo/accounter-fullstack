import type { GraphQLResolveInfo } from 'graphql';
import type { Injector } from 'graphql-modules';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Currency } from '../../../../../../shared/enums.js';
import type { LedgerRecordsProto } from '../../../../../../shared/types/index.js';
import { AdminContextProvider } from '../../../../../admin-context/providers/admin-context.provider.js';
import { FinancialEntitiesProvider } from '../../../../../financial-entities/providers/financial-entities.provider.js';
import {
  calculateYearTax,
  FOREIGN_TAX_CREDIT_REFERENCE,
  type TaxBasket,
} from '../../../../../reports/helpers/tax.helper.js';
import { unbookedLossesWarnings } from '../../../../../reports/helpers/unbooked-losses.helper.js';
import {
  DEFAULT_LEDGER_RECORDS_LIMIT,
  LedgerProvider,
} from '../../../../providers/ledger.provider.js';
import {
  DEFERRED_TAX_BASKET_REFERENCES,
  generateLedgerRecordsForTaxExpenses,
  sumEntityDebitBalance,
} from '../tax-expenses-ledger-generation.resolver.js';
import { EMPTY_CLASSIFICATION_TIMELINE } from '../../../../../financial-entities/helpers/classification-history.helper.js';
import { ClassificationHistoryProvider } from '../../../../../financial-entities/providers/classification-history.provider.js';

vi.mock('../../../../helpers/misc-expenses-ledger.helper.js', () => ({
  generateMiscExpensesLedger: vi.fn(async () => []),
}));
vi.mock('../../../../helpers/ledgrer-storage.helper.js', () => ({
  storeInitialGeneratedRecords: vi.fn(async () => undefined),
}));
vi.mock('../../../../../reports/helpers/unbooked-losses.helper.js', () => ({
  unbookedLossesWarnings: vi.fn(async () => []),
}));
vi.mock('../../../../../reports/helpers/tax.helper.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../../reports/helpers/tax.helper.js')>()),
  calculateYearTax: vi.fn(),
}));

/* The year-end tax expenses charge's generator, over mocked providers. Made-up values. */

const OWNER = 'owner';
const TAX_BUSINESS = 'tax-business';
const TAX_EXPENSES = 'tc-tax-expenses';
const DEFERRED_ASSET = 'tc-deferred-tax-asset';
const DEFERRED_EXPENSES = 'tc-deferred-tax-expenses';
const DIVIDEND_WITHHOLDING = 'tc-foreign-dividend-withholding';
const BOND_WITHHOLDING = 'tc-foreign-bond-withholding';

const charge = {
  id: 'charge',
  owner_id: OWNER,
  user_description: 'Tax expenses for 2024',
} as never;

type AssetRecord = Parameters<typeof sumEntityDebitBalance>[0][number] & {
  reference1?: string | null;
};
type BasketTax = Pick<TaxBasket, 'basket' | 'tax' | 'lossTax'> &
  Partial<Pick<TaxBasket, 'capitalGainTax' | 'income' | 'rate'>>;

const assetRecord = (debit: number, credit: number, reference1?: string): AssetRecord => ({
  reference1,
  debit_entity1: debit ? DEFERRED_ASSET : DEFERRED_EXPENSES,
  debit_local_amount1: String(debit || credit),
  debit_entity2: null,
  debit_local_amount2: null,
  credit_entity1: credit ? DEFERRED_ASSET : DEFERRED_EXPENSES,
  credit_local_amount1: String(debit || credit),
  credit_entity2: null,
  credit_local_amount2: null,
});

/** The baskets of a year with one rate: its tax, or the tax its loss will save when negative */
const oneRate = (annualTaxExpenseAmount: number): BasketTax[] => [
  {
    basket: 'ALL',
    tax: Math.max(0, annualTaxExpenseAmount),
    lossTax: Math.max(0, -annualTaxExpenseAmount),
  },
];

async function generate({
  annualTaxExpenseAmount = 0,
  taxBaskets = oneRate(annualTaxExpenseAmount),
  deferredCategories = true,
  assetRecords = [],
  sortCodes = {},
  foreignTaxCreditByTaxCategory,
  donations = 0,
  reportedCredit = 0,
}: {
  /** The year's donations, credited at 23% */
  donations?: number;
  /** The credit for them on the tax report, which knows of no carried loss */
  reportedCredit?: number;
  /** The year's foreign tax credit, by the withholding tax category it is booked on */
  foreignTaxCreditByTaxCategory?: { taxCategoryId: string; amount: number }[];
  /** The tax of a year with one rate; negative in a loss year */
  annualTaxExpenseAmount?: number;
  /** The baskets of a year with two rates */
  taxBaskets?: BasketTax[];
  deferredCategories?: boolean | 'asset-only';
  assetRecords?: AssetRecord[];
  sortCodes?: Record<string, number>;
}) {
  vi.mocked(calculateYearTax).mockResolvedValue({
    taxBaskets,
    currentTaxExpense: taxBaskets.reduce((total, { tax }) => total + tax, 0),
    foreignTaxCreditByTaxCategory,
    donations: { amount: donations, records: [] },
    donationsTaxCredit: { credit: reportedCredit },
    specialTaxRate: 0.23,
  } as never);
  const getLedgerRecordsByFilters = vi.fn(async () => assetRecords);
  const providers = new Map<unknown, unknown>([
    // no classification was ever changed from a tax year on
    [ClassificationHistoryProvider, { getTimeline: async () => EMPTY_CLASSIFICATION_TIMELINE }],
    [
      AdminContextProvider,
      {
        // the settings of the charge's business, never the session's active one
        getVerifiedAdminContext: async () => {
          throw new Error('the tax expenses charge must not read the session admin context');
        },
        adminContextByOwnerIdLoader: {
          load: async (ownerId: string) =>
            ownerId === OWNER
              ? {
                  ownerId: OWNER,
                  defaultLocalCurrency: Currency.Ils,
                  authorities: {
                    taxBusinessId: TAX_BUSINESS,
                    taxExpensesTaxCategoryId: TAX_EXPENSES,
                    deferredTaxAssetTaxCategoryId: deferredCategories ? DEFERRED_ASSET : null,
                    deferredTaxExpensesTaxCategoryId:
                      deferredCategories === true ? DEFERRED_EXPENSES : null,
                  },
                }
              : null,
        },
      },
    ],
    [LedgerProvider, { getLedgerRecordsByDates: async () => [], getLedgerRecordsByFilters }],
    [
      FinancialEntitiesProvider,
      {
        getAllFinancialEntities: async () =>
          Object.entries(sortCodes).map(([id, sort_code]) => ({ id, sort_code })),
      },
    ],
  ]);
  const injector = { get: (token: unknown) => providers.get(token) } as unknown as Injector;
  const result = (await generateLedgerRecordsForTaxExpenses(
    charge,
    { insertLedgerRecordsIfNotExists: false },
    { injector } as never,
    {} as GraphQLResolveInfo,
  )) as LedgerRecordsProto;
  return { result, getLedgerRecordsByFilters };
}

const sides = (result: LedgerRecordsProto) =>
  result.records.map(record => ({
    debit: record.debit_entity1,
    credit: record.credit_entity1,
    amount: Number(record.debit_local_amount1),
    balanced: record.debit_local_amount1 === record.credit_local_amount1,
    date: record.invoice_date,
  }));

/** The records as [debit, credit, amount, basket reference] */
const tagged = (result: LedgerRecordsProto) =>
  result.records.map(record => [
    record.debit_entity1,
    record.credit_entity1,
    Number(record.debit_local_amount1),
    record.reference1,
  ]);

describe('generateLedgerRecordsForTaxExpenses', () => {
  beforeEach(() => {
    vi.mocked(calculateYearTax).mockReset();
  });

  it('creates a deferred tax asset in a tax loss year', async () => {
    const { result, getLedgerRecordsByFilters } = await generate({
      annualTaxExpenseAmount: -120_000,
    });

    expect(result.errors).toEqual([]);
    expect(result.missingAdminContextTaxCategories).toEqual([]);
    expect(getLedgerRecordsByFilters).not.toHaveBeenCalled();
    // the tax of the charge's business, with that business's settings
    expect(calculateYearTax).toHaveBeenCalledWith(
      expect.anything(),
      2024,
      expect.any(Map),
      undefined,
      expect.objectContaining({ ownerId: OWNER }),
    );
    expect(sides(result)).toEqual([
      {
        debit: DEFERRED_ASSET,
        credit: DEFERRED_EXPENSES,
        amount: 120_000,
        balanced: true,
        date: '2024-12-31',
      },
    ]);
  });

  it('fails a tax loss year with no deferred tax categories, naming the settings', async () => {
    const { result } = await generate({
      annualTaxExpenseAmount: -120_000,
      deferredCategories: false,
    });

    expect(result.records).toEqual([]);
    expect(result.errors).toEqual([
      expect.stringContaining('deferredTaxAssetTaxCategory and deferredTaxExpensesTaxCategory'),
    ]);
    expect(result.missingAdminContextTaxCategories).toEqual(['DEFERRED_TAX_ASSET', 'DEFERRED_TAX_EXPENSES']);
  });

  it('uses the carried asset in a profitable year, lowering the current tax', async () => {
    const { result, getLedgerRecordsByFilters } = await generate({
      annualTaxExpenseAmount: 143_000,
      // created 120,000 in one loss year, 20,000 already used, 10,000 created in another
      assetRecords: [assetRecord(120_000, 0), assetRecord(0, 20_000), assetRecord(10_000, 0)],
    });

    expect(getLedgerRecordsByFilters).toHaveBeenCalledWith({
      ownerIds: [OWNER],
      financialEntityIds: [DEFERRED_ASSET],
      toInvoiceDate: '2023-12-31',
      limit: DEFAULT_LEDGER_RECORDS_LIMIT,
    });
    expect(result.errors).toEqual([]);
    expect(sides(result)).toEqual([
      { debit: TAX_EXPENSES, credit: TAX_BUSINESS, amount: 33_000, balanced: true, date: '2024-12-31' },
      {
        debit: DEFERRED_EXPENSES,
        credit: DEFERRED_ASSET,
        amount: 110_000,
        balanced: true,
        date: '2024-12-31',
      },
    ]);
  });

  it('warns of losses it does not use, and books the same tax', async () => {
    vi.mocked(unbookedLossesWarnings).mockClear().mockResolvedValueOnce(['A loss is not booked']);
    const { result } = await generate({
      annualTaxExpenseAmount: 50_000,
      assetRecords: [assetRecord(20_000, 0)],
    });

    expect(unbookedLossesWarnings).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ ownerId: OWNER, year: 2024, savedByAsset: 20_000 }),
    );
    expect(result.warnings).toEqual(['A loss is not booked']);
    expect(result.errors).toEqual([]);
    expect(sides(result).map(({ amount }) => amount)).toEqual([30_000, 20_000]);
  });

  it('compares the losses also when the asset covers the whole tax, and not in a loss year', async () => {
    vi.mocked(unbookedLossesWarnings).mockClear();
    await generate({ annualTaxExpenseAmount: -50_000 });
    expect(unbookedLossesWarnings).not.toHaveBeenCalled();
    await generate({ annualTaxExpenseAmount: 50_000, assetRecords: [assetRecord(60_000, 0)] });
    expect(unbookedLossesWarnings).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ savedByAsset: 50_000 }),
    );
  });

  it('books the tax also when the losses cannot be compared, and says so', async () => {
    vi.mocked(unbookedLossesWarnings).mockRejectedValueOnce(new Error('no comparison'));
    const { result } = await generate({ annualTaxExpenseAmount: 50_000 });
    expect(sides(result).map(({ amount }) => amount)).toEqual([50_000]);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([
      'It could not be checked whether this charge uses the same losses of earlier years as the tax report of 2024: compare the tax of the two',
    ]);
  });

  it('uses the carried asset only up to the tax of the year', async () => {
    const { result } = await generate({
      annualTaxExpenseAmount: 50_000,
      assetRecords: [assetRecord(120_000, 0)],
    });

    expect(sides(result)).toEqual([
      {
        debit: DEFERRED_EXPENSES,
        credit: DEFERRED_ASSET,
        amount: 50_000,
        balanced: true,
        date: '2024-12-31',
      },
    ]);
  });

  it('books current tax as before when no deferred tax categories are set', async () => {
    const { result, getLedgerRecordsByFilters } = await generate({
      annualTaxExpenseAmount: 143_000,
      deferredCategories: false,
    });

    expect(getLedgerRecordsByFilters).not.toHaveBeenCalled();
    expect(result.errors).toEqual([]);
    expect(sides(result)).toEqual([
      {
        debit: TAX_EXPENSES,
        credit: TAX_BUSINESS,
        amount: 143_000,
        balanced: true,
        date: '2024-12-31',
      },
    ]);
  });

  it('books the whole tax as current tax when the asset cannot be used, with an error', async () => {
    const { result } = await generate({
      annualTaxExpenseAmount: 143_000,
      deferredCategories: 'asset-only',
      assetRecords: [assetRecord(120_000, 0)],
    });

    expect(sides(result).map(side => [side.debit, side.amount])).toEqual([[TAX_EXPENSES, 143_000]]);
    expect(result.errors).toEqual([expect.stringContaining('deferredTaxExpensesTaxCategory')]);
    expect(result.missingAdminContextTaxCategories).toEqual(['DEFERRED_TAX_EXPENSES']);
  });
});

describe('generateLedgerRecordsForTaxExpenses with donations', () => {
  const profit: BasketTax[] = [
    { basket: 'ALL', income: 100_000, rate: 0.23, tax: 23_000, lossTax: 0 },
  ];
  const booked = (result: LedgerRecordsProto) =>
    sides(result).map(({ debit, credit, amount }) => [debit, credit, amount]);

  it('books the tax after the credit for donations', async () => {
    const { result } = await generate({
 taxBaskets: profit,
 donations: 10_000,
 reportedCredit: 2300,
 });
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(booked(result)).toEqual([[TAX_EXPENSES, TAX_BUSINESS, 20_700]]);
  });

  it('measures the ceiling on the income a carried loss leaves', async () => {
    // 11,500 of the tax is covered by a carried loss, so 50,000 of income is left: 15,000 credited
    const { result } = await generate({
      taxBaskets: profit,
      donations: 20_000,
      reportedCredit: 4600,
      assetRecords: [assetRecord(11_500, 0)],
    });
    expect(booked(result)).toEqual([
      [TAX_EXPENSES, TAX_BUSINESS, 11_500 - 3450],
      [DEFERRED_EXPENSES, DEFERRED_ASSET, 11_500],
    ]);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([
      expect.stringContaining('a tax credit of 4600 for donations, and 3450 of it is booked'),
    ]);
  });

  it('credits no donations when a carried loss covers the whole tax', async () => {
    const { result } = await generate({
      taxBaskets: profit,
      donations: 10_000,
      reportedCredit: 2300,
      assetRecords: [assetRecord(50_000, 0)],
    });
    // a warning, never an error: an error would stop locking the ledger
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([expect.stringContaining('2300 for donations, and 0 of it')]);
    expect(booked(result)).toEqual([[DEFERRED_EXPENSES, DEFERRED_ASSET, 23_000]]);
  });

  it('credits donations only against the tax the foreign tax credit leaves', async () => {
    const { result } = await generate({
      taxBaskets: profit,
      donations: 10_000,
      foreignTaxCreditByTaxCategory: [{ taxCategoryId: DIVIDEND_WITHHOLDING, amount: 22_000 }],
    });
    expect(booked(result)).toEqual([
      [TAX_EXPENSES, TAX_BUSINESS, 22_000],
      [TAX_BUSINESS, DIVIDEND_WITHHOLDING, 22_000],
    ]);
  });
});

describe('generateLedgerRecordsForTaxExpenses, edge cases', () => {
  it('fails a tax loss year with only the asset category set, naming only the other', async () => {
    const { result } = await generate({
      annualTaxExpenseAmount: -120_000,
      deferredCategories: 'asset-only',
    });

    expect(result.records).toEqual([]);
    expect(result.errors[0]).not.toContain('deferredTaxAssetTaxCategory');
    expect(result.errors).toEqual([expect.stringContaining('deferredTaxExpensesTaxCategory')]);
    expect(result.missingAdminContextTaxCategories).toEqual(['DEFERRED_TAX_EXPENSES']);
  });

  it('books no deferred tax when the deferred tax expenses are on another sort code', async () => {
    const { result } = await generate({
      annualTaxExpenseAmount: -120_000,
      sortCodes: { [TAX_EXPENSES]: 999, [DEFERRED_EXPENSES]: 990, [DEFERRED_ASSET]: 140 },
    });

    expect(result.records).toEqual([]);
    expect(result.errors).toEqual([expect.stringContaining('sort code 990, not on 999')]);
    expect(result.missingAdminContextTaxCategories).toEqual(['DEFERRED_TAX_EXPENSES']);
  });

  it('books deferred tax when the deferred tax expenses share the tax expenses sort code', async () => {
    const { result } = await generate({
      annualTaxExpenseAmount: -120_000,
      sortCodes: { [TAX_EXPENSES]: 999, [DEFERRED_EXPENSES]: 999, [DEFERRED_ASSET]: 140 },
    });

    expect(result.errors).toEqual([]);
    expect(sides(result).map(side => [side.debit, side.amount])).toEqual([
      [DEFERRED_ASSET, 120_000],
    ]);
  });

  it('leaves no residue entry once the asset is fully used', async () => {
    // 0.1 + 0.2 - 0.3 is not exactly zero in floating point
    const { result } = await generate({
      annualTaxExpenseAmount: 1000,
      assetRecords: [assetRecord(0.1, 0), assetRecord(0.2, 0), assetRecord(0, 0.3)],
    });

    expect(result.errors).toEqual([]);
    expect(sides(result).map(side => [side.debit, side.amount])).toEqual([[TAX_EXPENSES, 1000]]);
  });

  it('books current tax alone when no asset is carried in', async () => {
    const { result } = await generate({ annualTaxExpenseAmount: 143_000 });

    expect(result.errors).toEqual([]);
    expect(sides(result).map(side => [side.debit, side.amount])).toEqual([
      [TAX_EXPENSES, 143_000],
    ]);
  });

  it('books nothing in a year of exactly zero tax', async () => {
    const { result, getLedgerRecordsByFilters } = await generate({ annualTaxExpenseAmount: 0 });

    expect(getLedgerRecordsByFilters).not.toHaveBeenCalled();
    expect(result.records).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it('fails rather than read a truncated asset balance', async () => {
    const { result } = await generate({
      annualTaxExpenseAmount: 143_000,
      assetRecords: Array.from({ length: DEFAULT_LEDGER_RECORDS_LIMIT }, () =>
        assetRecord(1, 0),
      ),
    });

    expect(result).toMatchObject({
      __typename: 'CommonError',
      message: expect.stringContaining('cannot be read whole'),
    });
  });
});

describe('generateLedgerRecordsForTaxExpenses, with two tax rates', () => {
  const { PREFERRED_RATE, REGULAR_RATE } = DEFERRED_TAX_BASKET_REFERENCES;

  it('books the tax of one basket and the asset of the other in the same year', async () => {
    const { result } = await generate({
      taxBaskets: [
        { basket: 'PREFERRED_RATE', tax: 0, lossTax: 7500 },
        { basket: 'REGULAR_RATE', tax: 69_000, lossTax: 0 },
      ],
    });

    expect(result.errors).toEqual([]);
    expect(tagged(result)).toEqual([
      [TAX_EXPENSES, TAX_BUSINESS, 69_000, null],
      [DEFERRED_ASSET, DEFERRED_EXPENSES, 7500, PREFERRED_RATE],
    ]);
  });

  it('books an asset per basket when both are in a loss', async () => {
    const { result } = await generate({
      taxBaskets: [
        { basket: 'PREFERRED_RATE', tax: 0, lossTax: 7500 },
        { basket: 'REGULAR_RATE', tax: 0, lossTax: 23_000 },
      ],
    });

    expect(tagged(result)).toEqual([
      [DEFERRED_ASSET, DEFERRED_EXPENSES, 7500, PREFERRED_RATE],
      [DEFERRED_ASSET, DEFERRED_EXPENSES, 23_000, REGULAR_RATE],
    ]);
  });

  it("uses a basket's carried asset against its own tax only", async () => {
    const { result } = await generate({
      taxBaskets: [
        { basket: 'PREFERRED_RATE', tax: 22_500, lossTax: 0 },
        { basket: 'REGULAR_RATE', tax: 0, lossTax: 0 },
      ],
      // the loss was of the regular rate income: the preferred rate tax cannot use it
      assetRecords: [assetRecord(23_000, 0, REGULAR_RATE)],
    });

    expect(result.errors).toEqual([]);
    expect(tagged(result)).toEqual([[TAX_EXPENSES, TAX_BUSINESS, 22_500, null]]);
  });

  it("uses each basket's asset, and the asset booked before baskets, up to its tax", async () => {
    const { result } = await generate({
      taxBaskets: [
        { basket: 'PREFERRED_RATE', tax: 22_500, lossTax: 0 },
        { basket: 'REGULAR_RATE', tax: 46_000, lossTax: 0 },
      ],
      assetRecords: [
        assetRecord(7500, 0, PREFERRED_RATE),
        assetRecord(30_000, 0, REGULAR_RATE),
        assetRecord(0, 7000, REGULAR_RATE),
        assetRecord(10_000, 0),
      ],
    });

    expect(result.errors).toEqual([]);
    // preferred: its own 7,500 and the 10,000 booked before baskets; regular: its own 23,000
    expect(tagged(result)).toEqual([
      [TAX_EXPENSES, TAX_BUSINESS, 28_000, null],
      [DEFERRED_EXPENSES, DEFERRED_ASSET, 7500, PREFERRED_RATE],
      [DEFERRED_EXPENSES, DEFERRED_ASSET, 10_000, null],
      [DEFERRED_EXPENSES, DEFERRED_ASSET, 23_000, REGULAR_RATE],
    ]);
  });

  it('uses the assets of every basket in a year with one rate', async () => {
    const { result } = await generate({
      annualTaxExpenseAmount: 50_000,
      assetRecords: [assetRecord(7500, 0, PREFERRED_RATE), assetRecord(23_000, 0, REGULAR_RATE)],
    });

    expect(tagged(result)).toEqual([
      [TAX_EXPENSES, TAX_BUSINESS, 19_500, null],
      [DEFERRED_EXPENSES, DEFERRED_ASSET, 7500, PREFERRED_RATE],
      [DEFERRED_EXPENSES, DEFERRED_ASSET, 23_000, REGULAR_RATE],
    ]);
  });

  it('raises no error over a carried asset the year cannot use', async () => {
    const { result } = await generate({
      taxBaskets: [
        { basket: 'PREFERRED_RATE', tax: 22_500, lossTax: 0 },
        { basket: 'REGULAR_RATE', tax: 0, lossTax: 0 },
      ],
      deferredCategories: 'asset-only',
      assetRecords: [assetRecord(23_000, 0, REGULAR_RATE)],
    });

    expect(result.errors).toEqual([]);
    expect(tagged(result)).toEqual([[TAX_EXPENSES, TAX_BUSINESS, 22_500, null]]);
  });
});

describe('generateLedgerRecordsForTaxExpenses, with a securities capital loss', () => {
  const { CAPITAL, REGULAR_RATE } = DEFERRED_TAX_BASKET_REFERENCES;

  it('books the asset of a carried capital loss next to the tax of the year', async () => {
    const { result } = await generate({
      taxBaskets: [
        { basket: 'ALL', tax: 92, lossTax: 0 },
        { basket: 'CAPITAL', tax: 0, lossTax: 632.5 },
      ],
    });

    expect(result.errors).toEqual([]);
    expect(tagged(result)).toEqual([
      [TAX_EXPENSES, TAX_BUSINESS, 92, null],
      [DEFERRED_ASSET, DEFERRED_EXPENSES, 632.5, CAPITAL],
    ]);
  });

  it('uses a carried capital loss against the tax on a capital gain only', async () => {
    const { result } = await generate({
      taxBaskets: [
        { basket: 'PREFERRED_RATE', tax: 75, lossTax: 0 },
        { basket: 'REGULAR_RATE', tax: 230, capitalGainTax: 138, lossTax: 0 },
      ],
      assetRecords: [assetRecord(632.5, 0, CAPITAL), assetRecord(50, 0, REGULAR_RATE)],
    });

    expect(result.errors).toEqual([]);
    expect(tagged(result)).toEqual([
      [TAX_EXPENSES, TAX_BUSINESS, 117, null],
      [DEFERRED_EXPENSES, DEFERRED_ASSET, 138, CAPITAL],
      [DEFERRED_EXPENSES, DEFERRED_ASSET, 50, REGULAR_RATE],
    ]);
  });

  it('leaves a carried capital loss unused in a year with no capital gain', async () => {
    const { result } = await generate({
      annualTaxExpenseAmount: 230,
      assetRecords: [assetRecord(632.5, 0, CAPITAL)],
    });

    expect(result.errors).toEqual([]);
    expect(tagged(result)).toEqual([[TAX_EXPENSES, TAX_BUSINESS, 230, null]]);
  });

  it('moves the foreign tax credit from the withholding categories to the tax authority', async () => {
    const { result } = await generate({
      annualTaxExpenseAmount: 1000,
      foreignTaxCreditByTaxCategory: [
        { taxCategoryId: DIVIDEND_WITHHOLDING, amount: 120.5 },
        { taxCategoryId: BOND_WITHHOLDING, amount: 30 },
      ],
    });

    expect(result.errors).toEqual([]);
    // the tax expense stays whole; the authority is left owed 1000 - 150.5
    expect(tagged(result)).toEqual([
      [TAX_EXPENSES, TAX_BUSINESS, 1000, null],
      [TAX_BUSINESS, DIVIDEND_WITHHOLDING, 120.5, FOREIGN_TAX_CREDIT_REFERENCE],
      [TAX_BUSINESS, BOND_WITHHOLDING, 30, FOREIGN_TAX_CREDIT_REFERENCE],
    ]);
    expect(sides(result).every(({ balanced, date }) => balanced && date === '2024-12-31')).toBe(
      true,
    );
  });

  it('credits no more foreign tax than the current tax a carried loss leaves', async () => {
    const { result } = await generate({
      annualTaxExpenseAmount: 1000,
      assetRecords: [assetRecord(900, 0)],
      foreignTaxCreditByTaxCategory: [
        { taxCategoryId: DIVIDEND_WITHHOLDING, amount: 80 },
        { taxCategoryId: BOND_WITHHOLDING, amount: 30 },
      ],
    });

    expect(tagged(result)).toEqual([
      [TAX_EXPENSES, TAX_BUSINESS, 100, null],
      [TAX_BUSINESS, DIVIDEND_WITHHOLDING, 80, FOREIGN_TAX_CREDIT_REFERENCE],
      [TAX_BUSINESS, BOND_WITHHOLDING, 20, FOREIGN_TAX_CREDIT_REFERENCE],
      [DEFERRED_EXPENSES, DEFERRED_ASSET, 900, null],
    ]);
  });

  it('books no foreign tax credit in a year with no current tax', async () => {
    const { result } = await generate({
      annualTaxExpenseAmount: -500,
      foreignTaxCreditByTaxCategory: [{ taxCategoryId: DIVIDEND_WITHHOLDING, amount: 80 }],
    });

    expect(tagged(result)).toEqual([[DEFERRED_ASSET, DEFERRED_EXPENSES, 500, null]]);
  });
});

describe('sumEntityDebitBalance', () => {
  it('nets the debits and credits of the entity across all four slots', () => {
    const record: AssetRecord = {
      debit_entity1: DEFERRED_ASSET,
      debit_local_amount1: '100',
      debit_entity2: DEFERRED_ASSET,
      debit_local_amount2: '50',
      credit_entity1: DEFERRED_ASSET,
      credit_local_amount1: '30',
      credit_entity2: 'other',
      credit_local_amount2: '120',
    };
    expect(sumEntityDebitBalance([record], DEFERRED_ASSET)).toBe(120);
    expect(sumEntityDebitBalance([record], 'other')).toBe(-120);
  });
});
