import { createModule } from 'graphql-modules';
import { DiscussionsProvider } from './providers/discussions.provider.js';
import { discussionsResolvers } from './resolvers/discussions.resolver.js';
import discussions from './typeDefs/discussions.graphql.js';

const __dirname = import.meta.dirname;

export const discussionsModule = createModule({
  id: 'discussions',
  dirname: __dirname,
  typeDefs: [discussions],
  resolvers: [discussionsResolvers],
  providers: () => [DiscussionsProvider],
});

export * as DiscussionsTypes from './types.js';
