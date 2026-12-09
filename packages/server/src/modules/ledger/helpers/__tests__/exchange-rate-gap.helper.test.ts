import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { IGetLedgerRecordsByChargesIdsResult } from '../../types.js';
import { findCrossCurrencySettlements, rateGap } from '../exchange-rate-gap.helper.js';

/*
 * A payment provider P (names and amounts fictional) invoices EUR 1,000. The bank pays EUR 900 and
 * the rest comes out of a USD prepaid balance: USD 110 for the EUR 100, so P applied 1.10 USD/EUR.
 */

const PROVIDER = 'business-provider';
const EXPENSES = 'tax-category-expenses';
const EUR_BANK = 'tax-category-eur-bank';
const USD_CREDITS = 'tax-category-usd-credits';
const ILS_BANK = 'tax-category-ils-bank';
const EXCHANGE_RATES = 'tax-category-exchange-rates';

let nextId = 0;
function record(
  debit: string,
  credit: string,
  currency: Currency,
  amount: number,
  localAmount: number,
  valueDate: string,
): IGetLedgerRecordsByChargesIdsResult {
  const isLocal = currency === Currency.Ils;
  return {
    id: `record-${++nextId}`,
    charge_id: 'charge',
    owner_id: 'owner',
    created_at: new Date(),
    updated_at: new Date(),
    locked: false,
    description: null,
    reference1: null,
    currency,
    invoice_date: valueDate,
    value_date: valueDate,
    debit_entity1: debit,
    debit_foreign_amount1: isLocal ? null : String(amount),
    debit_local_amount1: String(localAmount),
    debit_entity2: null,
    debit_foreign_amount2: null,
    debit_local_amount2: null,
    credit_entity1: credit,
    credit_foreign_amount1: isLocal ? null : String(amount),
    credit_local_amount1: String(localAmount),
    credit_entity2: null,
    credit_foreign_amount2: null,
    credit_local_amount2: null,
  } as IGetLedgerRecordsByChargesIdsResult;
}

/** A "Foreign currency balance" record as the ledger stores it: the business on one side only. */
function balance(
  side: 'debit' | 'credit',
  entity: string,
  currency: Currency,
  amount: number,
  localAmount: number,
  valueDate: string,
): IGetLedgerRecordsByChargesIdsResult {
  const full = record(entity, entity, currency, amount, localAmount, valueDate);
  const cleared = side === 'debit' ? 'credit' : 'debit';
  return {
    ...full,
    description: 'Foreign currency balance',
    [`${cleared}_entity1`]: null,
    [`${cleared}_foreign_amount1`]: null,
  } as IGetLedgerRecordsByChargesIdsResult;
}

const OPTIONS = { localCurrency: Currency.Ils, exchangeRateAccountIds: [EXCHANGE_RATES] };

describe('findCrossCurrencySettlements', () => {
  it('finds a EUR debt settled partly in USD, at the rate the provider applied', () => {
    const records = [
      record(EXPENSES, PROVIDER, Currency.Eur, 1000, 4000, '2025-06-24'),
      record(PROVIDER, EUR_BANK, Currency.Eur, 900, 3610, '2025-06-26'),
      record(PROVIDER, USD_CREDITS, Currency.Usd, 110, 374, '2025-06-26'),
      record(PROVIDER, EXCHANGE_RATES, Currency.Ils, 16, 16, '2025-06-26'),
    ];

    expect(findCrossCurrencySettlements(records, OPTIONS)).toEqual([
      {
        entityId: PROVIDER,
        from: Currency.Eur,
        to: Currency.Usd,
        fromAmount: 100,
        toAmount: 110,
        date: '2025-06-26',
      },
    ]);
  });

  it('still finds the settlement once the ledger has closed each currency with balance records', () => {
    const records = [
      record(EXPENSES, PROVIDER, Currency.Eur, 1000, 4000, '2025-06-24'),
      record(PROVIDER, EUR_BANK, Currency.Eur, 900, 3610, '2025-06-26'),
      record(PROVIDER, USD_CREDITS, Currency.Usd, 110, 374, '2025-06-26'),
      balance('debit', PROVIDER, Currency.Eur, 100, 374, '2025-06-26'),
      balance('credit', PROVIDER, Currency.Usd, 110, 374, '2025-06-26'),
      record(PROVIDER, EXCHANGE_RATES, Currency.Ils, 16, 16, '2025-06-26'),
    ];

    expect(findCrossCurrencySettlements(records, OPTIONS)).toEqual([
      {
        entityId: PROVIDER,
        from: Currency.Eur,
        to: Currency.Usd,
        fromAmount: 100,
        toAmount: 110,
        date: '2025-06-26',
      },
    ]);
  });

  it('ignores a balance record that books the business on both sides', () => {
    const records = [
      record(EXPENSES, PROVIDER, Currency.Usd, 100, 340, '2025-06-24'),
      record(PROVIDER, ILS_BANK, Currency.Ils, 350, 350, '2025-06-25'),
      { ...record(PROVIDER, PROVIDER, Currency.Usd, 100, 350, '2025-06-25'), credit_foreign_amount1: null },
    ];

    expect(findCrossCurrencySettlements(records, OPTIONS)).toEqual([
      {
        entityId: PROVIDER,
        from: Currency.Usd,
        to: Currency.Ils,
        fromAmount: 100,
        toAmount: 350,
        date: '2025-06-25',
      },
    ]);
  });

  it('ignores a debt paid in its own currency on another date: only the dates differ', () => {
    const records = [
      record(EXPENSES, PROVIDER, Currency.Eur, 1000, 4000, '2025-06-24'),
      record(PROVIDER, EUR_BANK, Currency.Eur, 1000, 4010, '2025-06-26'),
      record(PROVIDER, EXCHANGE_RATES, Currency.Ils, 10, 10, '2025-06-26'),
    ];

    expect(findCrossCurrencySettlements(records, OPTIONS)).toEqual([]);
  });

  it('finds a USD invoice paid from a local-currency account, by its local amount', () => {
    const records = [
      record(EXPENSES, PROVIDER, Currency.Usd, 100, 340, '2025-06-24'),
      record(PROVIDER, ILS_BANK, Currency.Ils, 350, 350, '2025-06-25'),
    ];

    expect(findCrossCurrencySettlements(records, OPTIONS)).toEqual([
      {
        entityId: PROVIDER,
        from: Currency.Usd,
        to: Currency.Ils,
        fromAmount: 100,
        toAmount: 350,
        date: '2025-06-25',
      },
    ]);
  });

  it('skips two currencies left on the same side: nothing was converted', () => {
    const records = [
      record(EXPENSES, PROVIDER, Currency.Eur, 100, 400, '2025-06-24'),
      record(EXPENSES, PROVIDER, Currency.Usd, 100, 340, '2025-06-24'),
    ];

    expect(findCrossCurrencySettlements(records, OPTIONS)).toEqual([]);
  });

  it('skips three or more open currencies: which converted to which is not known', () => {
    const records = [
      record(EXPENSES, PROVIDER, Currency.Eur, 100, 400, '2025-06-24'),
      record(PROVIDER, USD_CREDITS, Currency.Usd, 60, 204, '2025-06-26'),
      record(PROVIDER, ILS_BANK, Currency.Ils, 180, 180, '2025-06-26'),
    ];

    expect(findCrossCurrencySettlements(records, OPTIONS)).toEqual([]);
  });

  it('treats a cent left over as settled', () => {
    const records = [
      record(EXPENSES, PROVIDER, Currency.Eur, 100, 400, '2025-06-24'),
      record(PROVIDER, EUR_BANK, Currency.Eur, 99.995, 399.98, '2025-06-26'),
    ];

    expect(findCrossCurrencySettlements(records, OPTIONS)).toEqual([]);
  });
});

describe('rateGap', () => {
  it('is the applied rate relative to the official one', () => {
    expect(rateGap(1.1233, 1.1702)).toBeCloseTo(-0.0401, 4);
    expect(rateGap(1.05, 1)).toBeCloseTo(0.05, 10);
  });
});
