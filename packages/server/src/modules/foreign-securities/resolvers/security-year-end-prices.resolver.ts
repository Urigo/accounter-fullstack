import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { formatFinancialAmount } from '../../../shared/helpers/amount.js';
import { AdminContextProvider } from '../../admin-context/providers/admin-context.provider.js';
import { loadSecuritiesFairValueInputs } from '../../ledger/helpers/securities-fair-value-inputs.helper.js';
import {
  assessYearEndHoldings,
  fairValueDates,
  pickFairValuePrice,
  usableMarketPrice,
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
  const { ownerId } = await injector.get(AdminContextProvider).getVerifiedAdminContext();
  const { measurementDate } = fairValueDates(year);
  const inputs = await loadSecuritiesFairValueInputs(injector, ownerId, measurementDate);
  return {
    year,
    date: measurementDate,
    holdings: assessYearEndHoldings(inputs, measurementDate),
  };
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
    fairValue: ({ input, units, measurementDate }) => {
      const price = pickFairValuePrice(input, measurementDate);
      return 'issue' in price || units == null
        ? null
        : formatFinancialAmount(units * price.price, price.currency);
    },
    issue: ({ issue }) => issue,
  },
};
