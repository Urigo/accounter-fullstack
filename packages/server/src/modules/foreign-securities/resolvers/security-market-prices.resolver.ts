import { GraphQLError } from 'graphql';
import { formatFinancialAmount } from '../../../shared/helpers/amount.js';
import { compareTimelessDates } from '../../../shared/helpers/timeless-date.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import {
  ExchangeRateNotAvailableError,
  UnsupportedCurrencyError,
} from '../../exchange-rates/helpers/exchange.helper.js';
import { ExchangeProvider } from '../../exchange-rates/providers/exchange.provider.js';
import {
  marketPriceCurrency,
  marketUnitPrice,
  marketValueOf,
  quantityOnDate,
} from '../helpers/security-market-price.helper.js';
import { SecurityBusinessesProvider } from '../providers/security-businesses.provider.js';
import { SecurityMarketPricesProvider } from '../providers/security-market-prices.provider.js';
import type { ForeignSecuritiesModule } from '../types.js';

export const securityMarketPricesResolvers: ForeignSecuritiesModule.Resolvers = {
  SecurityBusiness: {
    marketPrice: (securityBusiness, { date }, { injector }) =>
      injector.get(SecurityMarketPricesProvider).getMarketPrice(securityBusiness, date),
    marketPriceHistory: (securityBusiness, { from, to }, { injector }) => {
      if (compareTimelessDates(from, to) > 0) {
        throw new GraphQLError(`The price history range starts (${from}) after it ends (${to})`, {
          extensions: { code: 'BAD_USER_INPUT' },
        });
      }
      return injector
        .get(SecurityMarketPricesProvider)
        .getMarketPriceHistory(securityBusiness, from, to);
    },
  },
  SecurityPosition: {
    marketValue: async (position, { date }, { injector }) => {
      const securityBusiness = await injector
        .get(SecurityBusinessesProvider)
        .getSecurityBusinessByIdLoader.load(position.id);
      const { price, shares } = securityBusiness
        ? await injector
            .get(SecurityMarketPricesProvider)
            .getMarketValue(securityBusiness, position.executions, date)
        : { price: null, shares: [] };
      return {
        id: `${position.id}:${date}`,
        date,
        quantity: quantityOnDate(position.executions, date),
        price,
        shares,
      };
    },
  },
  SecurityMarketValue: {
    splitAdjustmentConfirmed: marketValue => marketValue.shares.every(share => share.confirmed),
    value: marketValue => {
      const value = marketValueOf(marketValue.shares, marketValue.price);
      return value ? formatFinancialAmount(value.amount, value.currency) : null;
    },
    localValue: async (marketValue, _, { injector }) => {
      const value = marketValueOf(marketValue.shares, marketValue.price);
      if (!value) {
        return null;
      }
      const { defaultLocalCurrency } = await injector
        .get(AdminContextProvider)
        .getVerifiedAdminContext();
      try {
        const rate = await injector
          .get(ExchangeProvider)
          .getExchangeRates(value.currency, defaultLocalCurrency, marketValue.date);
        return formatFinancialAmount(value.amount * rate, defaultLocalCurrency);
      } catch (error) {
        // no rate stored by then, or a currency the stored rates have no column for
        if (
          error instanceof ExchangeRateNotAvailableError ||
          error instanceof UnsupportedCurrencyError
        ) {
          return null;
        }
        throw error;
      }
    },
  },
  SecurityMarketPrice: {
    // The table only holds 1 or 100 (a check constraint); null was read as 1
    currencyDivider: price => Math.round(price.currencyDivider),
    unitPrice: price => {
      const currency = marketPriceCurrency(price.currencyCode);
      return currency ? formatFinancialAmount(marketUnitPrice(price), currency) : null;
    },
  },
};
