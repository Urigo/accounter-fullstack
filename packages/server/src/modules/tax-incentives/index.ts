import { createModule } from 'graphql-modules';
import { BenefitedIntangibleAssetsProvider } from './providers/benefited-intangible-assets.provider.js';
import { TaxIncentivesProvider } from './providers/tax-incentives.provider.js';
import { TaxRulingConditionsProvider } from './providers/tax-ruling-conditions.provider.js';
import { benefitedIntangibleAssetsResolvers } from './resolvers/benefited-intangible-assets.resolver.js';
import { form901aResolvers } from './resolvers/form-901a.resolver.js';
import { taxIncentivesResolvers } from './resolvers/tax-incentives.resolver.js';
import { taxRulingConditionsResolvers } from './resolvers/tax-ruling-conditions.resolver.js';
import benefitedIntangibleAssets from './typeDefs/benefited-intangible-assets.graphql.js';
import form901a from './typeDefs/form-901a.graphql.js';
import taxIncentives from './typeDefs/tax-incentives.graphql.js';
import taxRulingConditions from './typeDefs/tax-ruling-conditions.graphql.js';

const __dirname = import.meta.dirname;

export const taxIncentivesModule = createModule({
  id: 'tax-incentives',
  dirname: __dirname,
  typeDefs: [taxIncentives, form901a, benefitedIntangibleAssets, taxRulingConditions],
  resolvers: [
    taxIncentivesResolvers,
    form901aResolvers,
    benefitedIntangibleAssetsResolvers,
    taxRulingConditionsResolvers,
  ],
  providers: () => [
    TaxIncentivesProvider,
    BenefitedIntangibleAssetsProvider,
    TaxRulingConditionsProvider,
  ],
});

export * as TaxIncentivesTypes from './types.js';
