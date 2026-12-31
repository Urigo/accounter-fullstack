import { describe, expect, it } from 'vitest';
import type { Form1344Amounts } from '../../../report-1344/domain/form-1344.js';
import {
  applyCarriedLosses,
  carriedLossesWarnings,
  rollCarriedLosses,
  taxAfterCarriedLosses,
  typedOpeningLosses,
  type LossesByBasket,
} from '../carried-losses.helper.js';
import { computeCurrentTax, computeDeferredTax } from '../tax.helper.js';

/* Carried tax losses, on made-up figures. */

/** The baskets of a year: its income at the year's rate and the income at the regular 23% */
const basketsOf = (income: number, regular = 0, { rate = 0.23, capitalResult = 0 } = {}) =>
  computeCurrentTax({
    taxableIncomeAmount: income,
    taxRate: rate,
    specialTaxableIncomeAmount: regular + capitalResult,
    specialTaxRate: 0.23,
    capitalResultAmount: capitalResult,
  }).taxBaskets;
const TWO_RATES = { rate: 0.12 };

/** [opening, used, added, closing] by basket */
const balances = ({ losses }: ReturnType<typeof applyCarriedLosses>) =>
  Object.fromEntries(
    losses.map(({ basket, opening, used, added, closing }) => [
      basket,
      [opening, used, added, closing],
    ]),
  );

describe('applyCarriedLosses', () => {
  it('offsets a carried loss up to the income', () => {
    const part = applyCarriedLosses(basketsOf(40_000), { ALL: 100_000 });
    expect(balances(part)).toEqual({ ALL: [100_000, 40_000, 0, 60_000] });
    expect(part).toMatchObject({ taxSaved: 9200, incomeOffset: 40_000 });

    const whole = applyCarriedLosses(basketsOf(150_000), { ALL: 100_000 });
    expect(balances(whole)).toEqual({ ALL: [100_000, 100_000, 0, 0] });
    expect(whole.taxSaved).toBe(23_000);
  });

  it('adds the loss of the year to what is carried', () => {
    const result = applyCarriedLosses(basketsOf(-30_000.555), { ALL: 100_000 });
    expect(balances(result)).toEqual({ ALL: [100_000, 0, 30_000.56, 130_000.56] });
    expect(result.taxSaved).toBe(0);
  });

  it('has no rows without losses', () => {
    expect(applyCarriedLosses(basketsOf(50_000), {})).toEqual({
      losses: [],
      taxSaved: 0,
      incomeOffset: 0,
      usedAtAnotherRate: false,
      usedFrom: [],
    });
  });

  it('keeps the losses of the two rates apart', () => {
    const preferred = applyCarriedLosses(basketsOf(0, 40_000, TWO_RATES), {
      PREFERRED_RATE: 100_000,
    });
    expect(balances(preferred)).toEqual({ PREFERRED_RATE: [100_000, 0, 0, 100_000] });
    const regular = applyCarriedLosses(basketsOf(40_000, 0, TWO_RATES), { REGULAR_RATE: 100_000 });
    expect(balances(regular)).toEqual({ REGULAR_RATE: [100_000, 0, 0, 100_000] });
    // nor is this year's loss at one rate used against its income at the other
    const mixed = applyCarriedLosses(basketsOf(-20_000, 40_000, TWO_RATES), {
      PREFERRED_RATE: 5000,
    });
    expect(balances(mixed)).toEqual({ PREFERRED_RATE: [5000, 0, 20_000, 25_000] });
    expect(mixed.taxSaved).toBe(0);
  });

  it('saves the tax of the rate each loss is used at', () => {
    const result = applyCarriedLosses(basketsOf(10_000, 10_000, TWO_RATES), {
      PREFERRED_RATE: 4000,
      REGULAR_RATE: 3000,
    });
    expect(result).toMatchObject({ taxSaved: 480 + 690, incomeOffset: 7000 });
  });

  it('uses a loss of a year with one rate against the income at both', () => {
    const result = applyCarriedLosses(basketsOf(10_000, 10_000, TWO_RATES), { ALL: 15_000 });
    expect(balances(result)).toEqual({ ALL: [15_000, 15_000, 0, 0] });
    expect(result.taxSaved).toBe(1200 + 1150);
  });

  it('offsets a capital loss against a capital gain only', () => {
    expect(balances(applyCarriedLosses(basketsOf(50_000), { CAPITAL: 8000 }))).toEqual({
      CAPITAL: [8000, 0, 0, 8000],
    });
    const gain = basketsOf(50_000, 0, { capitalResult: 5000 });
    expect(balances(applyCarriedLosses(gain, { CAPITAL: 8000, ALL: 1000 }))).toEqual({
      ALL: [1000, 1000, 0, 0],
      CAPITAL: [8000, 5000, 0, 3000],
    });
  });

  it.each([
    ['one rate', basketsOf(70_000, 0, { capitalResult: 5000 })],
    ['two rates', basketsOf(30_000, 20_000, { ...TWO_RATES, capitalResult: 5000 })],
  ])('saves what the deferred tax asset of the ledger does: %s', (_, taxBaskets) => {
    const separate = taxBaskets.some(({ basket }) => basket === 'PREFERRED_RATE');
    const losses: LossesByBasket = separate
      ? { PREFERRED_RATE: 9000, REGULAR_RATE: 4000, CAPITAL: 3000 }
      : { ALL: 9000, CAPITAL: 3000 };
    const rateOf = (basket: string) => (basket === 'PREFERRED_RATE' ? 0.12 : 0.23);
    const asset = Object.fromEntries(
      Object.entries(losses).map(([basket, loss]) => [basket, loss * rateOf(basket)]),
    );
    const tax = taxBaskets.reduce((total, basket) => total + basket.tax, 0);
    expect(tax - applyCarriedLosses(taxBaskets, losses).taxSaved).toBeCloseTo(
      computeDeferredTax({ taxBaskets, openingDeferredTaxAsset: asset }).currentTaxExpense,
      2,
    );
  });
});

describe('rollCarriedLosses', () => {
  it('opens each year with what the one before closed with', () => {
    const years = rollCarriedLosses([
      { year: 2021, taxBaskets: basketsOf(-100_000) },
      { year: 2022, taxBaskets: basketsOf(30_000) },
      { year: 2023, taxBaskets: basketsOf(-10_000) },
      { year: 2024, taxBaskets: basketsOf(200_000) },
      { year: 2025, taxBaskets: basketsOf(5000) },
    ]);
    expect([...years.values()].map(balances)).toEqual([
      { ALL: [0, 0, 100_000, 100_000] },
      { ALL: [100_000, 30_000, 0, 70_000] },
      { ALL: [70_000, 0, 10_000, 80_000] },
      { ALL: [80_000, 80_000, 0, 0] },
      {},
    ]);
  });

  it('puts a typed opening, 0 included, in place of the computed one, of its column only', () => {
    const years = rollCarriedLosses([
      { year: 2023, taxBaskets: basketsOf(-100_000, 0, { capitalResult: -7000 }) },
      { year: 2024, taxBaskets: basketsOf(10_000), form1344: typed({ 'BUSINESS.OPENING': 0 }) },
    ]);
    const none = { opening: 0, used: 0, added: 0, closing: 0 };
    expect(years.get(2024)!.losses).toEqual([
      { ...none, basket: 'ALL', openingTyped: true },
      { ...none, basket: 'CAPITAL', opening: 7000, openingTyped: false, closing: 7000 },
    ]);
    expect(years.get(2024)!.doubts).toEqual([]);
  });

  it.each(['NO_TAX_RATE', 'TAX_FAILED'] as const)(
    'uses no computed loss after a year it cannot count, until an opening is typed: %s',
    reason => {
      const years = rollCarriedLosses([
        { year: 2021, taxBaskets: basketsOf(-100_000) },
        { year: 2022, taxBaskets: reason },
        { year: 2023, taxBaskets: basketsOf(100_000) },
        { year: 2024, taxBaskets: basketsOf(-5000) },
        { year: 2025, taxBaskets: basketsOf(100_000) },
        {
          year: 2026,
          taxBaskets: basketsOf(30_000),
          form1344: typed({ 'BUSINESS.OPENING': 50_000, 'CAPITAL.OPENING': 0 }),
        },
        { year: 2027, taxBaskets: basketsOf(100_000) },
      ]);
      const of = (year: number) => years.get(year)!;
      expect(balances(of(2022))).toEqual({ ALL: [100_000, 0, 0, 0] });
      expect(of(2023)).toMatchObject({ losses: [], taxSaved: 0, dependsOnYear: null });
      // the loss of a year after it is not carried either: what it joins is not known
      expect(balances(of(2024))).toEqual({ ALL: [0, 0, 5000, 0] });
      expect(of(2025)).toMatchObject({ losses: [], taxSaved: 0, dependsOnYear: null });
      for (const year of [2023, 2024, 2025]) {
        expect(of(year).doubts).toMatchObject([{ kind: reason, year: 2022 }]);
        expect(of(year).columnsToType).toEqual(['BUSINESS', 'CAPITAL']);
      }
      expect(of(2026)).toMatchObject({ doubts: [], columnsToType: [] });
      expect(balances(of(2026))).toMatchObject({ ALL: [50_000, 30_000, 0, 20_000] });
      expect(balances(of(2027))).toEqual({ ALL: [20_000, 20_000, 0, 0] });
    },
  );

  it('uses the losses of a typed column again, and not those of a column still empty', () => {
    const years = rollCarriedLosses([
      { year: 2021, taxBaskets: basketsOf(0, 0, { capitalResult: -900 }) },
      { year: 2022, taxBaskets: 'TAX_FAILED' },
      {
        year: 2023,
        taxBaskets: basketsOf(0),
        form1344: typed({ 'BUSINESS.OPENING': 70 }),
      },
      { year: 2024, taxBaskets: basketsOf(100, 0, { capitalResult: 20 }) },
      { year: 2025, taxBaskets: basketsOf(0), form1344: typed({ 'CAPITAL.OPENING': 900 }) },
    ]);
    expect(years.get(2024)!.columnsToType).toEqual(['CAPITAL']);
    expect(balances(years.get(2024)!)).toEqual({ ALL: [70, 70, 0, 0] });
    expect(years.get(2025)!.doubts).toEqual([]);
  });

  it('takes a technology loss typed alone as the typed business loss after such a year', () => {
    const years = rollCarriedLosses([
      { year: 2022, taxBaskets: 'TAX_FAILED' },
      {
        year: 2023,
        taxBaskets: basketsOf(0),
        form1344: typed({ 'TECHNOLOGY_ENTERPRISE.OPENING': 70 }),
      },
      { year: 2024, taxBaskets: basketsOf(100) },
      { year: 2025, taxBaskets: basketsOf(0), form1344: typed({ 'BUSINESS.OPENING': 0 }) },
    ]);
    expect(balances(years.get(2024)!)).toEqual({ ALL: [70, 70, 0, 0] });
    expect(years.get(2024)!.columnsToType).toEqual(['CAPITAL']);
    // and says so until the business column is typed
    const kinds = (year: number) => years.get(year)!.doubts.map(({ kind }) => kind);
    for (const year of [2023, 2024]) {
      expect(kinds(year)).toEqual(['TAX_FAILED', 'TYPED_WITHOUT_BUSINESS']);
    }
    expect(kinds(2025)).toEqual(['TAX_FAILED']);
  });

  it('knows where the used losses come from', () => {
    const years = rollCarriedLosses([
      { year: 2020, taxBaskets: basketsOf(-100) },
      { year: 2021, taxBaskets: basketsOf(100) },
      { year: 2022, taxBaskets: basketsOf(-100) },
      { year: 2023, taxBaskets: basketsOf(-100) },
      { year: 2024, taxBaskets: basketsOf(50) },
      { year: 2025, taxBaskets: basketsOf(50), form1344: typed({ 'BUSINESS.OPENING': 80 }) },
    ]);
    expect(years.get(2024)!.usedFrom).toEqual([
      { year: 2022, rate: 0.23 },
      { year: 2023, rate: 0.23 },
    ]);
    expect(years.get(2025)!.usedFrom).toEqual([{ year: 2025, rate: null }]);
  });

  it('knows when a loss is used at another rate than it was made at', () => {
    const used = (...years: Array<[number, number]>) =>
      rollCarriedLosses(
        years.map(([income, rate], index) => ({
          year: 2020 + index,
          taxBaskets: basketsOf(income, 0, { rate }),
        })),
      ).get(2020 + years.length - 1)!.usedAtAnotherRate;
    expect(used([-100, 0.12], [200, 0.12])).toBe(false);
    expect(used([-100, 0.12], [200, 0.16])).toBe(true);
    // the loss of a year with one rate, against the income at the preferred one
    expect(used([-100, 0.23], [200, 0.16])).toBe(true);
    // the first loss is used up, and the second is of the same rate as the income
    expect(used([-100, 0.12], [200, 0.12], [-100, 0.16], [200, 0.16])).toBe(false);
    expect(used([-100, 0.12], [-100, 0.16])).toBe(false);
  });

  it('depends on the year before while it carries a loss, then on the last year that used one', () => {
    const years = rollCarriedLosses([
      { year: 2021, taxBaskets: basketsOf(-100) },
      { year: 2022, taxBaskets: basketsOf(0) },
      { year: 2023, taxBaskets: basketsOf(100) },
      { year: 2024, taxBaskets: basketsOf(100) },
      { year: 2025, taxBaskets: basketsOf(100) },
      { year: 2026, taxBaskets: basketsOf(100), form1344: typed({ 'BUSINESS.OPENING': 5 }) },
    ]);
    expect([...years.values()].map(({ dependsOnYear }) => dependsOnYear)).toEqual([
      null,
      2021,
      2022,
      2023,
      2023,
      null,
    ]);
  });
});

const EVERY_BASKET = ['ALL', 'PREFERRED_RATE', 'REGULAR_RATE', 'CAPITAL'];

/** Cells typed on the form of a year with one rate and no technology regime */
const typed = (amounts: Form1344Amounts) => ({
  amounts,
  separateRates: false,
  technologyEnterprise: false,
});

describe('typedOpeningLosses', () => {
  const ONE_RATE = { year: 2024, separateRates: false, technologyEnterprise: false };
  const TWO = { ...ONE_RATE, separateRates: true };
  const REGIME = { ...TWO, technologyEnterprise: true };
  const TECHNOLOGY = 'TECHNOLOGY_ENTERPRISE.OPENING';
  const cells = { 'BUSINESS.OPENING': 10, [TECHNOLOGY]: 20, 'CAPITAL.OPENING': 5 };
  /** The openings, and the doubts without their year, which is always the one of the form */
  const place = (...args: Parameters<typeof typedOpeningLosses>) => {
    const { opening, doubts } = typedOpeningLosses(...args);
    return [
      opening,
      ...doubts.map(({ year, ...doubt }) => {
        expect(year).toBe(2024);
        return doubt;
      }),
    ];
  };

  it('places the columns as form 1344 offsets them', () => {
    expect(place(cells, ONE_RATE)).toEqual([
      { ALL: 30, PREFERRED_RATE: 0, REGULAR_RATE: 0, CAPITAL: 5 },
    ]);
    expect(place(cells, { ...REGIME, separateRates: false })).toEqual([
      { ALL: 10, PREFERRED_RATE: 20, REGULAR_RATE: 0, CAPITAL: 5 },
    ]);
    expect(place(cells, REGIME)).toEqual([
      { ALL: 0, PREFERRED_RATE: 20, REGULAR_RATE: 10, CAPITAL: 5 },
    ]);
  });

  it('leaves alone what was not typed', () => {
    const carried = { ALL: 1, PREFERRED_RATE: 2, REGULAR_RATE: 3, CAPITAL: 4 };
    for (const facts of [ONE_RATE, TWO, REGIME]) {
      expect(place({}, facts, carried)).toEqual([carried]);
      expect(place({ 'BUSINESS.CURRENT_YEAR': 7 }, facts, carried)).toEqual([carried]);
    }
  });

  it('keeps the computed business loss when only the technology column is typed', () => {
    const computed = { ALL: 300_000 };
    expect(place({ [TECHNOLOGY]: 0 }, ONE_RATE, computed)).toEqual([computed]);
    expect(place({ [TECHNOLOGY]: 50_000 }, ONE_RATE, computed)).toEqual([
      { ALL: 350_000 },
      { kind: 'TYPED_BESIDE_COMPUTED', baskets: ['ALL'], typed: 50_000, computed: 300_000 },
    ]);
    expect(place({ [TECHNOLOGY]: 50_000 }, ONE_RATE)).toEqual([{ ALL: 50_000 }]);
  });

  it('doubts a technology loss typed beside the computed loss of a year with one rate', () => {
    const computed = { ALL: 100_000 };
    expect(place({ [TECHNOLOGY]: 100_000 }, REGIME, computed)).toEqual([
      { ALL: 100_000, PREFERRED_RATE: 100_000 },
      { kind: 'TYPED_BESIDE_COMPUTED', baskets: ['ALL'], typed: 100_000, computed: 100_000 },
    ]);
    expect(place({ [TECHNOLOGY]: 100_000, 'BUSINESS.OPENING': 0 }, REGIME, computed)).toEqual([
      { ALL: 0, PREFERRED_RATE: 100_000, REGULAR_RATE: 0 },
    ]);
  });

  it('doubts a typed loss that nothing can use', () => {
    expect(place({ [TECHNOLOGY]: 80_000 }, TWO)).toEqual([
      {},
      { kind: 'TYPED_NOT_READ', baskets: ['PREFERRED_RATE'], typed: 80_000 },
    ]);
    expect(place({ [TECHNOLOGY]: 0 }, TWO)).toEqual([{}]);
    expect(place({ 'OTHER.OPENING': 60 }, ONE_RATE)).toEqual([
      {},
      { kind: 'TYPED_COLUMN_UNKNOWN', baskets: EVERY_BASKET, column: 'OTHER', typed: 60 },
    ]);
  });

  it('doubts a business loss that replaces what may be of another column', () => {
    expect(place({ 'BUSINESS.OPENING': 10 }, REGIME, { ALL: 900, PREFERRED_RATE: 8 })).toEqual([
      { ALL: 0, PREFERRED_RATE: 8, REGULAR_RATE: 10 },
      { kind: 'TYPED_REPLACES_COMPUTED', baskets: ['ALL'], computed: 900 },
    ]);
    expect(place({ 'BUSINESS.OPENING': 10 }, ONE_RATE, { ALL: 900, REGULAR_RATE: 70 })).toEqual([
      { ALL: 10, PREFERRED_RATE: 0, REGULAR_RATE: 0 },
      { kind: 'TYPED_REPLACES_COMPUTED', baskets: ['REGULAR_RATE'], computed: 70 },
    ]);
    expect(place({ 'BUSINESS.OPENING': 10 }, ONE_RATE, { ALL: 900 })).toHaveLength(1);
  });
});

describe('doubts settled by a typed opening', () => {
  const TWO_RATES_FACTS = { separateRates: true, technologyEnterprise: false };
  const REGIME_FACTS = { separateRates: true, technologyEnterprise: true };
  const BUSINESS_AND_CAPITAL = { 'BUSINESS.OPENING': 10, 'CAPITAL.OPENING': 0 };
  const ALL_COLUMNS = { ...BUSINESS_AND_CAPITAL, 'TECHNOLOGY_ENTERPRISE.OPENING': 0 };
  type Facts = typeof REGIME_FACTS;
  /** The years in doubt in 2024, after `first` in 2021, a failed 2022 and what is typed in 2023 */
  const doubtsAfter = (amounts: Form1344Amounts, facts: Facts, first = basketsOf(0, 0, TWO_RATES)) =>
    rollCarriedLosses([
      { year: 2021, taxBaskets: first },
      { year: 2022, taxBaskets: 'TAX_FAILED' },
      { year: 2023, taxBaskets: basketsOf(0, 0, TWO_RATES), form1344: { amounts, ...facts } },
      { year: 2024, taxBaskets: basketsOf(0, 0, TWO_RATES) },
    ])
      .get(2024)!
      .doubts.map(({ year }) => year);

  it('settles them with two rates, once every column the form has for them is typed', () => {
    expect(doubtsAfter(BUSINESS_AND_CAPITAL, TWO_RATES_FACTS)).toEqual([]);
    expect(doubtsAfter(ALL_COLUMNS, TWO_RATES_FACTS)).toEqual([]);
    expect(doubtsAfter({ 'BUSINESS.OPENING': 10 }, TWO_RATES_FACTS)).toEqual([2022]);
    expect(doubtsAfter({ 'CAPITAL.OPENING': 0 }, TWO_RATES_FACTS)).toEqual([2022]);
  });

  it('starts the regular rate from nothing once the columns the form has are typed', () => {
    const amounts = BUSINESS_AND_CAPITAL;
    const years = rollCarriedLosses([
      { year: 2021, taxBaskets: basketsOf(0, -700, TWO_RATES) },
      { year: 2022, taxBaskets: 'TAX_FAILED' },
      {
        year: 2023,
        taxBaskets: basketsOf(0, -300, TWO_RATES),
        form1344: { amounts, ...TWO_RATES_FACTS },
      },
      { year: 2024, taxBaskets: basketsOf(0, 1000, TWO_RATES) },
    ]);
    // the form has no cell for the 700, so they are left out; the 300 made since are carried
    expect(years.get(2024)).toMatchObject({ doubts: [], columnsToType: [] });
    expect(balances(years.get(2024)!)).toMatchObject({ REGULAR_RATE: [300, 300, 0, 0] });
  });

  it('names every column to type, the technology one under a technology regime', () => {
    const columnsIn2023 = (facts: Facts) =>
      rollCarriedLosses([
        { year: 2022, taxBaskets: 'TAX_FAILED' },
        {
          year: 2023,
          taxBaskets: basketsOf(0, 0, TWO_RATES),
          form1344: { amounts: {}, ...facts },
        },
      ]).get(2023)!.columnsToType;
    expect(new Set(columnsIn2023(TWO_RATES_FACTS))).toEqual(new Set(['BUSINESS', 'CAPITAL']));
    expect(new Set(columnsIn2023(REGIME_FACTS))).toEqual(
      new Set(['BUSINESS', 'TECHNOLOGY_ENTERPRISE', 'CAPITAL']),
    );
  });

  it('settles them under a technology regime with the technology column typed too', () => {
    expect(doubtsAfter(ALL_COLUMNS, REGIME_FACTS)).toEqual([]);
    expect(doubtsAfter(BUSINESS_AND_CAPITAL, REGIME_FACTS)).toEqual([2022]);
  });

  it('settles a typed column nobody reads the same way', () => {
    const years = rollCarriedLosses([
      {
        year: 2022,
        taxBaskets: basketsOf(0, 0, TWO_RATES),
        form1344: { amounts: { 'OTHER.OPENING': 60 }, ...TWO_RATES_FACTS },
      },
      { year: 2023, taxBaskets: basketsOf(0, 0, TWO_RATES) },
      {
        year: 2024,
        taxBaskets: basketsOf(0, 0, TWO_RATES),
        form1344: { amounts: BUSINESS_AND_CAPITAL, ...TWO_RATES_FACTS },
      },
    ]);
    expect([...years.values()].map(({ doubts }) => doubts.length)).toEqual([1, 1, 0]);
  });
});

describe('carriedLossesWarnings', () => {
  /** The warnings of 2024, when `amounts` are typed for it after the loss year 2023 */
  const warningsOf = (amounts: Form1344Amounts, lossYear: ReturnType<typeof basketsOf>) =>
    carriedLossesWarnings(
      2024,
      rollCarriedLosses([
        { year: 2023, taxBaskets: lossYear },
        { year: 2024, taxBaskets: basketsOf(0), form1344: typed(amounts) },
      ]),
      {
        taxBaskets: basketsOf(0),
        ledgerLock: '2023-12-31',
        recordsBefore: [],
        deferredTaxAssetTaxCategoryId: null,
      },
    );

  it('names a typed loss that replaces a computed one of another column', () => {
    expect(warningsOf({ 'BUSINESS.OPENING': 10 }, basketsOf(0, -70.4, TWO_RATES))).toEqual([
      'The losses typed in column 086 of form 1344 of 2024 (row 1) replace computed losses of 70 that may belong to another column: check that the typed losses include them',
    ]);
  });

  it('names a typed loss of a column the report does not know', () => {
    expect(warningsOf({ 'OTHER.OPENING': 60 }, basketsOf(0))).toEqual([
      'The losses of 60 typed in column 065 of form 1344 of 2024 (row 1) are not counted: this report does not know which income they can offset',
    ]);
  });
});

describe('taxAfterCarriedLosses', () => {
  const taxOf = (income: number, donations = 0, currentTaxExpense = income * 0.23) => ({
    taxBaskets: basketsOf(income),
    currentTaxExpense,
    foreignTaxCredit: 0,
    donations: { amount: donations, records: [] },
    specialTaxRate: 0.23,
  });

  it('is the tax of the year when no loss is used', () => {
    expect(taxAfterCarriedLosses(2024, taxOf(1000, 0, 123), { taxSaved: 0, incomeOffset: 0 })).toBe(
      123,
    );
  });

  it('credits donations on the income the losses leave', () => {
    const tax = taxOf(100_000, 10_000);
    const losses = applyCarriedLosses(tax.taxBaskets, { ALL: 80_000 });
    // 23% of 20,000, less 23% of the 6,000 (30% of 20,000) of donations under the ceiling
    expect(taxAfterCarriedLosses(2024, tax, losses)).toBe(4600 - 1380);
  });

  it('leaves the donations only the tax the foreign tax credit does not cover', () => {
    const tax = { ...taxOf(100_000, 10_000), foreignTaxCredit: 4000 };
    const losses = applyCarriedLosses(tax.taxBaskets, { ALL: 80_000 });
    expect(taxAfterCarriedLosses(2024, tax, losses)).toBe(4600 - 600);
  });
});
