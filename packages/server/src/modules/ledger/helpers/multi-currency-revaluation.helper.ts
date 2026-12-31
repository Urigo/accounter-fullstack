import { Currency } from '../../../shared/enums.js';
import { formatStringifyAmount } from '../../../shared/helpers/index.js';
import type { RawBusinessTransactionsSum } from '../../../shared/types/index.js';

/** Below this, an amount is a rounding remainder, not a balance to revalue */
const MIN_AMOUNT = 0.005;

/** One foreign currency of a revalued balance: the balance held in it and its rate on the date */
export type RevaluedCurrencyBalance = {
  currency: Currency;
  /** Credit minus debit, in the currency */
  balance: number;
  /** Local currency per unit, on the revaluation date */
  rate: number;
};

export type MultiCurrencyRevaluation = {
  /**
   * The carrying local balance less the foreign balances at the date's rates (the sign of
   * `cumulativeLocal - cumulativeForeign * rate` of the account revaluation): positive means the
   * entity is credited too much and is debited the difference
   */
  diff: number;
  /** The foreign currencies the entity holds a balance in, with their rates */
  currencies: RevaluedCurrencyBalance[];
  /** Currencies the entity holds a balance in that have no rate: no revaluation without them */
  missingRates: Currency[];
};

/**
 * The foreign currencies an entity holds a balance in, by its ledger sums: those with a balance of
 * at least `MIN_AMOUNT`
 */
export function getHeldForeignCurrencies(
  sums: RawBusinessTransactionsSum,
  localCurrency: Currency,
): Currency[] {
  return Object.values(Currency).filter(
    currency => currency !== localCurrency && Math.abs(sums[currency]?.total ?? 0) >= MIN_AMOUNT,
  );
}

/**
 * The year-end revaluation of an entity whose balance may be held in several foreign currencies,
 * such as a tax category flagged `revalue_at_year_end`. Its local balance is revalued to the sum
 * of its foreign balances at the rates of the revaluation date.
 *
 * The whole local balance is taken to be the carrying value of the foreign balances, as in the
 * revaluation of a financial account: the local-currency records of such an entity are exchange
 * differences of its foreign balances and its earlier revaluations, not a local balance of its own.
 */
export function getMultiCurrencyRevaluation(
  sums: RawBusinessTransactionsSum,
  localCurrency: Currency,
  rates: ReadonlyMap<Currency, number>,
): MultiCurrencyRevaluation {
  const currencies: RevaluedCurrencyBalance[] = [];
  const missingRates: Currency[] = [];
  for (const currency of getHeldForeignCurrencies(sums, localCurrency)) {
    const rate = rates.get(currency);
    if (!rate) {
      missingRates.push(currency);
      continue;
    }
    currencies.push({ currency, balance: sums[currency].total, rate });
  }

  const revaluedLocalBalance = currencies.reduce(
    (total, { balance, rate }) => total + balance * rate,
    0,
  );
  return {
    diff: missingRates.length ? 0 : sums[localCurrency].total - revaluedLocalBalance,
    currencies,
    missingRates,
  };
}

/** Whether a revaluation difference is large enough to book */
export function isRevaluationToBook(diff: number): boolean {
  return Math.abs(diff) >= MIN_AMOUNT;
}

/** The balances and rates a revaluation entry was computed from, for its description */
export function describeRevaluedCurrencies(currencies: readonly RevaluedCurrencyBalance[]): string {
  return currencies
    .map(({ currency, balance, rate }) => `${currency} ${formatStringifyAmount(balance)} @ ${rate}`)
    .join(', ');
}
