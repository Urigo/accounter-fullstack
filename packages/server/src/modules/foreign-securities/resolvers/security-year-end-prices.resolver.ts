import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import type { Currency } from '../../../shared/enums.js';
import { formatFinancialAmount } from '../../../shared/helpers/amount.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import {
  loadFairValueRates,
  loadSecuritiesFairValueInputs,
} from '../../ledger/helpers/securities-fair-value-inputs.helper.js';
import {
  assessYearEndHoldings,
  fairValueDates,
  pickFairValuePrice,
  priceSourcesDeviation,
  usableEodPrice,
  usableMarketPrice,
  type YearEndHolding,
} from '../../ledger/helpers/securities-fair-value-ledger.helper.js';
import { SecurityBusinessesProvider } from '../providers/security-businesses.provider.js';
import { SecurityPricesProvider } from '../providers/security-prices.provider.js';
import type { ForeignSecuritiesModule, SecuritiesYearEndPricesProto } from '../types.js';

function assertYear(year: number): void {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new GraphQLError(`Year ${year} is not a valid year`, {
      extensions: { code: 'BAD_USER_INPUT' },
    });
  }
}

async function loadYearEndPrices(
  injector: Injector,
  year: number,
): Promise<SecuritiesYearEndPricesProto> {
  const { ownerId, defaultLocalCurrency } = await injector
    .get(AdminContextProvider)
    .getVerifiedAdminContext();
  const { measurementDate } = fairValueDates(year);
  const inputs = await loadSecuritiesFairValueInputs(injector, ownerId, measurementDate);
  const holdings = assessYearEndHoldings(inputs, measurementDate);
  // the rates the charge converts at
  const rates = await loadFairValueRates(
    injector,
    holdings.map(holding => holding.input),
    measurementDate,
    defaultLocalCurrency,
  );
  return {
    year,
    date: measurementDate,
    localCurrency: defaultLocalCurrency,
    holdings: holdings.map(holding => ({
      ...holding,
      rate: holding.currency ? (rates.get(holding.currency) ?? null) : null,
      localCurrency: defaultLocalCurrency,
    })),
  };
}

/** Units × the price the charge measures the holding at, in that price's currency; null without one */
function fairValueOf({
  input,
  units,
  measurementDate,
}: YearEndHolding): { amount: number; currency: Currency } | null {
  const price = pickFairValuePrice(input, measurementDate);
  return 'issue' in price || units == null
    ? null
    : { amount: units * price.price, currency: price.currency };
}

export const securityYearEndPricesResolvers: ForeignSecuritiesModule.Resolvers = {
  Query: {
    securitiesYearEndPrices: async (_, { year }, { injector }) => {
      assertYear(year);
      return loadYearEndPrices(injector, year);
    },
  },
  Mutation: {
    setSecuritiesYearEndPrices: async (_, { year, prices }, { injector }) => {
      assertYear(year);
      const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
      const securities = await Promise.all(
        prices.map(({ securityId }) =>
          injector.get(SecurityBusinessesProvider).getSecurityBusinessByIdLoader.load(securityId),
        ),
      );
      for (const [index, { securityId, price }] of prices.entries()) {
        if (securities[index]?.owner_id !== ownerId) {
          throw new GraphQLError(`Business ID="${securityId}" is not a security of this business`, {
            extensions: { code: 'BAD_USER_INPUT' },
          });
        }
        if (price != null && (!Number.isFinite(price) || price < 0)) {
          throw new GraphQLError('A security price must be a non-negative number', {
            extensions: { code: 'BAD_USER_INPUT' },
          });
        }
      }
      const { measurementDate } = fairValueDates(year);
      await injector.get(SecurityPricesProvider).setPrices(
        measurementDate,
        prices.map(({ securityId, price, currency }) => ({
          securityBusinessId: securityId,
          price: price ?? null,
          currency,
        })),
      );
      return loadYearEndPrices(injector, year);
    },
  },
  SecuritiesYearEndPrices: {
    year: ({ year }) => year,
    date: ({ date }) => date,
    localCurrency: ({ localCurrency }) => localCurrency,
    holdings: ({ holdings }) => holdings,
  },
  SecurityYearEndHolding: {
    id: ({ input }) => input.securityBusinessId,
    security: async ({ input }, _, { injector }) => {
      const security = await injector
        .get(SecurityBusinessesProvider)
        .getSecurityBusinessByIdLoader.load(input.securityBusinessId);
      if (!security) {
        throw new GraphQLError(`Security ID="${input.securityBusinessId}" not found`);
      }
      return security;
    },
    units: ({ units }) => units,
    currency: ({ currency }) => currency,
    cost: ({ costForeign, currency }) =>
      costForeign == null || !currency ? null : formatFinancialAmount(costForeign, currency),
    price: ({ input }) =>
      input.price ? formatFinancialAmount(input.price.price, input.price.currency) : null,
    priceSource: ({ input, measurementDate }) => {
      const price = pickFairValuePrice(input, measurementDate);
      if ('issue' in price) {
        return null;
      }
      return price.source === 'MANUAL'
        ? 'MANUAL'
        : price.source === 'EOD'
          ? 'EOD_PROVIDER'
          : 'BANK';
    },
    bankPrice: ({ input, measurementDate }) => {
      const market = input.price ? null : usableMarketPrice(input, measurementDate);
      return market && !('issue' in market)
        ? formatFinancialAmount(market.price, market.currency)
        : null;
    },
    bankPriceDate: ({ input, measurementDate }) => {
      const market = input.price ? null : usableMarketPrice(input, measurementDate);
      return market && !('issue' in market) ? market.date : null;
    },
    bankPriceIssue: ({ input, measurementDate }) => {
      const market = input.price ? null : usableMarketPrice(input, measurementDate);
      return market && 'issue' in market ? market.issue : null;
    },
    eodPrice: ({ input, measurementDate }) => {
      const eod = input.price ? null : usableEodPrice(input, measurementDate);
      return eod && !('issue' in eod) ? formatFinancialAmount(eod.price, eod.currency) : null;
    },
    eodPriceDate: ({ input, measurementDate }) => {
      const eod = input.price ? null : usableEodPrice(input, measurementDate);
      return eod && !('issue' in eod) ? eod.date : null;
    },
    eodPriceSymbol: ({ input }) => (!input.price && input.eodPrice ? input.eodPrice.symbol : null),
    eodPriceIssue: ({ input, measurementDate }) => {
      const eod = input.price ? null : usableEodPrice(input, measurementDate);
      return eod && 'issue' in eod ? eod.issue : null;
    },
    priceSourcesDeviation: ({ input, measurementDate }) =>
      input.price ? null : priceSourcesDeviation(input, measurementDate),
    fairValue: holding => {
      const value = fairValueOf(holding);
      return value ? formatFinancialAmount(value.amount, value.currency) : null;
    },
    exchangeRate: ({ rate }) => rate,
    fairValueLocal: holding => {
      const value = fairValueOf(holding);
      // a price in another currency than the holding's is not measured: the charge rejects it
      return value && holding.rate != null && value.currency === holding.currency
        ? formatFinancialAmount(value.amount * holding.rate, holding.localCurrency)
        : null;
    },
    issue: ({ issue }) => issue,
  },
};
