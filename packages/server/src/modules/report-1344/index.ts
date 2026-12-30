import { createModule } from 'graphql-modules';
import { Report1344ProfileProvider } from './providers/report-1344-profile.provider.js';
import { report1344Resolvers } from './resolvers/report-1344.resolver.js';
import report1344 from './typeDefs/report-1344.graphql.js';

const __dirname = import.meta.dirname;

export const report1344Module = createModule({
  id: 'report-1344',
  dirname: __dirname,
  typeDefs: [report1344],
  resolvers: [report1344Resolvers],
  providers: () => [Report1344ProfileProvider],
});

export * as Report1344Types from './types.js';
