import { describe, expect, it } from 'vitest';
import {
  applyCarriedLosses,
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

  it('puts a typed opening, 0 included, in place of the computed one, of its basket only', () => {
    const years = rollCarriedLosses([
      { year: 2023, taxBaskets: basketsOf(-100_000, 0, { capitalResult: -7000 }) },
      { year: 2024, taxBaskets: basketsOf(10_000), typedOpening: { ALL: 0 } },
    ]);
    expect(years.get(2024)!.losses).toEqual([
      { basket: 'CAPITAL', opening: 7000, openingTyped: false, used: 0, added: 0, closing: 7000 },
    ]);
  });
});

describe('typedOpeningLosses', () => {
  const cells = {
    'BUSINESS.OPENING': 10,
    'TECHNOLOGY_ENTERPRISE.OPENING': 20,
    'CAPITAL.OPENING': 5,
  };

  it('places the columns as form 1344 offsets them', () => {
    const place = (separateRates: boolean, technologyEnterprise: boolean) =>
      typedOpeningLosses(cells, { separateRates, technologyEnterprise });
    const oneRate = { ALL: 30, PREFERRED_RATE: 0, REGULAR_RATE: 0, CAPITAL: 5 };
    expect(place(false, false)).toEqual(oneRate);
    expect(place(false, true)).toEqual(oneRate);
    expect(place(true, true)).toEqual({
      ALL: 0,
      PREFERRED_RATE: 20,
      REGULAR_RATE: 10,
      CAPITAL: 5,
    });
    expect(place(true, false)).toEqual({ ALL: 0, PREFERRED_RATE: 10, CAPITAL: 5 });
  });

  it('leaves alone what was not typed', () => {
    const facts = { separateRates: true, technologyEnterprise: true };
    expect(typedOpeningLosses({}, facts)).toEqual({});
    expect(typedOpeningLosses({ 'BUSINESS.CURRENT_YEAR': 7 }, facts)).toEqual({});
    expect(typedOpeningLosses({ 'TECHNOLOGY_ENTERPRISE.OPENING': 7 }, facts)).toEqual({
      PREFERRED_RATE: 7,
    });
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
