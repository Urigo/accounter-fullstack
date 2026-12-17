import { GraphQLError } from 'graphql';
import { formatFinancialAmount } from '../../../shared/helpers/amount.js';
import { ENVIRONMENT } from '../../../shared/tokens.js';
import type { Environment } from '../../../shared/types/index.js';
import { EODHD_PROVIDER } from '../../app-providers/eodhd-client.js';
import { SuperAdminProvider } from '../../auth/providers/super-admin.provider.js';
import { eodPriceCurrency, eodPriceUnit } from '../helpers/security-eod-prices.helper.js';
import { SecurityEodPricesSyncProvider } from '../providers/security-eod-prices-sync.provider.js';
import { SecurityEodPricesProvider } from '../providers/security-eod-prices.provider.js';
import type { ForeignSecuritiesModule } from '../types.js';

export const securityEodPricesResolvers: ForeignSecuritiesModule.Resolvers = {
  SecurityBusiness: {
    eodPrice: (securityBusiness, { date }, { injector }) =>
      injector
        .get(SecurityEodPricesProvider)
        .eodPriceLoader.load({ securityBusinessId: securityBusiness.id, date }),
  },
  SecurityEodPrice: {
    provider: () => EODHD_PROVIDER,
    symbol: price => price.symbol,
    date: price => price.date,
    rawClose: price => price.close,
    priceUnit: price => price.currency,
    adjustedClose: price => price.adjustedClose,
    close: price => {
      const currency = eodPriceCurrency(price.currency);
      return currency
        ? formatFinancialAmount(price.close / eodPriceUnit(price.currency).divider, currency)
        : null;
    },
  },
  Mutation: {
    syncSecurityEodPrices: async (_, { maxRequests }, { injector }) => {
      // The prices are global reference data, and a run spends the provider's quota for everyone
      await injector.get(SuperAdminProvider).requireSuperAdmin();
      const sync = injector.get(SecurityEodPricesSyncProvider);
      if (!sync.isConfigured) {
        throw new GraphQLError('EODHD is not configured: set EODHD_API_TOKEN on the server');
      }
      const env = injector.get<Environment>(ENVIRONMENT);
      try {
        return await sync.sync({
          maxRequests: maxRequests ?? env.eodhd.maxRequestsPerSync,
        });
      } catch (error) {
        console.error('Error syncing EODHD security prices', error);
        // super-admin only, so the underlying cause is safe to surface
        throw new GraphQLError(`Error syncing EODHD security prices: ${(error as Error).message}`);
      }
    },
  },
};
