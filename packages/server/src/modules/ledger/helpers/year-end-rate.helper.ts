import type { Injector } from 'graphql-modules';
import type { Currency } from '../../../shared/enums.js';
import { differenceInTimelessDays, todayTimelessDate } from '../../../shared/helpers/index.js';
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
import { isYearEndEstimate, latestKnownDate } from './year-end-estimate.helper.js';

/**
 * The most days the last rate on or before a date may be older than it. Rates are not published on
 * weekends and holidays, so a year end takes the last one before it; an older one is a gap in the
 * stored rates.
 */
export const MAX_YEAR_END_RATE_AGE_DAYS = 7;

/** What is wrong with a value of a period's end, or `null` when it is there */
export type YearEndValueIssue = {
  /** A sentence for the user */
  issue: string;
  /**
   * The value is not known yet because the period has not ended, and an earlier one stands in for
   * it: the issue says of which date
   */
  estimated: boolean;
} | null;

/**
 * Why there is no exchange rate of a currency to the local one that a period ending on `date` can
 * be closed at, or `null` when there is.
 *
 * A generation takes the latest rate stored on or before the date, however old. That is the date's
 * own rate only once the date has passed and the rates up to it are stored: before that, the
 * ledger is computed at an earlier day's rate, which makes it an estimate.
 */
export async function yearEndRateIssue(
  injector: Injector,
  currency: Currency,
  date: TimelessDateString,
  {
    defaultLocalCurrency,
    defaultCryptoConversionFiatCurrency,
  }: Pick<AdminContext, 'defaultLocalCurrency' | 'defaultCryptoConversionFiatCurrency'>,
): Promise<YearEndValueIssue> {
  if (currency === defaultLocalCurrency) {
    return null;
  }
  const none = noRateIssue(currency, date);
  const knownDate = latestKnownDate(date);
  if (isCryptoCurrency(currency)) {
    try {
      await injector
        .get(ExchangeProvider)
        .getExchangeRates(currency, defaultCryptoConversionFiatCurrency, knownDate);
    } catch (error) {
      return missingRate(error, none);
    }
    // priced in a fiat currency, whose own rate then converts it
    const fiatIssue = await yearEndRateIssue(injector, defaultCryptoConversionFiatCurrency, date, {
      defaultLocalCurrency,
      defaultCryptoConversionFiatCurrency,
    });
    return knownDate === date || (fiatIssue && !fiatIssue.estimated)
      ? fiatIssue
      : estimatedRate(currency, date, knownDate);
  }

  const loader = injector.get(FiatExchangeProvider).getExchangeRatesByDatesLoader;
  const [rates, latest] = await Promise.all([
    loader.load(knownDate),
    loader.load(todayTimelessDate()),
  ]);
  if (!rates?.exchange_date) {
    return { issue: none, estimated: false };
  }
  try {
    getRateForCurrency(currency, rates, defaultLocalCurrency);
  } catch (error) {
    return missingRate(error, none);
  }
  if (rates.exchange_date === date) {
    return null;
  }
  if (isYearEndEstimate(date)) {
    return estimatedRate(currency, date, rates.exchange_date);
  }
  // the last one before the date for sure only when a later one is stored too
  const isLastBefore = !!latest?.exchange_date && latest.exchange_date > date;
  return isLastBefore &&
    differenceInTimelessDays(date, rates.exchange_date) <= MAX_YEAR_END_RATE_AGE_DAYS
    ? null
    : {
        issue: rateGapIssue(currency, date, rates.exchange_date),
        estimated: false,
      };
}

function estimatedRate(
  currency: Currency,
  date: TimelessDateString,
  usedDate: TimelessDateString,
): YearEndValueIssue {
  return { issue: estimatedRateIssue(currency, date, usedDate), estimated: true };
}

function noRateIssue(currency: Currency, date: TimelessDateString): string {
  return `No ${currency} exchange rate is stored for ${date}`;
}

function rateGapIssue(
  currency: Currency,
  date: TimelessDateString,
  lastDate: TimelessDateString,
): string {
  return `The latest stored exchange rates before ${date} are of ${lastDate}: the ${currency} rate for ${date} is not stored`;
}

function estimatedRateIssue(
  currency: Currency,
  date: TimelessDateString,
  usedDate: TimelessDateString,
): string {
  return `There is no ${currency} exchange rate for ${date} yet: the one of ${usedDate} is used`;
}

function missingRate(error: unknown, issue: string): YearEndValueIssue {
  if (error instanceof ExchangeRateNotAvailableError || error instanceof UnsupportedCurrencyError) {
    return { issue, estimated: false };
  }
  throw error;
}
