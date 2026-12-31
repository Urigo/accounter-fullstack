import { createModule } from 'graphql-modules';
import { TaxFormsProvider } from './providers/tax-forms.provider.js';
import { taxFormsResolvers } from './resolvers/tax-forms.resolver.js';
import taxForms from './typeDefs/tax-forms.graphql.js';

const __dirname = import.meta.dirname;

export const taxFormsModule = createModule({
  id: 'tax-forms',
  dirname: __dirname,
  typeDefs: [taxForms],
  resolvers: [taxFormsResolvers],
  providers: () => [TaxFormsProvider],
});

export * as TaxFormsTypes from './types.js';
