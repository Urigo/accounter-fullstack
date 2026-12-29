import type { Injector } from 'graphql-modules';
import type { Currency } from '../../../shared/enums.js';
import {
  compareTimelessDates,
  differenceInTimelessDays,
  todayTimelessDate,
} from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { AdminContext } from '../../admin-context/types.js';
import {
  ExchangeRateNotAvailableError,
  getRateForCurrency,
  isCryptoCurrency,
  UnsupportedCurrencyError,
} from '../../exchange-rates/helpers/exchange.helper.js';
import { ExchangeProvider } from '../../exchange-rates/providers/exchange.provider.js';
import { FiatExchangeProvider } from '../../exchange-rates/providers/fiat-exchange.provider.js';

/**
 * The most days the last rate on or before a date may be older than it. Rates are not published on
 * weekends and holidays, so a year end takes the last one before it; an older one is a gap in the
 * stored rates.
 */
export const MAX_YEAR_END_RATE_AGE_DAYS = 7;

/**
 * Why there is no exchange rate of a currency to the local one that a period ending on `date` can
 * be closed at, or `null` when there is.
 *
 * A generation takes the latest rate stored on or before the date, however old. That is the date's
 * own rate only once the date has passed and the rates up to it are stored: before that, the
 * ledger is computed at an earlier day's rate, and nothing says so.
 */
export async function yearEndRateIssue(
  injector: Injector,
  currency: Currency,
  date: TimelessDateString,
  {
    defaultLocalCurrency,
    defaultCryptoConversionFiatCurrency,
  }: Pick<AdminContext, 'defaultLocalCurrency' | 'defaultCryptoConversionFiatCurrency'>,
): Promise<string | null> {
  if (currency === defaultLocalCurrency) {
    return null;
  }
  const today = todayTimelessDate();
  if (compareTimelessDates(date, today) > 0) {
    return `There is no ${currency} exchange rate for ${date} yet: the date has not passed`;
  }
  const none = `No ${currency} exchange rate is stored for ${date}`;
  if (isCryptoCurrency(currency)) {
    try {
      await injector
        .get(ExchangeProvider)
        .getExchangeRates(currency, defaultCryptoConversionFiatCurrency, date);
    } catch (error) {
      return missingRate(error, none);
    }
    // priced in a fiat currency, whose own rate then converts it
    return yearEndRateIssue(injector, defaultCryptoConversionFiatCurrency, date, {
      defaultLocalCurrency,
      defaultCryptoConversionFiatCurrency,
    });
  }

  const loader = injector.get(FiatExchangeProvider).getExchangeRatesByDatesLoader;
  const [rates, latest] = await Promise.all([loader.load(date), loader.load(today)]);
  if (!rates?.exchange_date) {
    return none;
  }
  try {
    getRateForCurrency(currency, rates, defaultLocalCurrency);
  } catch (error) {
    return missingRate(error, none);
  }
  if (rates.exchange_date === date) {
    return null;
  }
  // the last one before the date for sure only when a later one is stored too
  const isLastBefore = !!latest?.exchange_date && latest.exchange_date > date;
  return isLastBefore &&
    differenceInTimelessDays(date, rates.exchange_date) <= MAX_YEAR_END_RATE_AGE_DAYS
    ? null
    : `The latest stored exchange rates before ${date} are of ${rates.exchange_date}: the ${currency} rate for ${date} is not stored`;
}

function missingRate(error: unknown, issue: string): string {
  if (error instanceof ExchangeRateNotAvailableError || error instanceof UnsupportedCurrencyError) {
    return issue;
  }
  throw error;
}
