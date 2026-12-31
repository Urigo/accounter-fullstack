import { createModule } from 'graphql-modules';
import { Report1322Provider } from './providers/report-1322.provider.js';
import { report1322Resolvers } from './resolvers/report-1322.resolver.js';
import report1322 from './typeDefs/report-1322.graphql.js';

const __dirname = import.meta.dirname;

export const report1322Module = createModule({
  id: 'report-1322',
  dirname: __dirname,
  typeDefs: [report1322],
  resolvers: [report1322Resolvers],
  providers: () => [Report1322Provider],
});

export * as Report1322Types from './types.js';
