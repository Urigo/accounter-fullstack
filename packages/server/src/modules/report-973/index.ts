import { createModule } from 'graphql-modules';
import { Report973ProfileProvider } from './providers/report-973-profile.provider.js';
import { report973ProfileResolvers } from './resolvers/report-973-profile.resolver.js';
import report973Profile from './typeDefs/report-973-profile.graphql.js';

const __dirname = import.meta.dirname;

export const report973Module = createModule({
  id: 'report-973',
  dirname: __dirname,
  typeDefs: [report973Profile],
  resolvers: [report973ProfileResolvers],
  providers: () => [Report973ProfileProvider],
});

export * as Report973Types from './types.js';
