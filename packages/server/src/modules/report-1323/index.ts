import { createModule } from 'graphql-modules';
import { Report1323Provider } from './providers/report-1323.provider.js';
import { report1323Resolvers } from './resolvers/report-1323.resolver.js';
import report1323 from './typeDefs/report-1323.graphql.js';

const __dirname = import.meta.dirname;

export const report1323Module = createModule({
  id: 'report-1323',
  dirname: __dirname,
  typeDefs: [report1323],
  resolvers: [report1323Resolvers],
  providers: () => [Report1323Provider],
});

export * as Report1323Types from './types.js';
