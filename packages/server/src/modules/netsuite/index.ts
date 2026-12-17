import { createModule } from 'graphql-modules';
import { NetSuiteBankFeedProvider } from './providers/netsuite-bank-feed.provider.js';
import { NetSuiteLinksProvider } from './providers/netsuite-links.provider.js';
import { NetSuiteProvider } from './providers/netsuite.provider.js';
import { netSuiteResolvers } from './resolvers/netsuite.resolvers.js';
import netsuite from './typeDefs/netsuite.graphql.js';

const __dirname = import.meta.dirname;

export const netSuiteModule = createModule({
  id: 'netsuite',
  dirname: __dirname,
  typeDefs: [netsuite],
  resolvers: [netSuiteResolvers],
  providers: () => [NetSuiteProvider, NetSuiteLinksProvider, NetSuiteBankFeedProvider],
});

export * as NetSuiteTypes from './types.js';
