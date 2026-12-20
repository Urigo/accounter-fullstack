import type { Injector } from 'graphql-modules';
import type { Currency } from '../../../shared/enums.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { ExchangeProvider } from '../../exchange-rates/providers/exchange.provider.js';
import { buildSecurityBusinessName } from '../../foreign-securities/helpers/security-business-name.helper.js';
import {
  marketPriceCurrency,
  marketUnitPrice,
} from '../../foreign-securities/helpers/security-market-price.helper.js';
import {
  loadedSeriesExchangeSource,
  resolveSeriesExchanges,
} from '../../foreign-securities/helpers/security-series-exchange.helper.js';
import { ForeignSecuritiesProvider } from '../../foreign-securities/providers/foreign-securities.provider.js';
import { SecurityBusinessesProvider } from '../../foreign-securities/providers/security-businesses.provider.js';
import { SecurityMarketPricesProvider } from '../../foreign-securities/providers/security-market-prices.provider.js';
import { SecurityPricesProvider } from '../../foreign-securities/providers/security-prices.provider.js';
import {
  holdingCurrencyOf,
  type SecurityFairValueInput,
  type SecurityMarketPriceGap,
  type SecurityMarketPriceInput,
} from './securities-fair-value-ledger.helper.js';

/**
 * The owner's Marketable securities, each with its execution history, the price entered for the
 * measurement date and, when none was, the bank's market price on or before it: what the fair
 * value charge measures and the year-end prices screen lists.
 * Long-Term Investments securities stay at cost and are left out.
 */
export async function loadSecuritiesFairValueInputs(
  injector: Injector,
  ownerId: string,
  measurementDate: TimelessDateString,
): Promise<SecurityFairValueInput[]> {
  const [securityBusinesses, executionsByBusinessId, prices] = await Promise.all([
    injector.get(SecurityBusinessesProvider).getAllSecurityBusinesses(),
    injector.get(ForeignSecuritiesProvider).getExecutionsBySecurityBusiness(),
    injector.get(SecurityPricesProvider).getPricesByOwnerAndDate(ownerId, measurementDate),
  ]);

  // only this owner's securities: the read scope may span several businesses
  const marketPrices = injector.get(SecurityMarketPricesProvider);
  // a fund series exchange carries lots in from an old series, tradable or not
  const seriesExchangeSource = loadedSeriesExchangeSource(
    securityBusinesses
      .filter(security => security.owner_id === ownerId)
      .map(security =>
        (executionsByBusinessId.get(security.id) ?? []).filter(
          execution => execution.owner_id === ownerId,
        ),
      ),
  );
  return Promise.all(
    securityBusinesses
      .filter(security => security.owner_id === ownerId && security.is_tradable)
      .map(async (security): Promise<SecurityFairValueInput> => {
        const price = prices.get(security.id);
        const history = (executionsByBusinessId.get(security.id) ?? []).filter(
          execution => execution.owner_id === ownerId,
        );
        // the bank's price is the fallback: read only when none was entered and there is a history
        let marketPrice: SecurityMarketPriceInput | null = null;
        let marketPriceGap: SecurityMarketPriceGap | null = null;
        if (!price && history.length > 0) {
          const market = await marketPrices.getMarketPrice(security, measurementDate);
          if (market) {
            marketPrice = {
              price: marketUnitPrice(market),
              currency: marketPriceCurrency(market.currencyCode),
              date: market.date,
              splitAdjustmentConfirmed: market.splitAdjustmentConfirmed,
            };
          } else {
            // none on or before the date: find out why, for the message
            const gap = await marketPrices.getMarketPriceGap(security, measurementDate);
            marketPriceGap = { hasBankKey: gap.hasPoalimKey, firstPriceAfter: gap.firstPriceAfter };
          }
        }
        const input: SecurityFairValueInput = {
          securityBusinessId: security.id,
          name: buildSecurityBusinessName({
            isin: security.isin,
            engName: security.eng_name,
            symbol: security.symbol,
          }),
          currencyCode: (security.currency_code as Currency | null) ?? null,
          history,
          price: price
            ? { price: Number(price.price), currency: price.currency as Currency }
            : null,
          marketPrice,
          marketPriceGap,
        };
        const currency = holdingCurrencyOf(input);
        if (currency && history.length > 0) {
          input.seriesExchanges = await resolveSeriesExchanges(
            history,
            currency,
            seriesExchangeSource,
          );
        }
        return input;
      }),
  );
}

/**
 * The holding currencies' rates to the local currency on the measurement date. A rate that cannot
 * be fetched is left out: the measurement reports it per security.
 */
export async function loadFairValueRates(
  injector: Injector,
  inputs: readonly SecurityFairValueInput[],
  measurementDate: TimelessDateString,
  defaultLocalCurrency: Currency,
): Promise<Map<Currency, number>> {
  const currencies = new Set(
    inputs.map(holdingCurrencyOf).filter((currency): currency is Currency => !!currency),
  );
  const rates = new Map<Currency, number>();
  await Promise.all(
    [...currencies].map(async currency => {
      if (currency === defaultLocalCurrency) {
        rates.set(currency, 1);
        return;
      }
      try {
        rates.set(
          currency,
          await injector
            .get(ExchangeProvider)
            .getExchangeRates(currency, defaultLocalCurrency, measurementDate),
        );
      } catch {
        // reported per security by the measurement
      }
    }),
  );
  return rates;
}
