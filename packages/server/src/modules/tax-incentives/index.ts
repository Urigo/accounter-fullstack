import { createModule } from 'graphql-modules';
import { TaxIncentivesProvider } from './providers/tax-incentives.provider.js';
import { taxIncentivesResolvers } from './resolvers/tax-incentives.resolver.js';
import taxIncentives from './typeDefs/tax-incentives.graphql.js';

const __dirname = import.meta.dirname;

export const taxIncentivesModule = createModule({
  id: 'tax-incentives',
  dirname: __dirname,
  typeDefs: [taxIncentives],
  resolvers: [taxIncentivesResolvers],
  providers: () => [TaxIncentivesProvider],
});

export * as TaxIncentivesTypes from './types.js';
