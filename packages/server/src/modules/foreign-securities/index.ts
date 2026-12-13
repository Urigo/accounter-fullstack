import { createModule } from 'graphql-modules';
import { ForeignSecuritiesProvider } from './providers/foreign-securities.provider.js';
import { SecurityBankBalancesProvider } from './providers/security-bank-balances.provider.js';
import { SecurityBusinessesProvider } from './providers/security-businesses.provider.js';
import { SecurityExecutionChargesProvider } from './providers/security-execution-charges.provider.js';
import { SecurityMarketPricesProvider } from './providers/security-market-prices.provider.js';
import { SecurityPricesProvider } from './providers/security-prices.provider.js';
import { foreignSecuritiesResolvers } from './resolvers/foreign-securities.resolver.js';
import { securityBankBalancesResolvers } from './resolvers/security-bank-balances.resolver.js';
import { securityBusinessesResolvers } from './resolvers/security-businesses.resolver.js';
import { securityMarketPricesResolvers } from './resolvers/security-market-prices.resolver.js';
import { securityYearEndPricesResolvers } from './resolvers/security-year-end-prices.resolver.js';
import foreignSecurities from './typeDefs/foreign-securities.graphql.js';
import securityBankBalances from './typeDefs/security-bank-balances.graphql.js';
import securityBusinesses from './typeDefs/security-businesses.graphql.js';
import securityYearEndPrices from './typeDefs/security-year-end-prices.graphql.js';

const __dirname = import.meta.dirname;

export const foreignSecuritiesModule = createModule({
  id: 'foreignSecurities',
  dirname: __dirname,
  typeDefs: [foreignSecurities, securityBusinesses, securityBankBalances, securityYearEndPrices],
  resolvers: [
    foreignSecuritiesResolvers,
    securityBusinessesResolvers,
    securityBankBalancesResolvers,
    securityMarketPricesResolvers,
    securityYearEndPricesResolvers,
  ],
  providers: () => [
    ForeignSecuritiesProvider,
    SecurityBusinessesProvider,
    SecurityExecutionChargesProvider,
    SecurityBankBalancesProvider,
    SecurityMarketPricesProvider,
    SecurityPricesProvider,
  ],
});

export * as ForeignSecuritiesTypes from './types.js';
