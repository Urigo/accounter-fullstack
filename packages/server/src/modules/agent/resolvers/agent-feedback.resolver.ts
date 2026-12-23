import { GraphQLError } from 'graphql';
import type { Injector } from 'graphql-modules';
import { getLogger } from '../../../observability/log.js';
import { resolveWriteTargetBusinessId } from '../../../shared/helpers/auth-scope.js';
import { getActingUserId } from '../../auth/helpers/acting-user.helper.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { SuperAdminProvider } from '../../auth/providers/super-admin.provider.js';
import {
  agentClientOfContext,
  clampAgentFeedbackLimit,
  MAX_AGENT_FEEDBACK_PER_24_HOURS,
  toAgentFeedback,
  validateAgentFeedbackInput,
} from '../helpers/agent-feedback.helper.js';
import { AgentFeedbackProvider } from '../providers/agent-feedback.provider.js';
import type { AgentModule } from '../types.js';

const { log } = getLogger(import.meta.url);

/**
 * The business this request writes to: the one its feedback is recorded for, and the only one
 * whose feedback it may change. The same rule the RLS session is opened with.
 */
async function requireWriteTarget(injector: Injector): Promise<string> {
  const authContext = await injector.get(AuthContextProvider).getAuthContext();
  if (!authContext) {
    throw new GraphQLError('Authentication required', {
      extensions: { code: 'UNAUTHENTICATED' },
    });
  }
  const ownerId = resolveWriteTargetBusinessId(
    authContext.tenant.businessId,
    authContext.activeReadScope,
  );
  if (!ownerId) {
    // A service identity with no tenant, such as the email gateway's control plane.
    throw new GraphQLError(
      'Agent feedback is recorded for a business, and this request acts for none',
      { extensions: { code: 'FORBIDDEN' } },
    );
  }
  return ownerId;
}

/**
 * Refuses everyone but a platform operator. A caller with no Auth0 identity (an API key) cannot be
 * one, and is refused the same way: it is signed in, so `UNAUTHENTICATED` would send it to sign in
 * again for nothing.
 */
async function requireSuperAdmin(injector: Injector): Promise<void> {
  const authContext = await injector.get(AuthContextProvider).getAuthContext();
  const auth0UserId = authContext?.user?.auth0UserId;
  if (!auth0UserId || !(await injector.get(SuperAdminProvider).isSuperAdmin(auth0UserId))) {
    throw new GraphQLError(
      'Only platform operators (super admins) can set the status of agent feedback',
      { extensions: { code: 'FORBIDDEN' } },
    );
  }
}

export const agentFeedbackResolvers: AgentModule.Resolvers = {
  Query: {
    agentFeedback: async (_, { status, limit }, { injector }) => {
      const ownerIds = await injector.get(ScopeProvider).getReadScope();
      const rows = await injector.get(AgentFeedbackProvider).getAgentFeedback({
        ownerIds,
        status: status ?? null,
        limit: clampAgentFeedbackLimit(limit),
      });
      return rows.map(toAgentFeedback);
    },
  },
  Mutation: {
    submitAgentFeedback: async (_, { input }, context) => {
      const { injector } = context;
      const feedback = validateAgentFeedbackInput(input);
      const ownerId = await requireWriteTarget(injector);
      const userId = await getActingUserId(injector);

      const row = await injector.get(AgentFeedbackProvider).insertAgentFeedback({
        ...feedback,
        ownerId,
        userId,
        client: agentClientOfContext(context),
        maxInLast24Hours: MAX_AGENT_FEEDBACK_PER_24_HOURS,
      });
      if (!row) {
        throw new GraphQLError(
          `This feedback was not saved: ${userId ? 'this user' : 'this business'} already sent ` +
            `${MAX_AGENT_FEEDBACK_PER_24_HOURS} in the last 24 hours. Send it again later`,
          { extensions: { code: 'TOO_MANY_REQUESTS' } },
        );
      }

      // Ids and labels only. The summary and the details are free text and stay out of the logs.
      log('info', 'agent-feedback-received', {
        id: row.id,
        kind: row.kind,
        subject: row.subject,
        client: row.client,
      });
      return toAgentFeedback(row);
    },
    setAgentFeedbackStatus: async (_, { id, status }, { injector }) => {
      await requireSuperAdmin(injector);
      const ownerId = await requireWriteTarget(injector);
      const provider = injector.get(AgentFeedbackProvider);

      const row = await provider.updateAgentFeedbackStatus({ id, ownerId, status });
      if (row) {
        return toAgentFeedback(row);
      }

      // Nothing changed. Feedback the caller can read but that belongs to another of their
      // businesses gets its own answer, with the way to reach it.
      const ownerIds = await injector.get(ScopeProvider).getReadScope();
      const readable = await provider.getAgentFeedbackById({ id, ownerIds });
      if (readable) {
        throw new GraphQLError(
          `Agent feedback "${id}" belongs to business "${readable.owner_id}", which is not the ` +
            'business this request writes to. Send the X-Business-Scope header with only that ' +
            'business id to change it',
          { extensions: { code: 'FORBIDDEN' } },
        );
      }
      throw new GraphQLError(`Agent feedback "${id}" not found`, {
        extensions: { code: 'NOT_FOUND' },
      });
    },
  },
};
