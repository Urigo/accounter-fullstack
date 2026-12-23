import { GraphQLError } from 'graphql';
import { Injector } from 'graphql-modules';
import { Currency } from '../../../shared/enums.js';
import { NoOptionalField, TimelessDateString } from '../../../shared/types/index.js';
import type { IGetTransactionsByIdsResult } from '../../transactions/types.js';
import { FiatExchangeProvider } from '../providers/fiat-exchange.provider.js';
import type { IGetExchangeRatesByDatesResult } from '../types.js';

type ValidatedTransaction = NoOptionalField<IGetTransactionsByIdsResult, 'debit_date'>;

export function defineConversionBaseAndQuote(transactions: Array<IGetTransactionsByIdsResult>) {
  if (transactions.length < 2) {
    throw new GraphQLError('Conversion charges must have at least two ledger records');
  }

  let baseTransaction: ValidatedTransaction | undefined = undefined;
  let quoteTransaction: ValidatedTransaction | undefined = undefined;
  const miscTransactions: ValidatedTransaction[] = [];

  for (const transaction of transactions) {
    if (transaction.is_fee || transaction.source_description?.includes('Fee:')) {
      miscTransactions.push(transaction as ValidatedTransaction);
      continue;
    }

    if (!transaction.debit_date) {
      throw new GraphQLError(`Transaction ID="${transaction.id}" is missing debit date`);
    }

    if (Number(transaction.amount) > 0) {
      if (quoteTransaction) {
        throw new GraphQLError('Conversion charges must have only one quote transaction');
      }
      quoteTransaction = transaction as ValidatedTransaction;
    } else {
      if (baseTransaction) {
        throw new GraphQLError('Conversion charges must have only one base transaction');
      }
      baseTransaction = transaction as ValidatedTransaction;
    }
  }

  if (!baseTransaction || !quoteTransaction) {
    throw new GraphQLError('Conversion charges must have a base and a quote transactions');
  }

  if (baseTransaction.debit_date !== quoteTransaction.debit_date) {
    throw new GraphQLError('Conversion transactions must have matching value dates');
  }

  return { baseTransaction, quoteTransaction, miscTransactions };
}

/**
 * The rate a bank reported on a conversion, expressed from the currency sold to the currency
 * bought: how many units of the bought currency one unit of the sold currency gave.
 *
 * A bank quotes a currency pair one way whichever way the money went (local currency per unit of
 * foreign currency, for both buying and selling the foreign one), so the reported number is either
 * that rate or its inverse. The amounts that actually moved tell which: the one closer to
 * `boughtAmount / soldAmount` is kept. Fees and rounding move that ratio by a few percent at most,
 * far less than the distance between a rate and its inverse. Without usable amounts the reported
 * rate is returned as it is.
 */
export function orientReportedRate(
  reportedRate: number,
  soldAmount: number,
  boughtAmount: number,
): number {
  const actual = Math.abs(boughtAmount) / Math.abs(soldAmount);
  if (!Number.isFinite(actual) || actual === 0 || !Number.isFinite(reportedRate)) {
    return reportedRate;
  }
  if (reportedRate <= 0) {
    return reportedRate;
  }
  const inverse = 1 / reportedRate;
  const distance = (rate: number) => Math.abs(Math.log(rate / actual));
  return distance(inverse) < distance(reportedRate) ? inverse : reportedRate;
}

/** No exchange rate of a currency is known for a date */
export class ExchangeRateNotAvailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExchangeRateNotAvailableError';
  }
}

/** The stored exchange rates have no column for a currency */
export class UnsupportedCurrencyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedCurrencyError';
  }
}

export function getRateForCurrency(
  currencyCode: Currency,
  exchangeRates: IGetExchangeRatesByDatesResult,
  defaultLocalCurrency: Currency,
) {
  if (currencyCode === defaultLocalCurrency) {
    return 1;
  }
  if (
    currencyCode &&
    [
      Currency.Usd,
      Currency.Eur,
      Currency.Gbp,
      Currency.Cad,
      Currency.Jpy,
      Currency.Aud,
      Currency.Sek,
    ].includes(currencyCode)
  ) {
    const currencyKey = currencyCode.toLowerCase() as
      'usd' | 'eur' | 'gbp' | 'cad' | 'jpy' | 'aud' | 'sek';
    const rate = parseFloat(exchangeRates[currencyKey] ?? '');
    if (Number.isNaN(rate)) {
      throw new ExchangeRateNotAvailableError(
        `Exchange rates for date ${exchangeRates.exchange_date}, currency ${currencyCode} not found`,
      );
    }
    return rate;
  }

  throw new UnsupportedCurrencyError(`New account currency ${currencyCode}`);
}

export function getClosestRateForDate(
  date: TimelessDateString,
  rates: Array<IGetExchangeRatesByDatesResult>,
) {
  const sortedRates = rates.sort((a, b) =>
    (b.exchange_date ?? '').localeCompare(a.exchange_date ?? ''),
  );

  const exchangeRate = sortedRates.find(rate => rate.exchange_date && rate.exchange_date <= date);

  if (!exchangeRate) {
    throw new Error(`No exchange rate for date ${date}`);
  }
  return exchangeRate;
}

export function isCryptoCurrency(currency: Currency) {
  return currency === Currency.Grt || currency === Currency.Usdc || currency === Currency.Eth;
}

export async function getFiatExchangeRate(
  injector: Injector,
  timelessDate: TimelessDateString,
  currency: keyof Omit<IGetExchangeRatesByDatesResult, 'exchange_date'>,
) {
  const exchangeRates = await injector
    .get(FiatExchangeProvider)
    .getExchangeRatesByDatesLoader.load(timelessDate);
  if (!exchangeRates?.[currency]) {
    return null;
  }
  return parseFloat(exchangeRates[currency]);
}
