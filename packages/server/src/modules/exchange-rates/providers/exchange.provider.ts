import { Injectable, Scope } from 'graphql-modules';
import { Currency } from '../../../shared/enums.js';
import {
  dateToTimelessDateString,
  timelessDateToTenantInstant,
} from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import type { AdminContext } from '../../admin-context/types.js';
import {
  ExchangeRateNotAvailableError,
  getRateForCurrency,
  isCryptoCurrency,
} from '../helpers/exchange.helper.js';
import { CryptoExchangeProvider } from './crypto-exchange.provider.js';
import { FiatExchangeProvider } from './fiat-exchange.provider.js';

/** The currencies of a business's admin context that a conversion depends on */
export type DefaultCurrencies = Pick<
  AdminContext,
  'defaultLocalCurrency' | 'defaultCryptoConversionFiatCurrency'
>;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class ExchangeProvider {
  constructor(
    private cryptoExchangeProvider: CryptoExchangeProvider,
    private fiatExchangeProvider: FiatExchangeProvider,
    private adminContextProvider: AdminContextProvider,
  ) {}

  /**
   * The rate to convert `baseCurrency` into `quoteCurrency` on `date`.
   *
   * @param date a calendar day, or a point in time (a `transactions.debit_timestamp` or
   * `misc_expenses.value_date`, both Postgres `timestamp` values). Fiat rates are daily, so an
   * instant is mapped to its stored calendar day; crypto rates are sampled by time, so a calendar
   * day is taken as the instant it starts at for the tenant (its midnight in the tenant's timezone).
   * @param currencies the currencies of the business the conversion is for, whose local currency is
   * the pivot of the rates; the session's active business when omitted
   */
  public async getExchangeRates(
    baseCurrency: Currency,
    quoteCurrency: Currency,
    date: TimelessDateString | Date,
    currencies?: DefaultCurrencies,
  ) {
    let rate = 1;

    // if base and quote are the same currency, return rate
    if (baseCurrency === quoteCurrency) {
      return rate;
    }
    const { defaultLocalCurrency, defaultCryptoConversionFiatCurrency } =
      currencies ?? (await this.adminContextProvider.getVerifiedAdminContext());

    const day = typeof date === 'string' ? date : dateToTimelessDateString(date);
    const instant = typeof date === 'string' ? timelessDateToTenantInstant(date) : date;

    // adjust rate and convert to FIAT if base or quote are crypto
    const ifBaseIsCryptoAdjuster = async () => {
      if (isCryptoCurrency(baseCurrency)) {
        const { value } = await this.cryptoExchangeProvider.getCryptoExchangeRateLoader.load({
          cryptoCurrency: baseCurrency,
          date: instant,
        });
        rate = rate * Number(value);
        baseCurrency = defaultCryptoConversionFiatCurrency;
      }
    };
    const ifQuoteIsCryptoAdjuster = async () => {
      if (isCryptoCurrency(quoteCurrency)) {
        const { value } = await this.cryptoExchangeProvider.getCryptoExchangeRateLoader.load({
          cryptoCurrency: quoteCurrency,
          date: instant,
        });
        rate = rate / Number(value);
        quoteCurrency = defaultCryptoConversionFiatCurrency;
      }
    };
    const getFiatRatesPromise = this.fiatExchangeProvider.getExchangeRatesByDatesLoader.load(day);
    const [rates] = await Promise.all([
      getFiatRatesPromise,
      ifBaseIsCryptoAdjuster(),
      ifQuoteIsCryptoAdjuster(),
    ]);

    // adjust rate and convert to local default currency if base or quote are not local
    if (baseCurrency !== defaultLocalCurrency || quoteCurrency !== defaultLocalCurrency) {
      if (!rates) {
        throw new ExchangeRateNotAvailableError(`No exchange rates are stored on or before ${day}`);
      }
      if (baseCurrency !== defaultLocalCurrency) {
        rate = rate * getRateForCurrency(baseCurrency, rates, defaultLocalCurrency);
      }
      if (quoteCurrency !== defaultLocalCurrency) {
        rate = rate / getRateForCurrency(quoteCurrency, rates, defaultLocalCurrency);
      }
    }
    return rate;
  }
}
