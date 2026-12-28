import { createModule } from 'graphql-modules';
import { DepreciationCategoriesProvider } from './providers/depreciation-categories.provider.js';
import { DepreciationCategoryAccountsProvider } from './providers/depreciation-category-accounts.provider.js';
import { DepreciationDisposalsProvider } from './providers/depreciation-disposals.provider.js';
import { DepreciationProvider } from './providers/depreciation.provider.js';
import { depreciationCategoryAccountsResolvers } from './resolvers/depreciation-category-accounts.resolver.js';
import { depreciationDisposalsResolvers } from './resolvers/depreciation-disposals.resolver.js';
import { depreciationOpeningReclassificationResolvers } from './resolvers/depreciation-opening-reclassification.resolver.js';
import { depreciationResolvers } from './resolvers/depreciation.resolver.js';
import depreciationCategoryAccounts from './typeDefs/depreciation-category-accounts.graphql.js';
import depreciationDisposals from './typeDefs/depreciation-disposals.graphql.js';
import depreciationOpeningReclassification from './typeDefs/depreciation-opening-reclassification.graphql.js';
import depreciation from './typeDefs/depreciation.graphql.js';

const __dirname = import.meta.dirname;

export const depreciationModule = createModule({
  id: 'depreciation',
  dirname: __dirname,
  typeDefs: [
    depreciation,
    depreciationDisposals,
    depreciationCategoryAccounts,
    depreciationOpeningReclassification,
  ],
  resolvers: [
    depreciationResolvers,
    depreciationDisposalsResolvers,
    depreciationCategoryAccountsResolvers,
    depreciationOpeningReclassificationResolvers,
  ],
  providers: () => [
    DepreciationProvider,
    DepreciationCategoriesProvider,
    DepreciationCategoryAccountsProvider,
    DepreciationDisposalsProvider,
  ],
});

export * as DepreciationTypes from './types.js';
