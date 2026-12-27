import { createModule } from 'graphql-modules';
import { FinancialStatementsProvider } from './providers/financial-statements.provider.js';
import { financialStatementsResolvers } from './resolvers/financial-statements.resolver.js';
import financialStatements from './typeDefs/financial-statements.graphql.js';

const __dirname = import.meta.dirname;

export const financialStatementsModule = createModule({
  id: 'financial-statements',
  dirname: __dirname,
  typeDefs: [financialStatements],
  resolvers: [financialStatementsResolvers],
  providers: () => [FinancialStatementsProvider],
});
