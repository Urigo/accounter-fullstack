import { createYoga } from 'graphql-yoga';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { createApplication, createModule, gql, Scope } from 'graphql-modules';
import { describe, expect, it } from 'vitest';
import { AuthContextProvider } from '../../providers/auth-context.provider.js';
import { authDirectiveTransformer } from '../auth-directives.js';

type JwtIdentity = { auth0UserId: string; email: string | null; emailVerified: boolean } | null;

function createUnitYoga(roleId: string | null, jwtIdentity: JwtIdentity = null) {
  const testModule = createModule({
    id: 'auth-directive-unit-test',
    typeDefs: [
      gql`
        directive @requiresAuth on FIELD_DEFINITION
        directive @requiresRole(role: String!) on FIELD_DEFINITION
        directive @requiresAnyRole(roles: [String!]!) on FIELD_DEFINITION

        type Query {
          secure: String! @requiresAuth
          ownerOnly: String! @requiresRole(role: "business_owner")
          ownerOrAccountant: String!
            @requiresAnyRole(roles: ["business_owner", "accountant"])
          secureOwnerOnly: String! @requiresAuth @requiresRole(role: "business_owner")
        }
      `,
    ],
    resolvers: {
      Query: {
        secure: () => 'secure-ok',
        ownerOnly: () => 'owner-ok',
        ownerOrAccountant: () => 'any-role-ok',
        secureOwnerOnly: () => 'stacked-ok',
      },
    },
    providers: [
      {
        provide: AuthContextProvider,
        useFactory: () => ({
          getAuthContext: async () => {
            if (!roleId) {
              return null;
            }
            return {
              authType: 'jwt',
              user: { roleId },
              tenant: { businessId: 'biz-1' },
            };
          },
          getJwtIdentity: async () => jwtIdentity,
        }),
        scope: Scope.Operation,
      },
    ],
  });

  const application = createApplication({ modules: [testModule] });
  const transformedSchema = authDirectiveTransformer(application.schema);

  return createYoga({
    maskedErrors: false,
    plugins: [useGraphQLModules(application), useSchema(transformedSchema)],
    context: () => ({
      injector: {
        get: (token: unknown) => {
          if (token !== AuthContextProvider) {
            return undefined;
          }

          return {
            getAuthContext: async () => {
              if (!roleId) {
                return null;
              }
              return {
                authType: 'jwt',
                user: { roleId },
                tenant: { businessId: 'biz-1' },
              };
            },
            getJwtIdentity: async () => jwtIdentity,
          };
        },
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

  it('@requiresAuth throws ONBOARDING_REQUIRED when the JWT is valid but unlinked', async () => {
    const yoga = createUnitYoga(null, {
      auth0UserId: 'auth0|new-user',
      email: 'new@example.com',
      emailVerified: true,
    });
    const result = await execute(yoga, '{ secure }');

    expect(result.data).toBeNull();
    expect(result.errors?.[0]?.extensions?.code).toBe('ONBOARDING_REQUIRED');
  });

  it('@requiresAnyRole throws ONBOARDING_REQUIRED when the JWT is valid but unlinked', async () => {
    const yoga = createUnitYoga(null, {
      auth0UserId: 'auth0|new-user',
      email: 'new@example.com',
      emailVerified: true,
    });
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
});

/**
 * The read-only member (`demo_viewer`): on a query and on the field of a type it is checked as an
 * accountant; on a mutation it is checked as itself, and no mutation names it.
 */
function createReadOnlyYoga(roleId: string) {
  const authContextProvider = {
    getAuthContext: async () => ({
      authType: 'jwt',
      user: { roleId },
      tenant: { businessId: 'biz-1' },
    }),
    getJwtIdentity: async () => null,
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
