import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { BusinessTripsProvider } from '../../../business-trips/providers/business-trips.provider.js';
import { CorporateTaxesProvider } from '../../../corporate-taxes/providers/corporate-taxes.provider.js';
import { TaxCategoriesProvider } from '../../../financial-entities/providers/tax-categories.provider.js';
import { SortCodesProvider } from '../../../sort-codes/providers/sort-codes.provider.js';
import type { DecoratedLedgerRecord } from '../profit-and-loss.helper.js';
import { calculateTaxAmounts } from '../tax.helper.js';

/*
 * The unrealized gain or loss of the year-end securities fair value charge is in the books but not
 * in taxable income, and so is the year-end currency revaluation of the securities holding accounts.
 * All values are made up.
 */

const GAIN = 'tax-category-fair-value-gain';
const LOSS = 'tax-category-fair-value-loss';
const ADJUSTMENT = 'tax-category-fair-value-adjustment';
const EXCHANGE_REVALUATION = 'tax-category-securities-exchange-revaluation';
const SECURITIES = 'tax-category-securities-usd';
const INCOME = 'tax-category-income';
const BANK = 'bank-account';

function mockInjector(): Injector {
  const providers = new Map<unknown, unknown>([
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          ownerId: 'owner',
          general: { taxCategories: {} },
          foreignSecurities: {
            taxCategories: {
              FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT: ADJUSTMENT,
              FOREIGN_SECURITIES_FAIR_VALUE_GAIN: GAIN,
              FOREIGN_SECURITIES_FAIR_VALUE_LOSS: LOSS,
              FOREIGN_SECURITIES_EXCHANGE_REVALUATION: EXCHANGE_REVALUATION,
            },
          },
        }),
      },
    ],
    [
      CorporateTaxesProvider,
      {
        getCorporateTaxesByDateLoader: {
          load: async () => ({ tax_rate: '23', original_tax_rate: '23' }),
        },
      },
    ],
    [BusinessTripsProvider, { getBusinessTripsByDates: async () => [] }],
    [TaxCategoriesProvider, { getAllTaxCategories: async () => [] }],
    // no sort code has a tax treatment
    [SortCodesProvider, { getSortCodesByOwnerIdLoader: { load: async () => [] } }],
  ]);
  return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
}

const BALANCE_SHEET = new Set([BANK, ADJUSTMENT, SECURITIES]);

/** A record debiting one entity and crediting another, in shekels */
function record(debit: string, credit: string, amount: number): DecoratedLedgerRecord {
  return {
    debit_entity1: debit,
    credit_entity1: credit,
    debit_local_amount1: String(amount),
    credit_local_amount1: String(amount),
    debit_entity_sort_code1: BALANCE_SHEET.has(debit) ? 100 : 990,
    credit_entity_sort_code1: BALANCE_SHEET.has(credit) ? 100 : 990,
  } as unknown as DecoratedLedgerRecord;
}

describe('calculateTaxAmounts with a securities fair value charge', () => {
  it('takes an unrealized gain out of taxable income', async () => {
    const records = [record(BANK, INCOME, 1000), record(ADJUSTMENT, GAIN, 300)];
    // the books' profit counts the gain
    const profitBeforeTax = 1300;

    const result = await calculateTaxAmounts(mockInjector(), 2024, records, 0, 0, profitBeforeTax);

    expect(result.securitiesFairValue.amount).toBeCloseTo(-300, 6);
    expect(result.taxableIncomeAmount).toBeCloseTo(1000, 6);
  });

  it('adds an unrealized loss back to taxable income', async () => {
    const records = [record(BANK, INCOME, 1000), record(LOSS, ADJUSTMENT, 200)];
    const profitBeforeTax = 800;

    const result = await calculateTaxAmounts(mockInjector(), 2024, records, 0, 0, profitBeforeTax);

    expect(result.securitiesFairValue.amount).toBeCloseTo(200, 6);
    expect(result.taxableIncomeAmount).toBeCloseTo(1000, 6);
  });

  it("takes the previous year's reversal out too", async () => {
    // 1/1 reversal of last year's gain: a loss in this year's books
    const records = [record(BANK, INCOME, 1000), record(GAIN, ADJUSTMENT, 300)];
    const profitBeforeTax = 700;

    const result = await calculateTaxAmounts(mockInjector(), 2025, records, 0, 0, profitBeforeTax);

    expect(result.securitiesFairValue.amount).toBeCloseTo(300, 6);
    expect(result.taxableIncomeAmount).toBeCloseTo(1000, 6);
  });
});

describe('calculateTaxAmounts with a securities exchange revaluation', () => {
  it('takes a revaluation gain of the securities accounts out of taxable income', async () => {
    const records = [record(BANK, INCOME, 1000), record(SECURITIES, EXCHANGE_REVALUATION, 400)];
    const profitBeforeTax = 1400;

    const result = await calculateTaxAmounts(mockInjector(), 2024, records, 0, 0, profitBeforeTax);

    expect(result.securitiesFairValue.amount).toBeCloseTo(-400, 6);
    expect(result.taxableIncomeAmount).toBeCloseTo(1000, 6);
  });

  it('adds a revaluation loss of the securities accounts back to taxable income', async () => {
    const records = [record(BANK, INCOME, 1000), record(EXCHANGE_REVALUATION, SECURITIES, 200)];
    const profitBeforeTax = 800;

    const result = await calculateTaxAmounts(mockInjector(), 2024, records, 0, 0, profitBeforeTax);

    expect(result.securitiesFairValue.amount).toBeCloseTo(200, 6);
    expect(result.taxableIncomeAmount).toBeCloseTo(1000, 6);
  });

  it('nets a revaluation and its later reversal with the fair value result', async () => {
    const records = [
      record(BANK, INCOME, 1000),
      // the reversal of last year's revaluation loss
      record(SECURITIES, EXCHANGE_REVALUATION, 200),
      record(ADJUSTMENT, GAIN, 300),
    ];
    const profitBeforeTax = 1500;

    const result = await calculateTaxAmounts(mockInjector(), 2025, records, 0, 0, profitBeforeTax);

    expect(result.securitiesFairValue.amount).toBeCloseTo(-500, 6);
    expect(result.taxableIncomeAmount).toBeCloseTo(1000, 6);
  });
});
