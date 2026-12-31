import { createYoga } from 'graphql-yoga';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { createApplication, createModule, gql, Scope } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import type { CallerIdentity } from '../../helpers/caller-email.helper.js';
import { AuthContextProvider } from '../../providers/auth-context.provider.js';
import { authDirectiveTransformer } from '../auth-directives.js';

const PERSON: CallerIdentity = { userId: 'user-1', email: 'new@example.com' };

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
          everyMember: String!
            @requiresAnyRole(roles: ["business_owner", "accountant", "employee"])
          bankLines: String! @requiresAnyRole(roles: ["business_owner", "netsuite_bank_feed"])
          myPayroll: MyPayroll! @requiresAuth
        }

        type MyPayroll {
          month: String! @requiresAuth
          cost: String! @requiresAnyRole(roles: ["business_owner", "accountant"])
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
        everyMember: () => 'every-member-ok',
        bankLines: () => 'bank-lines-ok',
        myPayroll: () => ({ month: 'month-ok', cost: 'cost-ok' }),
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

async function execute(
  yoga: { fetch(url: string, init: RequestInit): Response | Promise<Response> },
  query: string,
) {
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

  it('opens to an employee only what is listed for one or names the role', async () => {
    const employee = createUnitYoga('employee');
    expect(await codeOf(employee, 'secure')).toBe('FORBIDDEN');
    expect(await codeOf(employee, 'everyMember')).toBe('ok');
    expect(await codeOf(employee, 'myPayroll { month }')).toBe('ok');
    // The rule is for the root: under a field that is open, each field's own directives decide.
    expect(await codeOf(employee, 'myPayroll { cost }')).toBe('FORBIDDEN');
    const change = await execute(employee, 'mutation { change { name } }');
    expect(change.errors?.[0]).toMatchObject({
      message: 'Your role in this business opens only your own payroll and your own expenses',
      extensions: { code: 'FORBIDDEN' },
    });
    const feedback = await execute(employee, 'mutation { submitAgentFeedback { name } }');
    expect(feedback.data).toEqual({ submitAgentFeedback: { name: 'sent' } });
  });

  it('opens to the key of the bank feed only the fields that name its role', async () => {
    const key = createUnitYoga('netsuite_bank_feed');
    expect(await codeOf(key, 'bankLines')).toBe('ok');
    for (const field of ['ownerOrAccountant', 'everyMember', 'myPayroll { month }']) {
      expect(await codeOf(key, field)).toBe('FORBIDDEN');
    }
    const refused = await execute(key, '{ secure }');
    expect(refused.errors?.[0]).toMatchObject({
      message: 'This API key only reads bank lines for NetSuite',
      extensions: { code: 'FORBIDDEN' },
    });
    const change = await execute(key, 'mutation { submitAgentFeedback { name } }');
    expect(change.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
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

/**
 * The read-only member (`demo_viewer`): on a query and on the field of a type it is checked as an
 * accountant; on a mutation it is checked as itself, and no mutation names it.
 */
function createReadOnlyYoga(roleId: string) {
  const authContextProvider = {
    getAuthContext: async () => ({
      authType: 'session',
      user: { roleId },
      tenant: { businessId: 'biz-1' },
    }),
    getCallerIdentity: async () => null,
  };
  const testModule = createModule({
    id: 'auth-directive-read-only-test',
    typeDefs: [
      gql`
        directive @requiresAuth on FIELD_DEFINITION
        directive @requiresRole(role: String!) on FIELD_DEFINITION
        directive @requiresAnyRole(roles: [String!]!) on FIELD_DEFINITION

        type Book {
          title: String! @requiresAuth
          notes: String! @requiresAnyRole(roles: ["business_owner", "accountant"])
          secret: String! @requiresRole(role: "business_owner")
        }

        type Query {
          book: Book! @requiresAuth
          accountantOnly: String! @requiresRole(role: "accountant")
          ownerOrAccountant: String! @requiresAnyRole(roles: ["business_owner", "accountant"])
          ownerOnly: String! @requiresRole(role: "business_owner")
        }

        type Mutation {
          signedIn: String! @requiresAuth
          asAccountant: String! @requiresRole(role: "accountant")
          asOwnerOrAccountant: String! @requiresAnyRole(roles: ["business_owner", "accountant"])
        }
      `,
    ],
    resolvers: {
      Query: {
        book: () => ({ title: 'title-ok', notes: 'notes-ok', secret: 'secret-ok' }),
        accountantOnly: () => 'accountant-ok',
        ownerOrAccountant: () => 'any-role-ok',
        ownerOnly: () => 'owner-ok',
      },
      Mutation: {
        signedIn: () => 'signed-in-ok',
        asAccountant: () => 'accountant-ok',
        asOwnerOrAccountant: () => 'any-role-ok',
      },
    },
    providers: [
      {
        provide: AuthContextProvider,
        useFactory: () => authContextProvider,
        scope: Scope.Operation,
      },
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
        get: (token: unknown) => (token === AuthContextProvider ? authContextProvider : undefined),
      },
    }),
  });
}

describe('authDirectiveTransformer for a read-only member', () => {
  const codes = (result: { errors?: Array<{ extensions?: { code?: string } }> }) =>
    result.errors?.map(error => error.extensions?.code);

  it('reads the queries an accountant reads', async () => {
    const yoga = createReadOnlyYoga('demo_viewer');
    const result = await execute(yoga, '{ accountantOnly ownerOrAccountant book { title notes } }');

    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      accountantOnly: 'accountant-ok',
      ownerOrAccountant: 'any-role-ok',
      book: { title: 'title-ok', notes: 'notes-ok' },
    });
  });

  it('is refused what an accountant is refused, on a query and on a field of a type', async () => {
    for (const roleId of ['demo_viewer', 'accountant']) {
      const yoga = createReadOnlyYoga(roleId);

      expect(codes(await execute(yoga, '{ ownerOnly }')), roleId).toEqual(['FORBIDDEN']);
      expect(codes(await execute(yoga, '{ book { secret } }')), roleId).toEqual(['FORBIDDEN']);
    }
  });

  it('is not an accountant on a mutation', async () => {
    const viewer = createReadOnlyYoga('demo_viewer');

    expect(codes(await execute(viewer, 'mutation { asAccountant }'))).toEqual(['FORBIDDEN']);
    expect(codes(await execute(viewer, 'mutation { asOwnerOrAccountant }'))).toEqual(['FORBIDDEN']);

    // The accountant passes the same fields: the member's refusal is its own.
    const accountant = createReadOnlyYoga('accountant');
    const result = await execute(accountant, 'mutation { asAccountant asOwnerOrAccountant }');
    expect(result.errors).toBeUndefined();
  });

  it('passes a mutation that asks only for a signed-in member', async () => {
    // The directives do not refuse it. The plugin that refuses every mutation of a read-only
    // member does (`useReadOnlyRoles`), which this schema does not load.
    const result = await execute(createReadOnlyYoga('demo_viewer'), 'mutation { signedIn }');
    expect(result.data).toEqual({ signedIn: 'signed-in-ok' });
  });
});
