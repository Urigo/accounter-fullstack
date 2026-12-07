import { createModule } from 'graphql-modules';
import { TaxIncentivesProvider } from './providers/tax-incentives.provider.js';
import { form901aResolvers } from './resolvers/form-901a.resolver.js';
import { taxIncentivesResolvers } from './resolvers/tax-incentives.resolver.js';
import form901a from './typeDefs/form-901a.graphql.js';
import taxIncentives from './typeDefs/tax-incentives.graphql.js';

const __dirname = import.meta.dirname;

export const taxIncentivesModule = createModule({
  id: 'tax-incentives',
  dirname: __dirname,
  typeDefs: [taxIncentives, form901a],
  resolvers: [taxIncentivesResolvers, form901aResolvers],
  providers: () => [TaxIncentivesProvider],
});

export * as TaxIncentivesTypes from './types.js';
