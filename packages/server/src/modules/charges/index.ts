import { createModule } from 'graphql-modules';
import { ChargeDiscussionsProvider } from './providers/charge-discussions.provider.js';
import { ChargeSpreadProvider } from './providers/charge-spread.provider.js';
import { ChargesAuthorizationProvider } from './providers/charges-authorization.provider.js';
import { ChargesProvider } from './providers/charges.provider.js';
import { RecurringChargesProvider } from './providers/recurring-charges.provider.js';
import { chargeSuggestionsResolvers } from './resolvers/charge-suggestions/charge-suggestions.resolver.js';
import { chargesResolvers } from './resolvers/charges.resolver.js';
import { financialChargesResolvers } from './resolvers/financial-charges.resolver.js';
import { recurringChargesResolvers } from './resolvers/recurring-charges.resolver.js';
import chargeSuggestions from './typeDefs/charge-suggestions.graphql.js';
import chargeValidation from './typeDefs/charge-validation.graphql.js';
import charges from './typeDefs/charges.graphql.js';
import financialCharges from './typeDefs/financial-charges.graphql.js';
import recurringCharges from './typeDefs/recurring-charges.graphql.js';

const __dirname = import.meta.dirname;

export const chargesModule = createModule({
  id: 'charges',
  dirname: __dirname,
  typeDefs: [charges, chargeValidation, chargeSuggestions, financialCharges, recurringCharges],
  resolvers: [
    chargesResolvers,
    chargeSuggestionsResolvers,
    financialChargesResolvers,
    recurringChargesResolvers,
  ],
  providers: () => [
    ChargesProvider,
    ChargeSpreadProvider,
    ChargesAuthorizationProvider,
    ChargeDiscussionsProvider,
    RecurringChargesProvider,
  ],
});

export * as ChargesTypes from './types.js';
