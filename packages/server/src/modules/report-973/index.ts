import { createModule } from 'graphql-modules';
import { Report973ProfileProvider } from './providers/report-973-profile.provider.js';
import { report973ProfileResolvers } from './resolvers/report-973-profile.resolver.js';
import { report973Resolvers } from './resolvers/report-973.resolver.js';
import report973PartC from './typeDefs/report-973-part-c.graphql.js';
import report973PartD from './typeDefs/report-973-part-d.graphql.js';
import report973Profile from './typeDefs/report-973-profile.graphql.js';
import report973 from './typeDefs/report-973.graphql.js';

const __dirname = import.meta.dirname;

export const report973Module = createModule({
  id: 'report-973',
  dirname: __dirname,
  typeDefs: [report973Profile, report973, report973PartC, report973PartD],
  resolvers: [report973ProfileResolvers, report973Resolvers],
  providers: () => [Report973ProfileProvider],
});

export * as Report973Types from './types.js';
