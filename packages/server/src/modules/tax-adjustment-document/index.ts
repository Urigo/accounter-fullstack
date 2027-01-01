import { createModule } from 'graphql-modules';
import { TaxAdjustmentDocumentProvider } from './providers/tax-adjustment-document.provider.js';
import { taxAdjustmentDocumentResolvers } from './resolvers/tax-adjustment-document.resolver.js';
import taxAdjustmentDocument from './typeDefs/tax-adjustment-document.graphql.js';

const __dirname = import.meta.dirname;

export const taxAdjustmentDocumentModule = createModule({
  id: 'tax-adjustment-document',
  dirname: __dirname,
  typeDefs: [taxAdjustmentDocument],
  resolvers: [taxAdjustmentDocumentResolvers],
  providers: () => [TaxAdjustmentDocumentProvider],
});
