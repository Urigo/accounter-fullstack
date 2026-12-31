import type { Injector } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { AdminContextProvider } from '../../../admin-context/providers/admin-context.provider.js';
import { BusinessTripsProvider } from '../../../business-trips/providers/business-trips.provider.js';
import { CorporateTaxesProvider } from '../../../corporate-taxes/providers/corporate-taxes.provider.js';
import { TaxCategoriesProvider } from '../../../financial-entities/providers/tax-categories.provider.js';
import { ForeignSecuritiesProvider } from '../../../foreign-securities/providers/foreign-securities.provider.js';
import { SortCodesProvider } from '../../../sort-codes/providers/sort-codes.provider.js';
import type { DecoratedLedgerRecord } from '../profit-and-loss.helper.js';
import { calculateTaxAmounts, FOREIGN_TAX_CREDIT_REFERENCE } from '../tax.helper.js';
import { EMPTY_CLASSIFICATION_TIMELINE } from '../../../financial-entities/helpers/classification-history.helper.js';
import { ClassificationHistoryProvider } from '../../../financial-entities/providers/classification-history.provider.js';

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
const SALE_GAIN = 'tax-category-securities-sale-gain';
const SALE_EXCHANGE = 'tax-category-securities-sale-exchange';
const FOREIGN_DIVIDEND = 'tax-category-foreign-dividend';
const DIVIDEND_WITHHOLDING = 'tax-category-foreign-dividend-withholding';
const FEES = 'tax-category-securities-fees';
const CONSULTANCY = 'tax-category-financial-consultancy';
const INCOME = 'tax-category-income';
const BANK = 'bank-account';
const TAX_AUTHORITY = 'tax-authority';

type SortCodeRow = { key: number; tax_treatment: string | null };

function mockInjector(
  sortCodes: SortCodeRow[] = [],
  rates = { tax_rate: '23', original_tax_rate: '23' },
): Injector {
  const providers = new Map<unknown, unknown>([
    // no classification was ever changed from a tax year on
    [ClassificationHistoryProvider, { getTimeline: async () => EMPTY_CLASSIFICATION_TIMELINE }],
    [
      AdminContextProvider,
      {
        getVerifiedAdminContext: async () => ({
          ownerId: 'owner',
          general: { taxCategories: {} },
          authorities: { taxBusinessId: 'tax-authority' },
          foreignSecurities: {
            taxCategories: {
              FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT: ADJUSTMENT,
              FOREIGN_SECURITIES_FAIR_VALUE_GAIN: GAIN,
              FOREIGN_SECURITIES_FAIR_VALUE_LOSS: LOSS,
              FOREIGN_SECURITIES_EXCHANGE_REVALUATION: EXCHANGE_REVALUATION,
              FOREIGN_SECURITIES_SALE_GAIN: SALE_GAIN,
              FOREIGN_SECURITIES_SALE_EXCHANGE_GAIN: SALE_EXCHANGE,
              FOREIGN_SECURITIES_SALE_EXCHANGE_LOSS: SALE_EXCHANGE,
              FOREIGN_DIVIDEND_INCOME: FOREIGN_DIVIDEND,
              FOREIGN_DIVIDEND_WITHHOLDING_TAX: DIVIDEND_WITHHOLDING,
              FOREIGN_SECURITIES_FEES: FEES,
              FINANCIAL_CONSULTANCY: CONSULTANCY,
            },
          },
        }),
      },
    ],
    [
      CorporateTaxesProvider,
      {
        getCorporateTaxByCorporateIdAndDate: async () => rates,
      },
    ],
    [
      BusinessTripsProvider,
      {
        getBusinessTripsByDates: async () => [],
        getUndatedBusinessTripsWithLedgerByDates: async () => [], getBusinessTripsCrossingDates: async () => [],
      },
    ],
    [TaxCategoriesProvider, { getAllTaxCategories: async () => [] }],
    // no record is traced to a payment of the bank: withheld tax is foreign tax, as it is booked
    [ForeignSecuritiesProvider, { executionsByChargeIdLoader: { load: async () => [] } }],
    // no sort code has a tax treatment, unless given
    [SortCodesProvider, { getSortCodesByOwnerIdLoader: { load: async () => sortCodes } }],
  ]);
  return { get: (token: unknown) => providers.get(token) } as unknown as Injector;
}

const BALANCE_SHEET = new Set([BANK, ADJUSTMENT, SECURITIES, DIVIDEND_WITHHOLDING, TAX_AUTHORITY]);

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

describe('calculateTaxAmounts with unrealized securities amounts on a regular-rate sort code', () => {
  const REGULAR_RATE = 991;
  const DIVIDEND = FOREIGN_DIVIDEND;
  const injector = () =>
    mockInjector([{ key: REGULAR_RATE, tax_treatment: 'REGULAR_RATE_INCOME' }], {
      tax_rate: '7.5',
      original_tax_rate: '23',
    });
  /** As `record`, with the income side on the regular-rate sort code */
  const regularRateRecord = (debit: string, credit: string, amount: number) => {
    const sortCode = (entity: string) => (BALANCE_SHEET.has(entity) ? 100 : REGULAR_RATE);
    return {
      ...record(debit, credit, amount),
      debit_entity_sort_code1: sortCode(debit),
      credit_entity_sort_code1: sortCode(credit),
    } as DecoratedLedgerRecord;
  };

  it('keeps an unrealized gain out of the income of both rates', async () => {
    const records = [
      record(BANK, INCOME, 1000),
      regularRateRecord(BANK, DIVIDEND, 100),
      regularRateRecord(ADJUSTMENT, GAIN, 300),
    ];
    const profitBeforeTax = 1400;

    const result = await calculateTaxAmounts(injector(), 2025, records, 0, 0, profitBeforeTax);

    expect(result.securitiesFairValue.amount).toBeCloseTo(-300, 6);
    // the realized regular-rate income only: the dividend
    expect(result.specialTaxableIncome.amount).toBeCloseTo(100, 6);
    expect(result.taxableIncomeAmount).toBeCloseTo(1000, 6);
    expect(result.currentTaxExpense).toBeCloseTo(1000 * 0.075 + 100 * 0.23, 6);
  });

  it('does not turn an unrealized revaluation loss into a regular-rate loss', async () => {
    const records = [
      record(BANK, INCOME, 1000),
      regularRateRecord(BANK, DIVIDEND, 100),
      regularRateRecord(EXCHANGE_REVALUATION, SECURITIES, 500),
    ];
    const profitBeforeTax = 600;

    const result = await calculateTaxAmounts(injector(), 2025, records, 0, 0, profitBeforeTax);

    expect(result.securitiesFairValue.amount).toBeCloseTo(500, 6);
    expect(result.specialTaxableIncome.amount).toBeCloseTo(100, 6);
    expect(result.taxableIncomeAmount).toBeCloseTo(1000, 6);
    expect(result.specialTaxableIncomeLoss).toBe(0);
    expect(result.taxableLoss).toBe(0);
  });
});

describe('calculateTaxAmounts with a securities capital result', () => {
  const REGULAR_RATE = 991;
  const DEPOSIT_INTEREST = 'tax-category-deposit-interest';
  const injector = () =>
    mockInjector([{ key: REGULAR_RATE, tax_treatment: 'REGULAR_RATE_INCOME' }], {
      tax_rate: '7.5',
      original_tax_rate: '23',
    });
  /** As `record`, with the income side on the regular-rate sort code */
  const regularRateRecord = (debit: string, credit: string, amount: number) => {
    const sortCode = (entity: string) => (BALANCE_SHEET.has(entity) ? 100 : REGULAR_RATE);
    return {
      ...record(debit, credit, amount),
      debit_entity_sort_code1: sortCode(debit),
      credit_entity_sort_code1: sortCode(credit),
    } as DecoratedLedgerRecord;
  };

  it('keeps a capital loss out of the business income, whatever sort code it is booked on', async () => {
    const records = [
      record(BANK, INCOME, 1000),
      regularRateRecord(BANK, DEPOSIT_INTEREST, 400),
      regularRateRecord(BANK, FOREIGN_DIVIDEND, 150),
      regularRateRecord(BANK, SALE_GAIN, 500),
      // the exchange rate loss on the sale, on a sort code with no tax treatment (990)
      record(SALE_EXCHANGE, SECURITIES, 3400),
    ];
    const profitBeforeTax = 1000 + 400 + 150 + 500 - 3400;

    const result = await calculateTaxAmounts(injector(), 2025, records, 0, 0, profitBeforeTax);

    expect(result.securitiesCapitalResult.amount).toBeCloseTo(-2900, 6);
    // the business income is not lowered by the capital loss
    expect(result.taxableIncomeAmount).toBeCloseTo(1000, 6);
    expect(result.specialTaxableIncome.amount).toBeCloseTo(400 + 150 - 2900, 6);
    // the loss is offset against the dividends, not against the deposit interest
    expect(result.capitalLossOffset).toBeCloseTo(150, 6);
    expect(result.capitalLoss).toBeCloseTo(2750, 6);
    expect(result.currentTaxExpense).toBeCloseTo(1000 * 0.075 + 400 * 0.23, 6);
    expect(result.foreignTaxCredit).toBe(0);
  });

  it('adds the securities expenses to the capital loss, not to the other income', async () => {
    const records = [
      record(BANK, INCOME, 1000),
      regularRateRecord(BANK, DEPOSIT_INTEREST, 400),
      regularRateRecord(SALE_EXCHANGE, SECURITIES, 2900),
      regularRateRecord(CONSULTANCY, BANK, 150),
      // trading fees on a sort code with no tax treatment (990)
      record(FEES, BANK, 50),
    ];
    const profitBeforeTax = 1000 + 400 - 2900 - 150 - 50;

    const result = await calculateTaxAmounts(injector(), 2025, records, 0, 0, profitBeforeTax);

    expect(result.securitiesCapitalResult.amount).toBeCloseTo(-3100, 6);
    expect(result.taxableIncomeAmount).toBeCloseTo(1000, 6);
    expect(result.capitalLoss).toBeCloseTo(3100, 6);
    // the deposit interest is taxed in full: the expenses do not lower it
    expect(result.currentTaxExpense).toBeCloseTo(1000 * 0.075 + 400 * 0.23, 6);
  });

  it('credits the foreign tax withheld on dividends and spares the income it covers', async () => {
    const records = [
      regularRateRecord(BANK, DEPOSIT_INTEREST, 400),
      // 150 of dividends, 23 of them withheld abroad: the tax on 100
      regularRateRecord(BANK, FOREIGN_DIVIDEND, 127),
      regularRateRecord(DIVIDEND_WITHHOLDING, FOREIGN_DIVIDEND, 23),
      regularRateRecord(SALE_EXCHANGE, SECURITIES, 2900),
    ];
    const profitBeforeTax = 400 + 150 - 2900;

    const result = await calculateTaxAmounts(injector(), 2025, records, 0, 0, profitBeforeTax);

    expect(result.capitalLossOffset).toBeCloseTo(50, 6);
    expect(result.capitalLoss).toBeCloseTo(2850, 6);
    expect(result.currentTaxExpense).toBeCloseTo(500 * 0.23, 6);
    expect(result.foreignTaxCredit).toBeCloseTo(23, 6);
    expect(result.foreignTaxCreditByTaxCategory).toEqual([
      { taxCategoryId: DIVIDEND_WITHHOLDING, amount: 23 },
    ]);
  });

  it('keeps the credit once the tax expenses charge has settled it against the tax authority', async () => {
    const settlement = {
      ...record(TAX_AUTHORITY, DIVIDEND_WITHHOLDING, 23),
      reference1: FOREIGN_TAX_CREDIT_REFERENCE,
    };
    const records = [
      regularRateRecord(BANK, FOREIGN_DIVIDEND, 127),
      regularRateRecord(DIVIDEND_WITHHOLDING, FOREIGN_DIVIDEND, 23),
      settlement,
    ];

    const result = await calculateTaxAmounts(injector(), 2025, records, 0, 0, 150);

    expect(result.foreignTaxCredit).toBeCloseTo(23, 6);
  });

  it('nets a refund of withheld tax, which carries no such reference', async () => {
    const records = [
      regularRateRecord(BANK, FOREIGN_DIVIDEND, 127),
      regularRateRecord(DIVIDEND_WITHHOLDING, FOREIGN_DIVIDEND, 23),
      record(BANK, DIVIDEND_WITHHOLDING, 8),
    ];

    const result = await calculateTaxAmounts(injector(), 2025, records, 0, 0, 150);

    expect(result.foreignTaxCredit).toBeCloseTo(15, 6);
  });
});
