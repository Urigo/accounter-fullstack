import { createModule } from 'graphql-modules';
import { AdminOnboardingProvider } from './providers/admin-onboarding.provider.js';
import { AdminTenantsProvider } from './providers/admin-tenants.provider.js';
import { AdminWorkspaceRequestsProvider } from './providers/admin-workspace-requests.provider.js';
import { ShaamImportProvider } from './providers/shaam-import.provider.js';
import { WorkspaceRequestsProvider } from './providers/workspace-requests.provider.js';
import { onboardingResolvers } from './resolvers/onboarding.resolver.js';
import { workspaceRequestsResolvers } from './resolvers/workspace-requests.resolver.js';
import onboarding from './typeDefs/onboarding.graphql.js';
import workspaceRequests from './typeDefs/workspace-requests.graphql.js';

const __dirname = import.meta.dirname;

export const onboardingModule = createModule({
  id: 'onboarding',
  dirname: __dirname,
  typeDefs: [onboarding, workspaceRequests],
  resolvers: [onboardingResolvers, workspaceRequestsResolvers],
  providers: () => [
    AdminOnboardingProvider,
    AdminTenantsProvider,
    AdminWorkspaceRequestsProvider,
    ShaamImportProvider,
    WorkspaceRequestsProvider,
  ],
});
