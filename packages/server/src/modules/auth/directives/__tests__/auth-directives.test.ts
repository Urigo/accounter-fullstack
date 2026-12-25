import { createYoga } from 'graphql-yoga';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { createApplication, createModule, gql, Scope } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import type { CallerIdentity } from '../../helpers/caller-email.helper.js';
import { AuthContextProvider } from '../../providers/auth-context.provider.js';
import { authDirectiveTransformer } from '../auth-directives.js';

const PERSON: CallerIdentity = {
  userId: 'user-1',
  auth0UserId: null,
  email: 'new@example.com',
  emailVerified: true,
};

/** A schema asked by a member with this role (null: no member), who is this person (null: none). */
function createUnitYoga(
  roleId: string | null,
  person: CallerIdentity | null = null,
  readOnly = false,
) {
  const authProvider = {
    getAuthContext: async () =>
      roleId ? { user: { roleId }, tenant: { businessId: 'biz-1' }, readOnly } : null,
    getCallerIdentity: async () => person,
  };
  const testModule = createModule({
    id: 'auth-directive-unit-test',
    typeDefs: [
      gql`
        directive @requiresAuth on FIELD_DEFINITION
        directive @requiresRole(role: String!) on FIELD_DEFINITION
        directive @requiresAnyRole(roles: [String!]!) on FIELD_DEFINITION
        directive @requiresSignIn on FIELD_DEFINITION

        type Query {
          secure: String! @requiresAuth
          ownerOnly: String! @requiresRole(role: "business_owner")
          ownerOrAccountant: String!
            @requiresAnyRole(roles: ["business_owner", "accountant"])
          secureOwnerOnly: String! @requiresAuth @requiresRole(role: "business_owner")
          personOnly: String! @requiresSignIn
          ownerInPerson: String! @requiresSignIn @requiresRole(role: "business_owner")
        }

        type Mutation {
          change: Changed! @requiresAuth
          changeOpenly: Changed!
          submitAgentFeedback: Changed! @requiresAuth
        }

        type Changed {
          name: String!
        }
      `,
    ],
    resolvers: {
      Query: {
        secure: () => 'secure-ok',
        ownerOnly: () => 'owner-ok',
        ownerOrAccountant: () => 'any-role-ok',
        secureOwnerOnly: () => 'stacked-ok',
        personOnly: () => 'person-ok',
        ownerInPerson: () => 'owner-in-person-ok',
      },
      Mutation: {
        change: () => ({ name: 'changed' }),
        changeOpenly: () => ({ name: 'changed' }),
        submitAgentFeedback: () => ({ name: 'sent' }),
      },
    },
    providers: [
      { provide: AuthContextProvider, useFactory: () => authProvider, scope: Scope.Operation },
    ],
  });

  const application = createApplication({ modules: [testModule] });

  return createYoga({
    maskedErrors: false,
    plugins: [
      useGraphQLModules(application),
      useSchema(authDirectiveTransformer(application.schema)),
    ],
    context: () => ({
      injector: {
        get: (token: unknown) => (token === AuthContextProvider ? authProvider : undefined),
      },
    }),
  });
}

async function execute(yoga: ReturnType<typeof createUnitYoga>, query: string) {
  const response = await yoga.fetch('http://localhost:4000/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  return response.json();
}

describe('authDirectiveTransformer', () => {
  it('@requiresAuth passes when auth context exists', async () => {
    const yoga = createUnitYoga('business_owner');
    const result = await execute(yoga, '{ secure }');

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({ secure: 'secure-ok' });
  });

  it('@requiresAuth throws UNAUTHENTICATED when user is missing', async () => {
    const yoga = createUnitYoga(null);
    const result = await execute(yoga, '{ secure }');

    expect(result.data).toBeNull();
    expect(result.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
  });

  it('@requiresAuth throws ONBOARDING_REQUIRED for a person who belongs to no business', async () => {
    const yoga = createUnitYoga(null, PERSON);
    const result = await execute(yoga, '{ secure }');

    expect(result.data).toBeNull();
    expect(result.errors?.[0]?.extensions?.code).toBe('ONBOARDING_REQUIRED');
  });

  it('@requiresAnyRole throws ONBOARDING_REQUIRED for a person who belongs to no business', async () => {
    const yoga = createUnitYoga(null, PERSON);
    const result = await execute(yoga, '{ ownerOrAccountant }');

    expect(result.errors?.[0]?.extensions?.code).toBe('ONBOARDING_REQUIRED');
  });

  it('@requiresRole passes when role matches', async () => {
    const yoga = createUnitYoga('business_owner');
    const result = await execute(yoga, '{ ownerOnly }');

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({ ownerOnly: 'owner-ok' });
  });

  it('@requiresRole throws FORBIDDEN when role does not match', async () => {
    const yoga = createUnitYoga('accountant');
    const result = await execute(yoga, '{ ownerOnly }');

    expect(result.data).toBeNull();
    expect(result.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
  });

  it('@requiresAnyRole passes when any role matches', async () => {
    const yoga = createUnitYoga('accountant');
    const result = await execute(yoga, '{ ownerOrAccountant }');

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({ ownerOrAccountant: 'any-role-ok' });
  });

  it('@requiresAnyRole throws UNAUTHENTICATED when user is missing', async () => {
    const yoga = createUnitYoga(null);
    const result = await execute(yoga, '{ ownerOrAccountant }');

    expect(result.data).toBeNull();
    expect(result.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
  });

  it('stacked directives enforce authentication and role', async () => {
    const unauthenticatedYoga = createUnitYoga(null);
    const unauthenticatedResult = await execute(unauthenticatedYoga, '{ secureOwnerOnly }');
    expect(unauthenticatedResult.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');

    const forbiddenYoga = createUnitYoga('accountant');
    const forbiddenResult = await execute(forbiddenYoga, '{ secureOwnerOnly }');
    expect(forbiddenResult.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
  });

  const codeOf = async (yoga: ReturnType<typeof createUnitYoga>, field: string) =>
    (await execute(yoga, `{ ${field} }`)).errors?.[0]?.extensions?.code ?? 'ok';

  it('@requiresSignIn is for people, member of a business or not', async () => {
    expect(await codeOf(createUnitYoga(null, PERSON), 'personOnly')).toBe('ok');
    expect(await codeOf(createUnitYoga('employee', PERSON), 'personOnly')).toBe('ok');
    // A program with a key or a token has a role, but nobody is there.
    expect(await codeOf(createUnitYoga('business_owner'), 'personOnly')).toBe('FORBIDDEN');
    expect(await codeOf(createUnitYoga(null), 'personOnly')).toBe('UNAUTHENTICATED');
  });

  it('@requiresSignIn and a role ask for both', async () => {
    expect(await codeOf(createUnitYoga('business_owner', PERSON), 'ownerInPerson')).toBe('ok');
    expect(await codeOf(createUnitYoga('employee', PERSON), 'ownerInPerson')).toBe('FORBIDDEN');
    expect(await codeOf(createUnitYoga('business_owner'), 'ownerInPerson')).toBe('FORBIDDEN');
    expect(await codeOf(createUnitYoga(null, PERSON), 'ownerInPerson')).toBe('ONBOARDING_REQUIRED');
    expect(await codeOf(createUnitYoga(null), 'ownerInPerson')).toBe('UNAUTHENTICATED');
  });

  it('lets access that only reads run queries, and no mutation that changes data', async () => {
    const reader = createUnitYoga('business_owner', null, true);
    expect(await codeOf(reader, 'secureOwnerOnly')).toBe('ok');
    for (const field of ['change', 'changeOpenly']) {
      const mutation = `mutation { ${field} { name } }`;
      expect((await execute(reader, mutation)).errors?.[0]).toMatchObject({
        message: expect.stringContaining('only for reading'),
        extensions: { code: 'FORBIDDEN' },
      });
      const writer = await execute(createUnitYoga('business_owner'), mutation);
      expect(writer.data).toEqual({ [field]: { name: 'changed' } });
    }
    // Nobody at all is still a matter for the directives, or for the mutation itself.
    const stranger = await execute(createUnitYoga(null), 'mutation { changeOpenly { name } }');
    expect(stranger.data).toEqual({ changeOpenly: { name: 'changed' } });
  });

  it('lets access that only reads say what was wrong with the API, but not strangers', async () => {
    const feedback = 'mutation { submitAgentFeedback { name } }';
    const reader = await execute(createUnitYoga('business_owner', null, true), feedback);
    expect(reader.data).toEqual({ submitAgentFeedback: { name: 'sent' } });
    const stranger = await execute(createUnitYoga(null), feedback);
    expect(stranger.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
  });
});
