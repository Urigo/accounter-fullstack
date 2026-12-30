import { createModule } from 'graphql-modules';
import { AdminBusinessesProvider } from './providers/admin-businesses.provider.js';
import { BusinessesOperationProvider } from './providers/businesses-operation.provider.js';
import { BusinessUsageProvider } from './providers/businesses-usage.provider.js';
import { BusinessesProvider } from './providers/businesses.provider.js';
import { ClassificationHistoryProvider } from './providers/classification-history.provider.js';
import { ClientsProvider } from './providers/clients.provider.js';
import { EntityEnsureProvider } from './providers/entity-ensure.provider.js';
import { FinancialEntitiesProvider } from './providers/financial-entities.provider.js';
import { LockedPeriodUseProvider } from './providers/locked-period-use.provider.js';
import { TaxCategoriesProvider } from './providers/tax-categories.provider.js';
import { adminBusinessesResolvers } from './resolvers/admin-businesses.resolver.js';
import { businessTransactionsResolvers } from './resolvers/business-transactions.resolver.js';
import { businessesUsageResolvers } from './resolvers/businesses-usage.resolver.js';
import { businessesResolvers } from './resolvers/businesses.resolver.js';
import { clientsResolvers } from './resolvers/clients.resolvers.js';
import { financialEntitiesResolvers } from './resolvers/financial-entities.resolver.js';
import { israeliCorporationsResolvers } from './resolvers/israeli-corporations.resolver.js';
import { taxCategoriesResolvers } from './resolvers/tax-categories.resolver.js';
import adminBusinesses from './typeDefs/admin-businesses.graphql.js';
import businessesTransactions from './typeDefs/businesses-transactions.graphql.js';
import businessesUsage from './typeDefs/businesses-usage.graphql.js';
import businesses from './typeDefs/businesses.graphql.js';
import clients from './typeDefs/clients.graphql.js';
import financialEntities from './typeDefs/financial-entities.graphql.js';
import israeliCorporations from './typeDefs/israeli-corporations.graphql.js';
import taxCategories from './typeDefs/tax-categories.graphql.js';

const __dirname = import.meta.dirname;

export const financialEntitiesModule = createModule({
  id: 'financialEntities',
  dirname: __dirname,
  typeDefs: [
    businesses,
    businessesTransactions,
    businessesUsage,
    financialEntities,
    taxCategories,
    adminBusinesses,
    clients,
    israeliCorporations,
  ],
  resolvers: [
    financialEntitiesResolvers,
    businessTransactionsResolvers,
    businessesUsageResolvers,
    taxCategoriesResolvers,
    businessesResolvers,
    adminBusinessesResolvers,
    clientsResolvers,
    israeliCorporationsResolvers,
  ],
  providers: () => [
    BusinessesProvider,
    BusinessesOperationProvider,
    BusinessUsageProvider,
    TaxCategoriesProvider,
    FinancialEntitiesProvider,
    AdminBusinessesProvider,
    ClientsProvider,
    EntityEnsureProvider,
    LockedPeriodUseProvider,
    ClassificationHistoryProvider,
  ],
});

export * as FinancialEntitiesTypes from './types.js';
