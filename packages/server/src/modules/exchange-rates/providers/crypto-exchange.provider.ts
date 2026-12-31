import DataLoader from 'dataloader';
import { format, subHours } from 'date-fns';
import { GraphQLError } from 'graphql';
import { Injectable, Scope } from 'graphql-modules';
import { sql } from '@pgtyped/runtime';
import { Currency } from '../../../shared/enums.js';
import { findByKeys } from '../../../shared/helpers/batch-results.js';
import { isReadOnlyAuth } from '../../../shared/helpers/read-only-role.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { CoinMarketCapProvider } from '../../app-providers/coinmarketcap.js';
import { TenantAwareDBClient } from '../../app-providers/tenant-db-client.js';
import { isReadOnlyAccess } from '../../auth/helpers/read-only-access.helper.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import {
  IGetCryptoCurrenciesBySymbolQuery,
  IGetCryptoCurrenciesBySymbolResult,
  IGetRateByCurrencyAndDateQuery,
  IGetRateByCurrencyAndDateResult,
  IGetStoredUsdRatesQuery,
  IInsertRatesParams,
  IInsertRatesQuery,
} from '../types.js';

const getRateByCurrencyAndDate = sql<IGetRateByCurrencyAndDateQuery>`
    SELECT *
    FROM accounter_schema.crypto_exchange_rates
    WHERE coin_symbol = $currency
    AND date = $date;`;

// Read-only: the latest stored USD rate of each coin on or before each day. A coin and day with no
// stored rate gets no row. (No semicolons in comments: pgtyped reads one as the end of the query.)
const getStoredUsdRates = sql<IGetStoredUsdRatesQuery>`
    SELECT k.coin, to_char(k.day, 'YYYY-MM-DD') AS day, r.value
    FROM unnest($coins::text[], $days::date[]) AS k(coin, day)
    CROSS JOIN LATERAL (
      SELECT cer.value
      FROM accounter_schema.crypto_exchange_rates cer
      WHERE cer.coin_symbol::text = k.coin
        AND cer.against = 'USD'
        AND cer.date <= k.day
      ORDER BY cer.date DESC
      LIMIT 1
    ) r;`;

const insertRates = sql<IInsertRatesQuery>`
  INSERT INTO accounter_schema.crypto_exchange_rates (date, coin_symbol, value, against, sample_date)
  VALUES $$rates(date!, currency!, value!, against, sampleDate!)
  ON CONFLICT (date, coin_symbol, against) DO UPDATE
  SET value = EXCLUDED.value
  RETURNING *;
`;

const getCryptoCurrenciesBySymbol = sql<IGetCryptoCurrenciesBySymbolQuery>`
    SELECT *
    FROM accounter_schema.crypto_currencies
    WHERE symbol in $$currencySymbols;`;

@Injectable({
  scope: Scope.Operation,
  global: true,
})
export class CryptoExchangeProvider {
  constructor(
    private db: TenantAwareDBClient,
    private adminContextProvider: AdminContextProvider,
    private coinMarketCap: CoinMarketCapProvider,
    private authContextProvider: AuthContextProvider,
  ) {}

  private async getCryptoExchangeRatesFromDB(currency: string, date: Date) {
    return getRateByCurrencyAndDate.run({ currency, date }, this.db);
  }

  private async addRates(rates: IInsertRatesParams['rates']) {
    this.clearCache();
    return insertRates.run({ rates }, this.db);
  }

  private addCryptoRateLoader = new DataLoader(
    (
      keys: readonly {
        date: Date;
        currency: string;
        against?: Currency;
        value: number;
        sampleDate: Date;
      }[],
    ) => this.addRates(keys.map(rate => ({ ...rate, against: rate.against ?? null }))),
    {
      cache: false,
    },
  );

  private async getCryptoCurrenciesBySymbol(
    symbols: readonly string[],
  ): Promise<Array<IGetCryptoCurrenciesBySymbolResult | undefined>> {
    const currencies = await getCryptoCurrenciesBySymbol.run(
      {
        currencySymbols: symbols,
      },
      this.db,
    );
    return findByKeys(symbols, currencies, currency => currency.symbol);
  }

  private getCryptoCurrenciesBySymbolLoader = new DataLoader((symbols: readonly string[]) =>
    this.getCryptoCurrenciesBySymbol(symbols),
  );

  private async getCryptoExchangeRatesFromAPI(currencySymbol: string, date: Date) {
    // Fetch CoinMarketCap id from DB
    const currencyInfo = await this.getCryptoCurrenciesBySymbolLoader.load(currencySymbol);
    if (!currencyInfo) {
      throw new GraphQLError(`No data found for crypto currency ${currencySymbol}`);
    }
    const coinmarketcapId = currencyInfo?.coinmarketcap_id;
    if (!coinmarketcapId) {
      throw new GraphQLError(`No CoinMarketCap id found for crypto currency ${currencySymbol}`);
    }

    const fromDate = subHours(date, 23);
    const from = Math.floor(fromDate.getTime() / 1000);
    const to = Math.floor(date.getTime() / 1000);

    const ratesObject = await this.coinMarketCap.getExchangeRates(coinmarketcapId, {
      fromTimeStamp: from,
      toTimeStamp: to,
    });

    let timestamp: number | undefined = undefined;
    let rate: number | undefined = undefined;

    for (const [rawTimestamp, rateData] of Object.entries<{ c?: Array<number> } | undefined>(
      ratesObject,
    )) {
      const newTimestamp = Number(rawTimestamp);
      if (newTimestamp <= to && rateData?.c?.[0]) {
        if (!timestamp || !rate) {
          timestamp = newTimestamp;
          rate = rateData.c[0];
        }
        if (newTimestamp > timestamp) {
          timestamp = newTimestamp;
          rate = rateData.c[0];
        }
      }
    }

    if (!rate || !timestamp) {
      throw new GraphQLError(`No suitable rate of ${currencySymbol} found in CoinMarketCap`);
    }

    const sampleDate = new Date(timestamp * 1000);
    const { defaultCryptoConversionFiatCurrency } =
      await this.adminContextProvider.getVerifiedAdminContext();

    // Keep the rate, unless the caller may only read
    if (!(await isReadOnlyAccess(this.authContextProvider))) {
      await this.addCryptoRateLoader.load({
        date,
        currency: currencySymbol,
        value: rate,
        against: defaultCryptoConversionFiatCurrency,
        sampleDate,
      });
    }

    return rate;
  }

  public getCryptoExchangeRateLoader = new DataLoader<
    { cryptoCurrency: string; date: Date; against?: Currency },
    IGetRateByCurrencyAndDateResult,
    string
  >(
    async keys => {
      const { defaultCryptoConversionFiatCurrency } =
        await this.adminContextProvider.getVerifiedAdminContext();
      const rates = await Promise.all(
        keys.map(
          async ({ cryptoCurrency, date, against = defaultCryptoConversionFiatCurrency }) => {
            // Fetch from DB first
            const res = await this.getCryptoExchangeRatesFromDB(cryptoCurrency, date);
            if (res.length > 0) {
              return res[0];
            }
            // If not found in DB, fetch from API. Not for a read-only member, whose reads call no
            // outside service: a rate that is not stored is missing.
            const rate = isReadOnlyAuth(await this.authContextProvider.getAuthContext())
              ? null
              : await this.getCryptoExchangeRatesFromAPI(cryptoCurrency, date);
            if (rate == null) {
              return new GraphQLError(
                `No data found for ${cryptoCurrency} on ${format(date, 'dd-MM-yyyy')}`,
              );
            }
            return {
              date,
              coin_symbol: cryptoCurrency,
              value: rate.toString(),
              against,
            } as IGetRateByCurrencyAndDateResult;
          },
        ),
      );
      return rates;
    },
    {
      cacheKeyFn: ({ cryptoCurrency, date, against }) =>
        `${cryptoCurrency}-${date.getTime()}-${against}`,
    },
  );

  private async getStoredUsdRates(
    keys: readonly { coin: string; date: TimelessDateString }[],
  ): Promise<Array<number | null>> {
    const rows = await getStoredUsdRates.run(
      { coins: keys.map(key => key.coin), days: keys.map(key => key.date) },
      this.db,
    );
    const values = new Map(rows.map(row => [`${row.coin}|${row.day}`, Number(row.value)]));
    return keys.map(key => values.get(`${key.coin}|${key.date}`) ?? null);
  }

  /**
   * The latest stored rate of a coin against USD on or before a day, or null when none is stored.
   * Unlike `getCryptoExchangeRateLoader` it only reads: it never calls CoinMarketCap or inserts
   * rates, and it does not depend on the tenant's default conversion currency. For reports.
   */
  public getStoredUsdRateLoader = new DataLoader<
    { coin: string; date: TimelessDateString },
    number | null,
    string
  >(keys => this.getStoredUsdRates(keys), {
    cacheKeyFn: ({ coin, date }) => `${coin}|${date}`,
  });

  public clearCache() {
    this.getCryptoCurrenciesBySymbolLoader.clearAll();
    this.getCryptoExchangeRateLoader.clearAll();
    this.getStoredUsdRateLoader.clearAll();
  }
}
