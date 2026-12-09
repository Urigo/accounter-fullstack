import { describe, expect, it } from 'vitest';
import { Currency } from '../../../../shared/enums.js';
import type { TimelessDateString } from '../../../../shared/types/index.js';
import { invoicePaymentConversion, rateGap } from '../exchange-rate-gap.helper.js';

/*
 * Amounts are fictional. Signs follow the charge metadata: an expense's documents and transactions
 * are both negative, an income's both positive.
 */

const FLAG_ON = { invoice_payment_currency_diff: true };
const FLAG_OFF = { invoice_payment_currency_diff: false };

function documents(amount: number | null, currency: Currency | null) {
  return { documentsAmount: amount, documentsCurrency: currency };
}

function transactions(
  amount: number | null,
  currency: Currency | null,
  dates: { debit?: TimelessDateString | null; event?: TimelessDateString | null } = {
    debit: '2025-01-15',
  },
) {
  return {
    transactionsAmount: amount,
    transactionsCurrency: currency,
    transactionsMaxDebitDate: dates.debit ?? null,
    transactionsMaxEventDate: dates.event ?? null,
  };
}

describe('invoicePaymentConversion', () => {
  it('reads a flagged charge: invoiced in one currency, paid in another', () => {
    expect(
      invoicePaymentConversion(
        FLAG_ON,
        documents(-100, Currency.Eur),
        transactions(-110, Currency.Usd),
      ),
    ).toEqual({
      from: Currency.Eur,
      to: Currency.Usd,
      fromAmount: 100,
      toAmount: 110,
      date: '2025-01-15',
    });
  });

  it('reads an income the same way', () => {
    expect(
      invoicePaymentConversion(FLAG_ON, documents(1000, Currency.Usd), transactions(3600, Currency.Ils)),
    ).toMatchObject({ from: Currency.Usd, to: Currency.Ils, fromAmount: 1000, toAmount: 3600 });
  });

  it('has nothing for a charge with the switch off, even across currencies', () => {
    expect(
      invoicePaymentConversion(
        FLAG_OFF,
        documents(-100, Currency.Eur),
        transactions(-110, Currency.Usd),
      ),
    ).toBeNull();
    expect(
      invoicePaymentConversion(
        { invoice_payment_currency_diff: null },
        documents(-100, Currency.Eur),
        transactions(-110, Currency.Usd),
      ),
    ).toBeNull();
  });

  it('has nothing for a foreign-currency charge paid in its own currency', () => {
    // a USD invoice paid in USD a few days later: the ledger revalues it between the two dates
    // with an exchange-rate record, which is not a conversion
    expect(
      invoicePaymentConversion(
        FLAG_OFF,
        documents(-324.58, Currency.Usd),
        transactions(-324.58, Currency.Usd),
      ),
    ).toBeNull();
    expect(
      invoicePaymentConversion(
        FLAG_ON,
        documents(-324.58, Currency.Usd),
        transactions(-324.58, Currency.Usd),
      ),
    ).toBeNull();
  });

  it('has nothing when the documents or the transactions are in more than one currency', () => {
    expect(
      invoicePaymentConversion(FLAG_ON, documents(-100, null), transactions(-110, Currency.Usd)),
    ).toBeNull();
    expect(
      invoicePaymentConversion(FLAG_ON, documents(-100, Currency.Eur), transactions(-110, null)),
    ).toBeNull();
  });

  it('has nothing when an amount is missing or zero', () => {
    expect(
      invoicePaymentConversion(FLAG_ON, documents(null, Currency.Eur), transactions(-110, Currency.Usd)),
    ).toBeNull();
    expect(
      invoicePaymentConversion(FLAG_ON, documents(0, Currency.Eur), transactions(-110, Currency.Usd)),
    ).toBeNull();
    expect(
      invoicePaymentConversion(FLAG_ON, documents(-100, Currency.Eur), transactions(0, Currency.Usd)),
    ).toBeNull();
  });

  it('has nothing when the payment goes the other way from the documents', () => {
    expect(
      invoicePaymentConversion(FLAG_ON, documents(-100, Currency.Eur), transactions(110, Currency.Usd)),
    ).toBeNull();
  });

  it('dates the payment by its debit date, else its event date', () => {
    expect(
      invoicePaymentConversion(
        FLAG_ON,
        documents(-100, Currency.Eur),
        transactions(-110, Currency.Usd, { debit: '2025-01-17', event: '2025-01-15' }),
      )?.date,
    ).toBe('2025-01-17');
    expect(
      invoicePaymentConversion(
        FLAG_ON,
        documents(-100, Currency.Eur),
        transactions(-110, Currency.Usd, { event: '2025-01-15' }),
      )?.date,
    ).toBe('2025-01-15');
    expect(
      invoicePaymentConversion(
        FLAG_ON,
        documents(-100, Currency.Eur),
        transactions(-110, Currency.Usd, {}),
      ),
    ).toBeNull();
  });
});

describe('rateGap', () => {
  it('is positive when more was paid than the official rate asks', () => {
    expect(rateGap(1.1, 1.05)).toBeCloseTo(0.047_619, 5);
  });

  it('is negative when less was paid', () => {
    expect(rateGap(1.0, 1.05)).toBeCloseTo(-0.047_619, 5);
  });
});
