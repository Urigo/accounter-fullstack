import { Currency } from '../../gql/schema-types.js';
import { formatAmountWithCurrency, joinAmounts } from '../../helpers/currency.js';
import { formatStringifyAmount } from '../../helpers/numbers.js';

/**
 * An amount the way the rest of the app writes it. A NetSuite account also has currencies that
 * Accounter does not keep: those show their code.
 */
export function formatNetSuiteAmount(amount: number, currency: string | null | undefined): string {
  if (isKnownCurrency(currency)) {
    return formatAmountWithCurrency(amount, currency);
  }
  return [currency, formatStringifyAmount(amount)].filter(Boolean).join(' ');
}

function isKnownCurrency(code: string | null | undefined): code is Currency {
  return Object.values(Currency).some(currency => currency === code);
}

/** The sums, one for each currency: `₪ 120.00 + $ 30.00`. */
export function formatNetSuiteTotals(
  amounts: ReadonlyArray<{ readonly amount: number; readonly currency: string }>,
): string {
  return joinAmounts(
    sumByCurrency(amounts).map(({ amount, currency }) => formatNetSuiteAmount(amount, currency)),
  );
}

export function sumByCurrency(
  amounts: ReadonlyArray<{ readonly amount: number; readonly currency: string }>,
): Array<{ amount: number; currency: string }> {
  const totals = new Map<string, number>();
  for (const { amount, currency } of amounts) {
    totals.set(currency, (totals.get(currency) ?? 0) + amount);
  }
  return [...totals].map(([currency, amount]) => ({
    currency,
    amount: Math.round(amount * 100) / 100,
  }));
}
