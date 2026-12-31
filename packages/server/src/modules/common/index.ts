import { createModule } from 'graphql-modules';
import { AuditLogsProvider } from './providers/audit-logs.provider.js';
import { scalarsResolvers } from './resolvers/common.resolver.js';
import { nodeResolvers } from './resolvers/node.resolver.js';
import { userContextResolvers } from './resolvers/user-context.resolver.js';
import { viewerResolvers } from './resolvers/viewer.resolver.js';
import { workspaceFeaturesResolvers } from './resolvers/workspace-features.resolver.js';
import common from './typeDefs/common.graphql.js';
import errors from './typeDefs/errors.graphql.js';
import userContext from './typeDefs/user-context.graphql.js';
import viewer from './typeDefs/viewer.graphql.js';
import workspaceFeatures from './typeDefs/workspace-features.graphql.js';

const __dirname = import.meta.dirname;

export const commonModule = createModule({
  id: 'common',
  dirname: __dirname,
  typeDefs: [common, errors, userContext, viewer, workspaceFeatures],
  resolvers: [
    scalarsResolvers,
    nodeResolvers,
    userContextResolvers,
    viewerResolvers,
    workspaceFeaturesResolvers,
  ],
  providers: () => [AuditLogsProvider],
});

export * as CommonTypes from './types.js';
