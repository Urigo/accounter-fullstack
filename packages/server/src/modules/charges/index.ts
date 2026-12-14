import { createModule } from 'graphql-modules';
import { ChargeFieldChangesProvider } from './providers/charge-field-changes.provider.js';
import { ChargeSpreadProvider } from './providers/charge-spread.provider.js';
import { ChargesAuthorizationProvider } from './providers/charges-authorization.provider.js';
import { ChargesProvider } from './providers/charges.provider.js';
import { chargeChangeHistoryResolvers } from './resolvers/charge-change-history/charge-change-history.resolver.js';
import { chargeSuggestionsResolvers } from './resolvers/charge-suggestions/charge-suggestions.resolver.js';
import { chargesResolvers } from './resolvers/charges.resolver.js';
import { financialChargesResolvers } from './resolvers/financial-charges.resolver.js';
import chargeChangeHistory from './typeDefs/charge-change-history.graphql.js';
import chargeSuggestions from './typeDefs/charge-suggestions.graphql.js';
import chargeValidation from './typeDefs/charge-validation.graphql.js';
import charges from './typeDefs/charges.graphql.js';
import financialCharges from './typeDefs/financial-charges.graphql.js';

const __dirname = import.meta.dirname;

export const chargesModule = createModule({
  id: 'charges',
  dirname: __dirname,
  typeDefs: [charges, chargeValidation, chargeSuggestions, chargeChangeHistory, financialCharges],
  resolvers: [
    chargesResolvers,
    chargeSuggestionsResolvers,
    chargeChangeHistoryResolvers,
    financialChargesResolvers,
  ],
  providers: () => [
    ChargesProvider,
    ChargeSpreadProvider,
    ChargesAuthorizationProvider,
    ChargeFieldChangesProvider,
  ],
});

export * as ChargesTypes from './types.js';
