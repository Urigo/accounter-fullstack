import { createModule } from 'graphql-modules';
import { AuthorityBooksProvider } from './providers/authority-books.provider.js';
import { AuthorityRecordsProvider } from './providers/authority-records.provider.js';
import { CompanyRegistrySyncProvider } from './providers/company-registry-sync.provider.js';
import { authorityMutationsResolvers } from './resolvers/authority-mutations.resolver.js';
import { authorityRecordsResolvers } from './resolvers/authority-records.resolver.js';
import authorityRecords from './typeDefs/authority-records.graphql.js';

const __dirname = import.meta.dirname;

export const authorityRecordsModule = createModule({
  id: 'authority-records',
  dirname: __dirname,
  typeDefs: [authorityRecords],
  resolvers: [authorityRecordsResolvers, authorityMutationsResolvers],
  providers: () => [AuthorityRecordsProvider, AuthorityBooksProvider, CompanyRegistrySyncProvider],
});

export * as AuthorityRecordsTypes from './types.js';
