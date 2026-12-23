import { GraphQLError, Kind, type ObjectTypeExtensionNode } from 'graphql';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLogWriter } from '../../../observability/log.js';
import type { AuthContext } from '../../../shared/types/auth.js';
import { AuthContextProvider } from '../../auth/providers/auth-context.provider.js';
import { ScopeProvider } from '../../auth/providers/scope.provider.js';
import { SuperAdminProvider } from '../../auth/providers/super-admin.provider.js';
import { AgentFeedbackProvider } from '../providers/agent-feedback.provider.js';
import { agentFeedbackResolvers } from '../resolvers/agent-feedback.resolver.js';
import agentTypeDefs from '../typeDefs/agent.graphql.js';

const BUSINESS_A = '00000000-0000-0000-0000-0000000005a1';
const BUSINESS_B = '00000000-0000-0000-0000-0000000005b2';
const USER = '00000000-0000-4000-8000-0000000007b1';
const AUTH0_ID = 'auth0|agent-feedback-user';
const FEEDBACK_ID = '01900000-0000-7000-8000-000000000001';

type AnyResolver = (parent: unknown, args: unknown, context: unknown, info: unknown) => unknown;
const queries = agentFeedbackResolvers.Query as unknown as Record<string, AnyResolver>;
const mutations = agentFeedbackResolvers.Mutation as unknown as Record<string, AnyResolver>;

function feedbackRow(overrides: Record<string, unknown> = {}) {
  return {
    id: FEEDBACK_ID,
    created_at: new Date('2026-12-08T09:00:00Z'),
    updated_at: new Date('2026-12-08T09:00:00Z'),
    owner_id: BUSINESS_A,
    user_id: USER,
    kind: 'BUG',
    summary: 'allCharges ignores the tag filter',
    details: 'Asked for tag X, got every charge.',
    subject: 'Query.allCharges',
    agent_name: 'claude',
    client: 'accounter-mcp/1.2.0',
    status: 'NEW',
    ...overrides,
  };
}

/** A signed-in member of business A (and of B, when `businessIds` says so). */
function userAuth(overrides: Partial<AuthContext> = {}, businessIds = [BUSINESS_A]): AuthContext {
  return {
    authType: 'jwt',
    user: {
      userId: USER,
      auth0UserId: AUTH0_ID,
      email: 'user@example.com',
      roleId: 'business_owner',
      permissions: [],
      emailVerified: true,
      permissionsVersion: 0,
    },
    tenant: { businessId: businessIds[0] },
    memberships: businessIds.map(businessId => ({ businessId, roleId: 'business_owner' })),
    activeReadScope: { businessIds },
    ...overrides,
  };
}

/** An API key of business A: a synthetic user id and no Auth0 identity. */
function apiKeyAuth(): AuthContext {
  return {
    authType: 'apiKey',
    user: {
      userId: 'api-key:abc',
      auth0UserId: null,
      email: '',
      roleId: 'scraper',
      permissions: [],
      emailVerified: true,
      permissionsVersion: 0,
    },
    tenant: { businessId: BUSINESS_A },
    memberships: [{ businessId: BUSINESS_A, roleId: 'scraper' }],
    activeReadScope: { businessIds: [BUSINESS_A] },
  };
}

let provider: {
  insertAgentFeedback: ReturnType<typeof vi.fn>;
  getAgentFeedback: ReturnType<typeof vi.fn>;
  getAgentFeedbackById: ReturnType<typeof vi.fn>;
  updateAgentFeedbackStatus: ReturnType<typeof vi.fn>;
};
let superAdmins: { isSuperAdmin: ReturnType<typeof vi.fn> };
let logLines: Array<Record<string, unknown>>;

/** One simulated request: who is calling, and the headers it came with. */
function context(auth: AuthContext | null, headers: Record<string, string> = {}) {
  const services = new Map<unknown, unknown>([
    [AuthContextProvider, { getAuthContext: () => Promise.resolve(auth) }],
    [
      ScopeProvider,
      { getReadScope: () => Promise.resolve(auth?.activeReadScope?.businessIds ?? []) },
    ],
    [SuperAdminProvider, superAdmins],
    [AgentFeedbackProvider, provider],
  ]);
  return {
    injector: { get: (token: unknown) => services.get(token) },
    request: new Request('http://localhost/graphql', { headers }),
  };
}

async function rejection(promise: unknown): Promise<GraphQLError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(GraphQLError);
    return error as GraphQLError;
  }
  throw new Error('expected the resolver to reject');
}

beforeEach(() => {
  provider = {
    insertAgentFeedback: vi.fn().mockResolvedValue(feedbackRow()),
    getAgentFeedback: vi.fn().mockResolvedValue([feedbackRow()]),
    getAgentFeedbackById: vi.fn().mockResolvedValue(undefined),
    updateAgentFeedbackStatus: vi.fn().mockResolvedValue(feedbackRow({ status: 'DONE' })),
  };
  superAdmins = { isSuperAdmin: vi.fn().mockResolvedValue(false) };
  logLines = [];
  setLogWriter(line => logLines.push(JSON.parse(line) as Record<string, unknown>));
});

afterEach(() => {
  setLogWriter();
});

const validInput = {
  kind: 'BUG',
  summary: '  allCharges ignores the tag filter  ',
  details: ' Asked for tag X, got every charge. ',
  subject: ' Query.allCharges ',
  agentName: ' claude ',
};

describe('submitAgentFeedback', () => {
  const submit = (input: unknown, requestContext: ReturnType<typeof context>) =>
    mutations.submitAgentFeedback({}, { input }, requestContext, {});

  it('stores the trimmed input for the acting user, their business and the agent client', async () => {
    const result = await submit(
      validInput,
      context(userAuth(), { 'X-Agent-Client': 'accounter-mcp/1.2.0' }),
    );

    expect(provider.insertAgentFeedback).toHaveBeenCalledExactlyOnceWith({
      ownerId: BUSINESS_A,
      userId: USER,
      kind: 'BUG',
      summary: 'allCharges ignores the tag filter',
      details: 'Asked for tag X, got every charge.',
      subject: 'Query.allCharges',
      agentName: 'claude',
      client: 'accounter-mcp/1.2.0',
      maxInLast24Hours: 50,
    });
    expect(result).toEqual({
      id: FEEDBACK_ID,
      businessId: BUSINESS_A,
      kind: 'BUG',
      summary: 'allCharges ignores the tag filter',
      details: 'Asked for tag X, got every charge.',
      subject: 'Query.allCharges',
      agentName: 'claude',
      status: 'NEW',
      createdAt: new Date('2026-12-08T09:00:00Z'),
    });
  });

  it('stores no client when the request names none', async () => {
    await submit(validInput, context(userAuth()));

    expect(provider.insertAgentFeedback.mock.calls[0][0]).toMatchObject({ client: null });
  });

  it('accepts an API key, recorded for its business with no user', async () => {
    provider.insertAgentFeedback.mockResolvedValue(feedbackRow({ user_id: null }));

    await expect(submit(validInput, context(apiKeyAuth()))).resolves.toMatchObject({
      id: FEEDBACK_ID,
    });
    expect(provider.insertAgentFeedback.mock.calls[0][0]).toMatchObject({
      ownerId: BUSINESS_A,
      userId: null,
    });
  });

  it('accepts any role: nothing about the caller is checked beyond being signed in', async () => {
    const employee = userAuth();
    employee.user!.roleId = 'employee';

    await expect(submit(validInput, context(employee))).resolves.toMatchObject({ kind: 'BUG' });
  });

  it('records it for the business the request writes to, not the primary one', async () => {
    // Member of A (primary) and B, with X-Business-Scope narrowed to B.
    const auth = userAuth({ activeReadScope: { businessIds: [BUSINESS_B] } }, [
      BUSINESS_A,
      BUSINESS_B,
    ]);

    await submit(validInput, context(auth));

    expect(provider.insertAgentFeedback.mock.calls[0][0]).toMatchObject({ ownerId: BUSINESS_B });
  });

  it('refuses a caller that acts for no business, and stores nothing', async () => {
    const controlPlane = userAuth({
      authType: 'gatewayControlPlane',
      tenant: { businessId: '' },
      memberships: undefined,
      activeReadScope: undefined,
    });

    const error = await rejection(submit(validInput, context(controlPlane)));

    expect(error.extensions.code).toBe('FORBIDDEN');
    expect(provider.insertAgentFeedback).not.toHaveBeenCalled();
  });

  it('refuses a request with no auth context', async () => {
    const error = await rejection(submit(validInput, context(null)));

    expect(error.extensions.code).toBe('UNAUTHENTICATED');
    expect(provider.insertAgentFeedback).not.toHaveBeenCalled();
  });

  it.each([
    ['an empty summary', { summary: '   ' }, 'summary'],
    ['a summary over 500 characters', { summary: 'a'.repeat(501) }, 'summary'],
    ['details over 8000 characters', { details: 'a'.repeat(8001) }, 'details'],
    ['a subject over 200 characters', { subject: 'a'.repeat(201) }, 'subject'],
    ['an agent name over 100 characters', { agentName: 'a'.repeat(101) }, 'agentName'],
  ])('refuses %s with BAD_USER_INPUT and stores nothing', async (_name, overrides, field) => {
    const error = await rejection(submit({ ...validInput, ...overrides }, context(userAuth())));

    expect(error.extensions).toEqual({ code: 'BAD_USER_INPUT', field });
    expect(provider.insertAgentFeedback).not.toHaveBeenCalled();
    expect(logLines).toEqual([]);
  });

  describe('the 24-hour cap', () => {
    // The provider's insert carries the cap: it stores nothing and returns no row once the
    // caller's count has reached it. `agent-feedback.integration.test.ts` runs that statement.
    beforeEach(() => {
      provider.insertAgentFeedback.mockResolvedValue(undefined);
    });

    it('refuses a user over the cap with TOO_MANY_REQUESTS', async () => {
      const error = await rejection(submit(validInput, context(userAuth())));

      expect(error.extensions.code).toBe('TOO_MANY_REQUESTS');
      expect(error.message).toBe(
        'This feedback was not saved: this user already sent 50 in the last 24 hours. Send it again later',
      );
    });

    it('refuses an API key over the cap, naming the business as what is counted', async () => {
      const error = await rejection(submit(validInput, context(apiKeyAuth())));

      expect(error.extensions.code).toBe('TOO_MANY_REQUESTS');
      expect(error.message).toContain('this business already sent 50 in the last 24 hours');
    });

    it('logs nothing for feedback that was not saved', async () => {
      await rejection(submit(validInput, context(userAuth())));

      expect(logLines).toEqual([]);
    });
  });

  describe('the log line', () => {
    it('is one info record with the id, kind, subject and client', async () => {
      await submit(validInput, context(userAuth(), { 'x-agent-client': 'accounter-mcp/1.2.0' }));

      expect(logLines).toHaveLength(1);
      const { time, ...record } = logLines[0];
      expect(time).toEqual(expect.any(String));
      expect(record).toEqual({
        msg: 'agent-feedback-received',
        level: 'info',
        module: 'agent',
        component: 'agent-feedback.resolver',
        id: FEEDBACK_ID,
        kind: 'BUG',
        subject: 'Query.allCharges',
        client: 'accounter-mcp/1.2.0',
      });
    });

    it('never carries the summary or the details', async () => {
      await submit(validInput, context(userAuth()));

      const line = JSON.stringify(logLines);
      expect(line).not.toContain('ignores the tag filter');
      expect(line).not.toContain('got every charge');
    });
  });
});

describe('agentFeedback', () => {
  const list = (args: unknown, requestContext: ReturnType<typeof context>) =>
    queries.agentFeedback({}, args, requestContext, {});

  it("lists the feedback of the request's read scope, mapped to the GraphQL type", async () => {
    const auth = userAuth({}, [BUSINESS_A, BUSINESS_B]);
    provider.getAgentFeedback.mockResolvedValue([
      feedbackRow({ id: 'second', owner_id: BUSINESS_B, user_id: null, status: 'DONE' }),
      feedbackRow(),
    ]);

    const result = await list({ limit: 50 }, context(auth));

    expect(provider.getAgentFeedback).toHaveBeenCalledExactlyOnceWith({
      ownerIds: [BUSINESS_A, BUSINESS_B],
      status: null,
      limit: 50,
    });
    expect(result).toEqual([
      expect.objectContaining({ id: 'second', status: 'DONE' }),
      expect.objectContaining({ id: FEEDBACK_ID, status: 'NEW', agentName: 'claude' }),
    ]);
  });

  it('gives a super admin the same scope as anyone else: their own businesses', async () => {
    superAdmins.isSuperAdmin.mockResolvedValue(true);

    await list({ limit: 50 }, context(userAuth()));

    expect(provider.getAgentFeedback.mock.calls[0][0]).toMatchObject({ ownerIds: [BUSINESS_A] });
    expect(superAdmins.isSuperAdmin).not.toHaveBeenCalled();
  });

  it('gives an API key the feedback of its one business', async () => {
    await list({ limit: 50 }, context(apiKeyAuth()));

    expect(provider.getAgentFeedback.mock.calls[0][0]).toMatchObject({ ownerIds: [BUSINESS_A] });
  });

  it('passes the status filter through', async () => {
    await list({ status: 'ACKNOWLEDGED', limit: 50 }, context(userAuth()));

    expect(provider.getAgentFeedback.mock.calls[0][0]).toMatchObject({ status: 'ACKNOWLEDGED' });
  });

  it.each([
    [{}, 50],
    [{ limit: null }, 50],
    [{ limit: 0 }, 1],
    [{ limit: -3 }, 1],
    [{ limit: 7 }, 7],
    [{ limit: 200 }, 200],
    [{ limit: 5000 }, 200],
  ])('with %j asks the provider for %i rows', async (args, limit) => {
    await list(args, context(userAuth()));

    expect(provider.getAgentFeedback.mock.calls[0][0]).toMatchObject({ limit });
  });
});

describe('setAgentFeedbackStatus', () => {
  const setStatus = (requestContext: ReturnType<typeof context>, status = 'DONE') =>
    mutations.setAgentFeedbackStatus({}, { id: FEEDBACK_ID, status }, requestContext, {});

  it('refuses a user who is not a super admin with FORBIDDEN and changes nothing', async () => {
    const error = await rejection(setStatus(context(userAuth())));

    expect(error.extensions.code).toBe('FORBIDDEN');
    expect(superAdmins.isSuperAdmin).toHaveBeenCalledExactlyOnceWith(AUTH0_ID);
    expect(provider.updateAgentFeedbackStatus).not.toHaveBeenCalled();
    expect(provider.getAgentFeedbackById).not.toHaveBeenCalled();
  });

  it('refuses an API key with FORBIDDEN: it has no identity that could be a super admin', async () => {
    // Even if the table lookup would say yes, there is nothing to look up.
    superAdmins.isSuperAdmin.mockResolvedValue(true);

    const error = await rejection(setStatus(context(apiKeyAuth())));

    expect(error.extensions.code).toBe('FORBIDDEN');
    expect(superAdmins.isSuperAdmin).not.toHaveBeenCalled();
    expect(provider.updateAgentFeedbackStatus).not.toHaveBeenCalled();
  });

  describe('as a super admin', () => {
    beforeEach(() => {
      superAdmins.isSuperAdmin.mockResolvedValue(true);
    });

    it('sets the status of feedback of the business the request writes to', async () => {
      const result = await setStatus(context(userAuth()), 'DONE');

      expect(provider.updateAgentFeedbackStatus).toHaveBeenCalledExactlyOnceWith({
        id: FEEDBACK_ID,
        ownerId: BUSINESS_A,
        status: 'DONE',
      });
      expect(result).toMatchObject({ id: FEEDBACK_ID, status: 'DONE', kind: 'BUG' });
      expect(provider.getAgentFeedbackById).not.toHaveBeenCalled();
    });

    it('answers NOT_FOUND for an id it cannot see', async () => {
      provider.updateAgentFeedbackStatus.mockResolvedValue(undefined);

      const error = await rejection(setStatus(context(userAuth())));

      expect(error.extensions.code).toBe('NOT_FOUND');
      expect(error.message).toBe(`Agent feedback "${FEEDBACK_ID}" not found`);
      expect(provider.getAgentFeedbackById).toHaveBeenCalledExactlyOnceWith({
        id: FEEDBACK_ID,
        ownerIds: [BUSINESS_A],
      });
    });

    it('says how to reach feedback of another business the caller belongs to', async () => {
      // Reads cover A and B, writes go to A, and the feedback belongs to B.
      const auth = userAuth({}, [BUSINESS_A, BUSINESS_B]);
      provider.updateAgentFeedbackStatus.mockResolvedValue(undefined);
      provider.getAgentFeedbackById.mockResolvedValue(feedbackRow({ owner_id: BUSINESS_B }));

      const error = await rejection(setStatus(context(auth)));

      expect(error.extensions.code).toBe('FORBIDDEN');
      expect(error.message).toContain(`belongs to business "${BUSINESS_B}"`);
      expect(error.message).toContain('X-Business-Scope');
      expect(provider.updateAgentFeedbackStatus).toHaveBeenCalledExactlyOnceWith({
        id: FEEDBACK_ID,
        ownerId: BUSINESS_A,
        status: 'DONE',
      });
    });
  });
});

describe('schema', () => {
  const rootFields = new Map(
    agentTypeDefs.definitions
      .filter(
        (definition): definition is ObjectTypeExtensionNode =>
          definition.kind === Kind.OBJECT_TYPE_EXTENSION,
      )
      .flatMap(definition =>
        (definition.fields ?? []).map(
          field =>
            [
              `${definition.name.value}.${field.name.value}`,
              new Set(field.directives?.map(directive => directive.name.value)),
            ] as const,
        ),
      ),
  );

  it('declares the query and the two mutations, each behind @requiresAuth', () => {
    expect([...rootFields.keys()].sort()).toEqual([
      'Mutation.setAgentFeedbackStatus',
      'Mutation.submitAgentFeedback',
      'Query.agentFeedback',
    ]);
    for (const directives of rootFields.values()) {
      expect(directives.has('requiresAuth')).toBe(true);
    }
  });

  it('opens sending feedback to agent clients, and keeps triage away from them', () => {
    expect(rootFields.get('Mutation.submitAgentFeedback')?.has('agent')).toBe(true);
    expect(rootFields.get('Mutation.setAgentFeedbackStatus')?.has('agent')).toBe(false);
  });

  it('has a resolver for every root field', () => {
    expect(Object.keys(queries)).toEqual(['agentFeedback']);
    expect(Object.keys(mutations).sort()).toEqual([
      'setAgentFeedbackStatus',
      'submitAgentFeedback',
    ]);
  });
});
