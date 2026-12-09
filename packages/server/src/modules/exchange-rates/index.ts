import { createModule } from 'graphql-modules';
import { CryptoExchangeProvider } from './providers/crypto-exchange.provider.js';
import { ExchangeRatesSyncProvider } from './providers/exchange-rates-sync.provider.js';
import { ExchangeProvider } from './providers/exchange.provider.js';
import { FiatExchangeProvider } from './providers/fiat-exchange.provider.js';
import { exchangeResolvers } from './resolvers/exchange.resolver.js';
import exchange from './typeDefs/exchange.graphql.js';

const __dirname = import.meta.dirname;

export const exchangeRatesModule = createModule({
  id: 'exchangeRates',
  dirname: __dirname,
  typeDefs: [exchange],
  resolvers: [exchangeResolvers],
  providers: () => [
    ExchangeProvider,
    FiatExchangeProvider,
    CryptoExchangeProvider,
    ExchangeRatesSyncProvider,
  ],
});

export * as LedgerTypes from './types.js';
