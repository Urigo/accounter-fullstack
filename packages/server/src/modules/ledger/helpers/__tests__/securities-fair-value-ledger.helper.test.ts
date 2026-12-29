import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import type { CostBasisExecution } from '../../../foreign-securities/helpers/security-cost-basis.helper.js';
import {
  assessYearEndHoldings,
  buildFairValueLedgerEntries,
  describeFairValueLedgerDrift,
  fairValueChargeDescription,
  fairValueDates,
  fairValueSecurityOfDescription,
  fairValueYearOfDescription,
  MAX_EOD_FUND_PRICE_AGE_DAYS,
  MAX_EOD_PRICE_AGE_DAYS,
  MAX_MARKET_PRICE_AGE_DAYS,
  measureSecuritiesFairValue,
  missingFairValueTaxCategories,
  pickFairValuePrice,
  priceSourcesDeviation,
  SECURITIES_SETTINGS_MISSING_CODE,
  securitiesSettingsMissingError,
  type SecurityEodPriceInput,
  type SecurityFairValueInput,
  usableEodPrice,
  usableMarketPrice,
} from '../securities-fair-value-ledger.helper.js';

/* Year-end fair value of Marketable securities. All values are made up. */

const USD_LABEL = 'דולר ארה"ב';
const YEAR_END = '2024-12-31' as TimelessDateString;
const NEXT_YEAR_START = '2025-01-01' as TimelessDateString;
const USD_RATE = 3.6;
const RATES = new Map([
  [Currency.Usd, USD_RATE],
  [Currency.Ils, 1],
]);
const TAX_CATEGORIES = {
  adjustment: 'tax-category-fair-value-adjustment',
  gain: 'tax-category-fair-value-gain',
  loss: 'tax-category-fair-value-loss',
};

function execution(overrides: Partial<CostBasisExecution> & Pick<CostBasisExecution, 'id'>) {
  return {
    trade_date: '2024-01-10',
    trade_type: 'קניה',
    security: '1111111',
    nv: '10',
    transaction_type: 'קניה',
    trade_price: '100',
    trade_currency: USD_LABEL,
    settlement_currency: USD_LABEL,
    net_value_trade_currency: '-1000.00',
    net_value_settlement_currency: '-1000.00',
    net_value_nis: '-3700.00',
    is_cancel_transaction: 'לא',
    payment_type: null,
    trade_gross_value_trade_currency: null,
    bank_number: 12,
    branch_number: 600,
    account_number: 111_111,
    ...overrides,
  } satisfies CostBasisExecution;
}

const buy = (id: string, tradeDate: TimelessDateString, units: number, cost: number) =>
  execution({
    id,
    trade_date: tradeDate,
    nv: String(units),
    net_value_trade_currency: String(-cost),
    net_value_settlement_currency: String(-cost),
  });

const sell = (id: string, tradeDate: TimelessDateString, units: number, proceeds: number) =>
  execution({
    id,
    trade_date: tradeDate,
    trade_type: 'מכירה',
    nv: String(units),
    net_value_trade_currency: String(proceeds),
    net_value_settlement_currency: String(proceeds),
  });

function security(
  overrides: Partial<SecurityFairValueInput> & Pick<SecurityFairValueInput, 'securityBusinessId'>,
): SecurityFairValueInput {
  return {
    name: `Security ${overrides.securityBusinessId}`,
    currencyCode: Currency.Usd,
    history: [],
    price: null,
    ...overrides,
  };
}

describe('fair value charge description and dates', () => {
  it('carries the year in the description', () => {
    expect(fairValueYearOfDescription(fairValueChargeDescription(2024))).toBe(2024);
    expect(fairValueYearOfDescription('no year here')).toBeNull();
    expect(fairValueYearOfDescription(null)).toBeNull();
  });

  it('measures on 31/12 and reverses on 1/1 of the next year', () => {
    expect(fairValueDates(2024)).toEqual({
      measurementDate: YEAR_END,
      reversalDate: NEXT_YEAR_START,
    });
  });
});

describe('measureSecuritiesFairValue', () => {
  it('measures the units held at the year-end price, against their FIFO cost', () => {
    const { measurements, errors } = measureSecuritiesFairValue({
      inputs: [
        security({
          securityBusinessId: 'a',
          history: [
            buy('b1', '2024-01-10', 10, 1000),
            buy('b2', '2024-02-10', 10, 1200),
            sell('s1', '2024-06-01', 15, 1800),
          ],
          price: { price: 130, currency: Currency.Usd },
        }),
      ],
      measurementDate: YEAR_END,
      rates: RATES,
    });

    expect(errors).toEqual([]);
    expect(measurements).toHaveLength(1);
    const [measurement] = measurements;
    expect(measurement!.units).toBeCloseTo(5, 6);
    expect(measurement!.fairValueForeign).toBeCloseTo(650, 6);
    expect(measurement!.costForeign).toBeCloseTo(600, 6);
    expect(measurement!.rate).toBe(USD_RATE);
    expect(measurement!.adjustmentLocal).toBeCloseTo(50 * USD_RATE, 6);
  });

  it('skips a security sold out by the year end, and one never traded', () => {
    const { measurements, errors } = measureSecuritiesFairValue({
      inputs: [
        security({
          securityBusinessId: 'sold',
          history: [buy('b1', '2024-01-10', 10, 1000), sell('s1', '2024-06-01', 10, 1100)],
        }),
        security({ securityBusinessId: 'never-traded' }),
      ],
      measurementDate: YEAR_END,
      rates: RATES,
    });

    expect(measurements).toEqual([]);
    expect(errors).toEqual([]);
  });

  it('reports a held security with no price for the date, and leaves it out', () => {
    const { measurements, errors } = measureSecuritiesFairValue({
      inputs: [
        security({
          securityBusinessId: 'a',
          name: 'ACME',
          history: [buy('b1', '2024-01-10', 10, 1000)],
        }),
      ],
      measurementDate: YEAR_END,
      rates: RATES,
    });

    expect(measurements).toEqual([]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('"ACME"');
    expect(errors[0]).toContain(`no price is set for ${YEAR_END}`);
  });

  it("measures at the bank's market price when none was entered, and prefers an entered one", () => {
    const history = [buy('b1', '2024-01-10', 10, 1000)];
    const marketPrice = {
      price: 125,
      currency: Currency.Usd,
      date: '2024-12-27' as TimelessDateString,
      splitAdjustmentConfirmed: true,
    };
    const { measurements, errors, missingPriceCount } = measureSecuritiesFairValue({
      inputs: [
        security({ securityBusinessId: 'bank', name: 'Bank', history, marketPrice }),
        security({
          securityBusinessId: 'entered',
          name: 'Entered',
          history,
          price: { price: 130, currency: Currency.Usd },
          marketPrice,
        }),
      ],
      measurementDate: YEAR_END,
      rates: RATES,
    });

    expect(errors).toEqual([]);
    expect(missingPriceCount).toBe(0);
    expect(measurements).toMatchObject([
      { securityBusinessId: 'bank', price: 125, priceSource: 'MARKET', priceDate: '2024-12-27' },
      { securityBusinessId: 'entered', price: 130, priceSource: 'MANUAL', priceDate: YEAR_END },
    ]);
  });

  it('takes a bank price up to the allowed age, and counts an older one as missing', () => {
    const history = [buy('b1', '2024-01-10', 10, 1000)];
    const bankPriceOn = (date: string) => ({
      price: 125,
      currency: Currency.Usd,
      date: date as TimelessDateString,
      splitAdjustmentConfirmed: true,
    });
    const oldest = `2024-12-${31 - MAX_MARKET_PRICE_AGE_DAYS}`;
    const tooOld = `2024-12-${30 - MAX_MARKET_PRICE_AGE_DAYS}`;
    const { measurements, errors, missingPriceCount } = measureSecuritiesFairValue({
      inputs: [
        security({ securityBusinessId: 'a', name: 'A', history, marketPrice: bankPriceOn(oldest) }),
        security({ securityBusinessId: 'b', name: 'B', history, marketPrice: bankPriceOn(tooOld) }),
      ],
      measurementDate: YEAR_END,
      rates: RATES,
    });

    expect(measurements.map(measurement => measurement.securityBusinessId)).toEqual(['a']);
    expect(missingPriceCount).toBe(1);
    expect(errors[0]).toContain(`the bank's latest price is from ${tooOld}`);
  });

  it('tells why a bank price cannot stand for the year-end price', () => {
    const input = (marketPrice: SecurityFairValueInput['marketPrice']) =>
      security({ securityBusinessId: 'a', marketPrice });
    const usable = {
      price: 125,
      currency: Currency.Usd,
      date: YEAR_END,
      splitAdjustmentConfirmed: true,
    };

    expect(usableMarketPrice(input(usable), YEAR_END)).toEqual({
      price: 125,
      currency: Currency.Usd,
      date: YEAR_END,
      source: 'MARKET',
    });
    expect(usableMarketPrice(input(null), YEAR_END)).toEqual({
      issue: 'no bank price is stored for it; check the last securities price scrape',
    });
    expect(
      usableMarketPrice(input({ ...usable, splitAdjustmentConfirmed: false }), YEAR_END),
    ).toEqual({ issue: expect.stringContaining('may not reflect a split') });
    expect(usableMarketPrice(input({ ...usable, currency: null }), YEAR_END)).toEqual({
      issue: expect.stringContaining('no known currency'),
    });
  });

  it('says why the bank has no price on or before the date', () => {
    const issue = (marketPriceGap: SecurityFairValueInput['marketPriceGap']) =>
      usableMarketPrice(
        security({ securityBusinessId: 'a', marketPrice: null, marketPriceGap }),
        YEAR_END,
      );

    expect(issue({ hasBankKey: false, firstPriceAfter: null })).toEqual({
      issue: 'it is not linked to a Bank Hapoalim security number, so no bank price is read',
    });
    expect(
      issue({ hasBankKey: true, firstPriceAfter: { date: '2025-02-10', source: 'LAST_KNOWN' } }),
    ).toEqual({
      issue:
        'the bank gives only its latest price, from 2025-02-10, and no past prices: it keeps no daily price history of funds and bonds',
    });
    expect(
      issue({ hasBankKey: true, firstPriceAfter: { date: '2025-01-06', source: 'HISTORY' } }),
    ).toEqual({
      issue: `the bank's price history of it starts on 2025-01-06, after ${YEAR_END}`,
    });
    expect(issue({ hasBankKey: true, firstPriceAfter: null })).toEqual({
      issue: 'no bank price is stored for it; check the last securities price scrape',
    });
  });

  it('reports a price in another currency than the holding', () => {
    const { measurements, errors } = measureSecuritiesFairValue({
      inputs: [
        security({
          securityBusinessId: 'a',
          history: [buy('b1', '2024-01-10', 10, 1000)],
          price: { price: 400, currency: Currency.Ils },
        }),
      ],
      measurementDate: YEAR_END,
      rates: RATES,
    });

    expect(measurements).toEqual([]);
    expect(errors[0]).toContain('is in ILS, but the holding is in USD');
  });

  it('reports units of unknown cost rather than measuring them', () => {
    const { measurements, errors } = measureSecuritiesFairValue({
      inputs: [
        security({
          securityBusinessId: 'a',
          history: [
            execution({
              id: 't1',
              trade_type: 'העברה לזכות הפקדון',
              nv: '4',
              net_value_trade_currency: '0',
              net_value_settlement_currency: '0',
            }),
            buy('b1', '2024-02-10', 6, 600),
          ],
          price: { price: 120, currency: Currency.Usd },
        }),
      ],
      measurementDate: YEAR_END,
      rates: RATES,
    });

    expect(measurements).toEqual([]);
    expect(errors[0]).toContain('no known cost');
  });

  it('reports a history that starts mid-position', () => {
    const { measurements, errors } = measureSecuritiesFairValue({
      inputs: [
        security({
          securityBusinessId: 'a',
          history: [sell('s1', '2024-01-05', 5, 500), buy('b1', '2024-02-10', 6, 600)],
          price: { price: 120, currency: Currency.Usd },
        }),
      ],
      measurementDate: YEAR_END,
      rates: RATES,
    });

    expect(measurements).toEqual([]);
    expect(errors[0]).toContain('starts mid-position');
  });

  it('reports a missing exchange rate', () => {
    const { measurements, errors } = measureSecuritiesFairValue({
      inputs: [
        security({
          securityBusinessId: 'a',
          history: [buy('b1', '2024-01-10', 10, 1000)],
          price: { price: 120, currency: Currency.Usd },
        }),
      ],
      measurementDate: YEAR_END,
      rates: new Map(),
    });

    expect(measurements).toEqual([]);
    expect(errors).toEqual([`No USD exchange rate for ${YEAR_END}`]);
  });

  it('orders the measurements by name, whatever order the securities come in', () => {
    const history = [buy('b1', '2024-01-10', 10, 1000)];
    const price = { price: 110, currency: Currency.Usd };
    const { measurements } = measureSecuritiesFairValue({
      inputs: [
        security({ securityBusinessId: 'z', name: 'Zeta', history, price }),
        security({ securityBusinessId: 'a', name: 'Alpha', history, price }),
      ],
      measurementDate: YEAR_END,
      rates: RATES,
    });

    expect(measurements.map(measurement => measurement.name)).toEqual(['Alpha', 'Zeta']);
  });
});

describe("the market-data provider's close", () => {
  const history = [buy('b1', '2024-01-10', 10, 1000)];
  const eod = (overrides: Partial<SecurityEodPriceInput> = {}): SecurityEodPriceInput => ({
    price: 128,
    currency: Currency.Usd,
    date: YEAR_END,
    fetchedThroughDate: true,
    provider: 'EODHD',
    symbol: 'VOO.US',
    ...overrides,
  });
  const bank = (overrides: Partial<NonNullable<SecurityFairValueInput['marketPrice']>> = {}) => ({
    price: 125,
    currency: Currency.Usd as Currency | null,
    date: '2024-12-30' as TimelessDateString,
    splitAdjustmentConfirmed: true,
    ...overrides,
  });
  const input = (overrides: Partial<SecurityFairValueInput> = {}) =>
    security({ securityBusinessId: 'a', name: 'ACME', history, ...overrides });
  const daysBefore = (days: number) => `2024-12-${31 - days}` as TimelessDateString;

  it('measures at it only when no price was entered and the bank has none to use', () => {
    const picked = (overrides: Partial<SecurityFairValueInput>) =>
      pickFairValuePrice(input({ eodPrice: eod(), ...overrides }), YEAR_END);

    // an entered price wins over both
    expect(
      picked({ price: { price: 130, currency: Currency.Usd }, marketPrice: bank() }),
    ).toMatchObject({ price: 130, source: 'MANUAL' });
    // the bank's price wins over the provider's, even an older one
    expect(picked({ marketPrice: bank() })).toMatchObject({
      price: 125,
      source: 'MARKET',
      date: '2024-12-30',
    });
    // no bank price, or one too old: the provider's close
    expect(picked({ marketPrice: null })).toEqual({
      price: 128,
      currency: Currency.Usd,
      date: YEAR_END,
      source: 'EOD',
      listing: 'EODHD VOO.US',
    });
    expect(
      picked({ marketPrice: bank({ date: daysBefore(MAX_MARKET_PRICE_AGE_DAYS + 1) }) }),
    ).toMatchObject({ source: 'EOD' });
    expect(picked({ marketPrice: bank({ currency: null }) })).toMatchObject({ source: 'EOD' });
  });

  it("stands in for a bank price in another currency than the holding's", () => {
    const marketPrice = bank({ currency: Currency.Eur });

    expect(pickFairValuePrice(input({ marketPrice, eodPrice: eod() }), YEAR_END)).toMatchObject({
      source: 'EOD',
      currency: Currency.Usd,
    });
    // with no close to stand in, the bank's price is reported as it was
    const { errors } = measureSecuritiesFairValue({
      inputs: [input({ marketPrice })],
      measurementDate: YEAR_END,
      rates: RATES,
    });
    expect(errors[0]).toContain("the bank's 2024-12-30 price is in EUR, but the holding is in USD");
  });

  it('is never used while the bank price may be missing a split: the units are in doubt', () => {
    const doubted = input({
      marketPrice: bank({ splitAdjustmentConfirmed: false }),
      eodPrice: eod(),
    });

    expect(usableEodPrice(doubted, YEAR_END)).toEqual({
      issue: expect.stringContaining('the units held are in doubt'),
    });
    expect(pickFairValuePrice(doubted, YEAR_END)).toEqual({
      issue: expect.stringContaining('may not reflect a split'),
    });
  });

  it('takes any earlier price for an estimate, the later of the two, before the year ends', () => {
    const old = '2024-08-15';
    const older = '2024-07-15';
    const picked = (marketDate: string, eodDate: string, estimate: boolean) =>
      pickFairValuePrice(
        input({
          marketPrice: bank({ date: marketDate as never }),
          eodPrice: eod({ date: eodDate as never }),
        }),
        YEAR_END,
        { estimate },
      );
    expect(picked(old, older, true)).toMatchObject({ source: 'MARKET', date: old });
    expect(picked(older, old, true)).toMatchObject({ source: 'EOD', date: old });
    expect(picked(old, old, true)).toMatchObject({ source: 'MARKET' });
    // the same prices are no year-end price once the year ended
    expect(picked(old, older, false)).toHaveProperty('issue');
  });

  it('takes a close up to a week old, and a fund NAV up to two', () => {
    const usable = (eodPrice: SecurityEodPriceInput) => {
      const price = usableEodPrice(input({ eodPrice }), YEAR_END);
      return !!price && !('issue' in price);
    };

    expect(usable(eod({ date: daysBefore(MAX_EOD_PRICE_AGE_DAYS) }))).toBe(true);
    expect(usable(eod({ date: daysBefore(MAX_EOD_PRICE_AGE_DAYS + 1) }))).toBe(false);
    const nav = (days: number) => eod({ symbol: 'IE00B87KCF77.EUFUND', date: daysBefore(days) });
    expect(usable(nav(MAX_EOD_FUND_PRICE_AGE_DAYS))).toBe(true);
    expect(usable(nav(MAX_EOD_FUND_PRICE_AGE_DAYS + 1))).toBe(false);
    expect(
      usableEodPrice(input({ eodPrice: eod({ date: daysBefore(10) }) }), YEAR_END),
    ).toEqual({
      issue: `the latest EODHD VOO.US close is from 2024-12-21, more than ${MAX_EOD_PRICE_AGE_DAYS} days before ${YEAR_END}`,
    });
  });

  it('tells why a close cannot stand for the year-end price', () => {
    const issue = (overrides: Partial<SecurityFairValueInput>) =>
      usableEodPrice(input({ eodPrice: eod(), ...overrides }), YEAR_END);

    expect(usableEodPrice(input(), YEAR_END)).toBeNull();
    expect(issue({ eodPrice: eod({ symbol: 'US912828XX00.BOND' }) })).toEqual({
      issue: expect.stringContaining('is a bond quote'),
    });
    expect(issue({ eodPrice: eod({ currency: null }) })).toEqual({
      issue: expect.stringContaining('has no known currency'),
    });
    expect(issue({ eodPrice: eod({ price: 0 }) })).toEqual({
      issue: expect.stringContaining('is not a positive price'),
    });
    // never converted: another currency is another listing
    expect(issue({ eodPrice: eod({ currency: Currency.Gbp }) })).toEqual({
      issue: 'the EODHD VOO.US close of 2024-12-31 is in GBP, but the holding is in USD',
    });
  });

  it('waits for the closes up to the year end to be fetched: a later one may still come', () => {
    const unfetched = (date: TimelessDateString) =>
      usableEodPrice(input({ eodPrice: eod({ date, fetchedThroughDate: false }) }), YEAR_END);

    expect(unfetched('2024-12-27')).toEqual({
      issue: expect.stringContaining('closes up to 2024-12-31 are not all fetched yet'),
    });
    // a close of the year end itself is the last one, fetched range or not
    expect(unfetched(YEAR_END)).toMatchObject({ source: 'EOD' });
  });

  it('is refused when a split was booked after it, by the year end or soon after the close', () => {
    const issue = (date: TimelessDateString, splitDates: TimelessDateString[]) =>
      usableEodPrice(input({ eodPrice: eod({ date }), splitDates }), YEAR_END);
    const refused = { issue: expect.stringContaining('a split was booked on') };

    // booked between the close and the year end: the close is from before the split
    expect(issue('2024-12-27', ['2024-12-30' as TimelessDateString])).toEqual(refused);
    // booked just after the year end: the close may already be on the basis after it
    expect(issue(YEAR_END, ['2025-01-06' as TimelessDateString])).toEqual(refused);
    // booked on or before the close, or long after it: both on one basis
    expect(issue(YEAR_END, ['2024-12-31' as TimelessDateString])).toMatchObject({ source: 'EOD' });
    expect(issue(YEAR_END, ['2024-06-10' as TimelessDateString])).toMatchObject({ source: 'EOD' });
    expect(issue(YEAR_END, ['2025-03-01' as TimelessDateString])).toMatchObject({ source: 'EOD' });
  });

  it('names both sources when neither has a price to use', () => {
    const { errors, missingPriceCount } = measureSecuritiesFairValue({
      inputs: [input({ marketPrice: null, eodPrice: eod({ date: '2024-11-01' }) })],
      measurementDate: YEAR_END,
      rates: RATES,
    });

    expect(missingPriceCount).toBe(1);
    expect(errors[0]).toContain('no bank price is stored for it');
    expect(errors[0]).toContain('; and the latest EODHD VOO.US close is from 2024-11-01');
  });

  it('books the listing and the trading day of the close it measured at', () => {
    const { measurements } = measureSecuritiesFairValue({
      inputs: [input({ eodPrice: eod({ date: '2024-12-30' }) })],
      measurementDate: YEAR_END,
      rates: RATES,
    });
    expect(measurements).toMatchObject([
      { price: 128, priceSource: 'EOD', priceDate: '2024-12-30', priceListing: 'EODHD VOO.US' },
    ]);

    const [entry] = buildFairValueLedgerEntries({
      measurements,
      measurementDate: YEAR_END,
      reversalDate: NEXT_YEAR_START,
      taxCategories: TAX_CATEGORIES,
      defaultLocalCurrency: Currency.Ils,
      ownerId: 'owner',
      chargeId: 'charge',
    });
    expect(entry!.description).toContain('(EODHD VOO.US close of 2024-12-30)');
  });

  it("measures how far it is from the bank's price, when there are two to compare", () => {
    const deviation = (overrides: Partial<SecurityFairValueInput>) =>
      priceSourcesDeviation(input({ marketPrice: bank(), eodPrice: eod(), ...overrides }), YEAR_END);

    // |128 − 125| ÷ 125
    expect(deviation({})).toBeCloseTo(0.024);
    expect(deviation({ eodPrice: null })).toBeNull();
    expect(deviation({ marketPrice: null })).toBeNull();
    expect(deviation({ marketPrice: bank({ currency: Currency.Eur }) })).toBeNull();
  });
});

describe('buildFairValueLedgerEntries', () => {
  const measure = (inputs: SecurityFairValueInput[]) =>
    measureSecuritiesFairValue({ inputs, measurementDate: YEAR_END, rates: RATES }).measurements;

  const build = (inputs: SecurityFairValueInput[]) =>
    buildFairValueLedgerEntries({
      measurements: measure(inputs),
      measurementDate: YEAR_END,
      reversalDate: NEXT_YEAR_START,
      taxCategories: TAX_CATEGORIES,
      defaultLocalCurrency: Currency.Ils,
      ownerId: 'owner',
      chargeId: 'charge',
    });

  it('books a gain to the adjustment on 31/12, and reverses it on 1/1', () => {
    const entries = build([
      security({
        securityBusinessId: 'a',
        name: 'ACME',
        history: [buy('b1', '2024-01-10', 10, 1000)],
        price: { price: 120, currency: Currency.Usd },
      }),
    ]);

    const amount = 200 * USD_RATE;
    expect(entries).toHaveLength(2);
    const [measurement, reversal] = entries;
    expect(measurement).toMatchObject({
      invoiceDate: YEAR_END,
      valueDate: YEAR_END,
      currency: Currency.Ils,
      debitAccountID1: TAX_CATEGORIES.adjustment,
      creditAccountID1: TAX_CATEGORIES.gain,
      isCreditorCounterparty: false,
      ownerId: 'owner',
      chargeId: 'charge',
      currencyRate: USD_RATE,
    });
    expect(measurement!.localCurrencyDebitAmount1).toBeCloseTo(amount, 6);
    expect(measurement!.localCurrencyCreditAmount1).toBeCloseTo(amount, 6);
    expect(measurement!.description).toContain('"ACME"');
    expect(reversal).toMatchObject({
      invoiceDate: NEXT_YEAR_START,
      valueDate: NEXT_YEAR_START,
      debitAccountID1: TAX_CATEGORIES.gain,
      creditAccountID1: TAX_CATEGORIES.adjustment,
      isCreditorCounterparty: true,
    });
    expect(reversal!.localCurrencyDebitAmount1).toBeCloseTo(amount, 6);
  });

  it('books a loss against the adjustment, and reverses it on 1/1', () => {
    const entries = build([
      security({
        securityBusinessId: 'a',
        history: [buy('b1', '2024-01-10', 10, 1000)],
        price: { price: 90, currency: Currency.Usd },
      }),
    ]);

    expect(entries).toHaveLength(2);
    const [measurement, reversal] = entries;
    expect(measurement).toMatchObject({
      debitAccountID1: TAX_CATEGORIES.loss,
      creditAccountID1: TAX_CATEGORIES.adjustment,
      isCreditorCounterparty: true,
    });
    expect(measurement!.localCurrencyDebitAmount1).toBeCloseTo(100 * USD_RATE, 6);
    expect(reversal).toMatchObject({
      invoiceDate: NEXT_YEAR_START,
      debitAccountID1: TAX_CATEGORIES.adjustment,
      creditAccountID1: TAX_CATEGORIES.loss,
    });
  });

  it('nets each pair to nothing on every account', () => {
    const entries = build([
      security({
        securityBusinessId: 'a',
        history: [buy('b1', '2024-01-10', 10, 1000)],
        price: { price: 120, currency: Currency.Usd },
      }),
      security({
        securityBusinessId: 'b',
        history: [buy('b2', '2024-01-10', 5, 500)],
        price: { price: 80, currency: Currency.Usd },
      }),
    ]);

    const balance = new Map<string, number>();
    for (const entry of entries) {
      balance.set(
        entry.debitAccountID1!,
        (balance.get(entry.debitAccountID1!) ?? 0) + entry.localCurrencyDebitAmount1,
      );
      balance.set(
        entry.creditAccountID1!,
        (balance.get(entry.creditAccountID1!) ?? 0) - entry.localCurrencyCreditAmount1,
      );
    }
    for (const amount of balance.values()) {
      expect(amount).toBeCloseTo(0, 6);
    }
    // the measurements come first, then their reversals
    expect(entries.map(entry => entry.invoiceDate)).toEqual([
      YEAR_END,
      YEAR_END,
      NEXT_YEAR_START,
      NEXT_YEAR_START,
    ]);
  });

  it('books nothing for a security whose fair value is its cost', () => {
    const entries = build([
      security({
        securityBusinessId: 'a',
        history: [buy('b1', '2024-01-10', 10, 1000)],
        price: { price: 100, currency: Currency.Usd },
      }),
    ]);

    expect(entries).toEqual([]);
  });

  it('prices a local-currency holding at a rate of 1', () => {
    const ILS_LABEL = 'שקל חדש';
    const entries = build([
      security({
        securityBusinessId: 'local',
        currencyCode: Currency.Ils,
        history: [
          execution({
            id: 'b1',
            nv: '10',
            trade_currency: ILS_LABEL,
            settlement_currency: ILS_LABEL,
            net_value_trade_currency: '-1000',
            net_value_settlement_currency: '-1000',
          }),
        ],
        price: { price: 110, currency: Currency.Ils },
      }),
    ]);

    expect(entries).toHaveLength(2);
    expect(entries[0]!.localCurrencyDebitAmount1).toBeCloseTo(100, 6);
    expect(entries[0]!.currencyRate).toBe(1);
  });
});

describe('missing fair value settings', () => {
  it('lists the fair value tax categories not set', () => {
    expect(missingFairValueTaxCategories({})).toEqual([
      'FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT',
      'FOREIGN_SECURITIES_FAIR_VALUE_GAIN',
      'FOREIGN_SECURITIES_FAIR_VALUE_LOSS',
    ]);
    expect(
      missingFairValueTaxCategories({
        FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT: 'a',
        FOREIGN_SECURITIES_FAIR_VALUE_LOSS: 'c',
      }),
    ).toEqual(['FOREIGN_SECURITIES_FAIR_VALUE_GAIN']);
  });

  it('names what is missing and where to set it, and carries the owner for a link', () => {
    const error = securitiesSettingsMissingError('owner-1', [
      'FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT',
      'FOREIGN_SECURITIES_FAIR_VALUE_GAIN',
      'FOREIGN_SECURITIES_FAIR_VALUE_LOSS',
    ]);
    expect(error.message).toBe(
      'The securities fair value charge can\'t be generated yet: choose the "Fair value adjustment of marketable securities", "Unrealized gain from fair value of marketable securities" and "Unrealized loss from fair value of marketable securities" tax categories in the Securities settings, on the business\'s Admin tab.',
    );
    expect(error.extensions).toEqual({
      code: SECURITIES_SETTINGS_MISSING_CODE,
      ownerId: 'owner-1',
      missingTaxCategories: [
        'FOREIGN_SECURITIES_FAIR_VALUE_ADJUSTMENT',
        'FOREIGN_SECURITIES_FAIR_VALUE_GAIN',
        'FOREIGN_SECURITIES_FAIR_VALUE_LOSS',
      ],
    });
  });

  it('uses the singular for one missing category', () => {
    expect(
      securitiesSettingsMissingError('owner-1', ['FOREIGN_SECURITIES_FAIR_VALUE_LOSS']).message,
    ).toContain('choose the "Unrealized loss from fair value of marketable securities" tax category in');
  });
});

describe('assessYearEndHoldings', () => {
  it('lists what is held at year end, with its cost, by name; leaves out what was sold off', () => {
    const holdings = assessYearEndHoldings(
      [
        security({
          securityBusinessId: 'z',
          name: 'Zeta',
          history: [buy('b1', '2024-01-10', 10, 1000), sell('s1', '2024-06-10', 4, 500)],
        }),
        security({
          securityBusinessId: 'sold',
          name: 'Sold off',
          history: [buy('b2', '2024-01-10', 10, 1000), sell('s2', '2024-06-10', 10, 1300)],
        }),
        security({
          securityBusinessId: 'next-year',
          name: 'Bought next year',
          history: [buy('b3', '2025-01-10', 10, 1000)],
        }),
        security({
          securityBusinessId: 'a',
          name: 'Alpha',
          history: [buy('b4', '2024-03-10', 5, 250)],
          price: { price: 60, currency: Currency.Usd },
        }),
      ],
      YEAR_END,
    );

    expect(
      holdings.map(({ input, currency, units, costForeign, issue }) => ({
        id: input.securityBusinessId,
        currency,
        units,
        costForeign,
        issue,
      })),
    ).toEqual([
      { id: 'a', currency: Currency.Usd, units: 5, costForeign: 250, issue: null },
      { id: 'z', currency: Currency.Usd, units: 6, costForeign: 600, issue: null },
    ]);
  });

  it('keeps a holding that cannot be measured, saying why, without a cost', () => {
    const [holding] = assessYearEndHoldings(
      [
        security({
          securityBusinessId: 'a',
          history: [sell('s1', '2024-01-05', 5, 500), buy('b1', '2024-02-10', 6, 600)],
        }),
      ],
      YEAR_END,
    );

    expect(holding).toMatchObject({ units: 6, costForeign: null });
    expect(holding!.issue).toContain('starts mid-position');
  });

  it('counts the holdings measurement skipped for a missing price', () => {
    const { missingPriceCount } = measureSecuritiesFairValue({
      inputs: [
        security({ securityBusinessId: 'a', history: [buy('b1', '2024-01-10', 10, 1000)] }),
        security({ securityBusinessId: 'b', history: [buy('b2', '2024-01-10', 10, 1000)] }),
        security({
          securityBusinessId: 'c',
          history: [buy('b3', '2024-01-10', 10, 1000)],
          price: { price: 120, currency: Currency.Usd },
        }),
      ],
      measurementDate: YEAR_END,
      rates: RATES,
    });

    expect(missingPriceCount).toBe(2);
  });
});

describe('fairValueSecurityOfDescription', () => {
  it('reads the security of a measurement and of a reversal entry, quotes in its name included', () => {
    const [measurement, reversal] = buildFairValueLedgerEntries({
      measurements: [
        {
          securityBusinessId: 'security-1',
          name: 'Fund "A" Class',
          currency: Currency.Usd,
          units: 1,
          price: 110,
          priceSource: 'MANUAL',
          priceDate: YEAR_END,
          fairValueForeign: 110,
          costForeign: 100,
          rate: USD_RATE,
          adjustmentLocal: 36,
        },
      ],
      measurementDate: YEAR_END,
      reversalDate: NEXT_YEAR_START,
      taxCategories: TAX_CATEGORIES,
      defaultLocalCurrency: Currency.Ils,
      ownerId: 'owner',
      chargeId: 'charge',
    });
    expect(fairValueSecurityOfDescription(measurement!.description ?? null)).toBe('Fund "A" Class');
    expect(fairValueSecurityOfDescription(reversal!.description ?? null)).toBe('Fund "A" Class');
  });

  it('reads no security from another record', () => {
    expect(fairValueSecurityOfDescription('Bank fees')).toBeNull();
    expect(fairValueSecurityOfDescription(null)).toBeNull();
  });
});

describe('describeFairValueLedgerDrift', () => {
  const measurementOf = (name: string) =>
    `Fair value of marketable security "${name}" on ${YEAR_END} (details)`;

  it('flags a record of no security as another change', () => {
    const drift = describeFairValueLedgerDrift({
      isFullyMatched: false,
      storedDescriptions: [measurementOf('A'), 'misc expense'],
      freshDescriptions: [measurementOf('A')],
      unmatchedStoredDescriptions: ['misc expense'],
      unmatchedFreshDescriptions: [],
    });
    expect(drift).toEqual({
      upToDate: false,
      addedSecurities: [],
      removedSecurities: [],
      changedSecurities: [],
      otherChanges: true,
    });
  });
});
