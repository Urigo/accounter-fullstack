import { AdminWorkspaceRequestsProvider } from '../providers/admin-workspace-requests.provider.js';
import { WorkspaceRequestsProvider } from '../providers/workspace-requests.provider.js';
import type { OnboardingModule } from '../types.js';

/**
 * Who may do what is decided by the providers, not here: `WorkspaceRequestsProvider` reaches only
 * the rows of the request's own verified sign-in, and every method of
 * `AdminWorkspaceRequestsProvider` refuses anyone who is not a super-admin.
 *
 * `requestWorkspace` and `Viewer.workspaceRequest` carry no `@requiresAuth`: that directive needs a
 * business membership, which is exactly what the people these exist for do not have.
 */
export const workspaceRequestsResolvers: OnboardingModule.Resolvers = {
  Query: {
    adminWorkspaceRequests: (_parent, _args, { injector }) =>
      injector.get(AdminWorkspaceRequestsProvider).listOpenRequests(),
  },

  Mutation: {
    requestWorkspace: (_parent, { input }, { injector }) =>
      injector.get(WorkspaceRequestsProvider).requestWorkspace(input),

    declineWorkspaceRequest: (_parent, { id, reason }, { injector }) =>
      injector.get(AdminWorkspaceRequestsProvider).declineRequest(id, reason),
  },

  Viewer: {
    workspaceRequest: async (_viewer, _args, { injector }) => {
      try {
        return await injector.get(WorkspaceRequestsProvider).getOwnLatestRequest();
      } catch (error) {
        // `viewer` is what the welcome screen stands on: a request that cannot be read leaves the
        // form in its place, and sending it again replaces the open one.
        console.error('Failed to read the workspace request of the viewer:', error);
        return null;
      }
    },
  },
};
