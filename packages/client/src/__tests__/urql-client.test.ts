import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  createClientMock,
  mapExchangeMock,
  authExchangeMock,
  appendHeadersMock,
  retryExchangeMock,
} = vi.hoisted(() => {
  const appendHeaders = vi.fn((operation: any, headers: Record<string, string>) => ({
    ...operation,
    context: {
      ...(operation.context ?? {}),
      fetchOptions: {
        ...((operation.context?.fetchOptions as Record<string, unknown>) ?? {}),
        headers: {
          ...(((operation.context?.fetchOptions as { headers?: Record<string, string> })?.headers ??
            {}) as Record<string, string>),
          ...headers,
        },
      },
    },
  }));
  return {
    createClientMock: vi.fn((_options: { url: string; exchanges: unknown[] }) => ({
      mockClient: true,
    })),
    mapExchangeMock: vi.fn(() => ({ mockMapExchange: true })),
    authExchangeMock: vi.fn(),
    appendHeadersMock: appendHeaders,
    retryExchangeMock: vi.fn(
      (_options: {
        retryIf: (
          error: { networkError?: unknown; graphQLErrors?: unknown[] },
          operation: { kind: string },
        ) => boolean;
      }) => ({ mockRetryExchange: true }),
    ),
  };
});

let authFactory:
  | ((utils: { appendHeaders: typeof appendHeadersMock }) => Promise<{
      addAuthToOperation: (operation: any) => any;
      didAuthError: (error: { graphQLErrors: Array<{ extensions?: { code?: string } | null }> }) => boolean;
      refreshAuth: () => Promise<void>;
      willAuthError: () => boolean;
    }>)
  | null = null;

vi.mock('urql', () => ({
  createClient: createClientMock,
  fetchExchange: { mockFetchExchange: true },
  mapExchange: mapExchangeMock,
  Provider: ({ children }: { children?: unknown }) => children,
}));

const { resetMutationDedupeMock } = vi.hoisted(() => ({ resetMutationDedupeMock: vi.fn() }));

vi.mock('../helpers/mutation-dedupe.js', () => ({
  resetMutationDedupe: resetMutationDedupeMock,
}));

vi.mock('@urql/exchange-retry', () => ({
  retryExchange: retryExchangeMock,
}));

vi.mock('@urql/devtools', () => ({
  devtoolsExchange: { mockDevtoolsExchange: true },
}));

vi.mock('@urql/exchange-auth', () => ({
  authExchange: authExchangeMock.mockImplementation(
    (
      factory: (utils: { appendHeaders: typeof appendHeadersMock }) => Promise<{
        addAuthToOperation: (operation: any) => any;
        didAuthError: (error: { graphQLErrors: Array<{ extensions?: { code?: string } | null }> }) => boolean;
        refreshAuth: () => Promise<void>;
        willAuthError: () => boolean;
      }>,
    ) => {
      authFactory = factory;
      return { mockAuthExchange: true };
    },
  ),
}));

describe('URQL auth exchange hardening', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    authFactory = null;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  async function initializeAuth(businessScopeIds: string[] = []) {
    const urql = await import('../providers/urql.js');
    urql.resetUrqlClient();
    // Always set explicitly: the scope is module state seeded from localStorage,
    // so leaving it implicit makes these tests depend on the environment.
    urql.setBusinessScope(businessScopeIds);
    urql.getUrqlClient();

    if (!authFactory) {
      throw new Error('authExchange factory was not captured in test setup');
    }

    return {
      urql,
      authConfig: await authFactory({ appendHeaders: appendHeadersMock }),
    };
  }

  it('names the user in X-Dev-Auth under dev auth, and nobody in any other build', async () => {
    vi.stubEnv('VITE_DEV_AUTH_USER_ID', 'dev-user-123');
    const operation = { context: {} };

    const { authConfig: signedIn } = await initializeAuth();
    signedIn.addAuthToOperation(operation);
    expect(appendHeadersMock).toHaveBeenLastCalledWith(operation, {});

    vi.resetModules();
    vi.stubEnv('VITE_DEV_AUTH', '1');
    const { authConfig: devAuth } = await initializeAuth();
    devAuth.addAuthToOperation(operation);
    expect(appendHeadersMock).toHaveBeenLastCalledWith(operation, { 'X-Dev-Auth': 'dev-user-123' });
  });

  it('adds x-business-scope when a scope is set', async () => {
    const { authConfig } = await initializeAuth(['business-a', 'business-b']);

    const operation = { context: {} };
    authConfig.addAuthToOperation(operation);

    expect(appendHeadersMock).toHaveBeenCalledWith(operation, {
      'x-business-scope': 'business-a,business-b',
    });
  });

  it('omits x-business-scope for an operation that opted out', async () => {
    const { urql, authConfig } = await initializeAuth(['business-a', 'business-b']);

    const operation = { context: { ...urql.UNSCOPED_OPERATION_CONTEXT } };
    authConfig.addAuthToOperation(operation);

    expect(appendHeadersMock).toHaveBeenCalledWith(operation, {});
  });

  it('adds x-business-scope alongside X-Dev-Auth when VITE_DEV_AUTH=1', async () => {
    vi.stubEnv('VITE_DEV_AUTH', '1');
    vi.stubEnv('VITE_DEV_AUTH_USER_ID', 'dev-user-123');

    const { authConfig } = await initializeAuth(['business-a']);

    const operation = { context: {} };
    const enrichedOperation = authConfig.addAuthToOperation(operation);

    expect(appendHeadersMock).toHaveBeenCalledWith(operation, {
      'X-Dev-Auth': 'dev-user-123',
      'x-business-scope': 'business-a',
    });
    expect(enrichedOperation.context.fetchOptions.headers['x-business-scope']).toBe('business-a');
  });

  it('omits x-business-scope for an opted-out operation in dev-auth mode', async () => {
    vi.stubEnv('VITE_DEV_AUTH', '1');
    vi.stubEnv('VITE_DEV_AUTH_USER_ID', 'dev-user-123');

    const { urql, authConfig } = await initializeAuth(['business-a']);

    const operation = { context: { ...urql.UNSCOPED_OPERATION_CONTEXT } };
    const enrichedOperation = authConfig.addAuthToOperation(operation);

    expect(appendHeadersMock).toHaveBeenCalledWith(operation, {
      'X-Dev-Auth': 'dev-user-123',
    });
    expect(enrichedOperation.context.fetchOptions.headers['x-business-scope']).toBeUndefined();
  });

  it('detects only UNAUTHENTICATED GraphQL auth errors', async () => {
    const { authConfig } = await initializeAuth();

    const unauthenticatedError = {
      graphQLErrors: [{ extensions: { code: 'UNAUTHENTICATED' } }],
    };
    const forbiddenError = {
      graphQLErrors: [{ extensions: { code: 'FORBIDDEN' } }],
    };

    expect(authConfig.didAuthError(unauthenticatedError)).toBe(true);
    expect(authConfig.didAuthError(forbiddenError)).toBe(false);
  });

  it('does not treat ONBOARDING_REQUIRED as an auth error', async () => {
    const { authConfig } = await initializeAuth();

    // The session is valid — the account just has no workspace. Signing in
    // again cannot help, and would only drag the user through it.
    const onboardingError = {
      graphQLErrors: [{ extensions: { code: 'ONBOARDING_REQUIRED' } }],
    };

    expect(authConfig.didAuthError(onboardingError)).toBe(false);
  });

  it('does not eagerly trigger auth refresh before a server auth error', async () => {
    const { authConfig } = await initializeAuth();

    expect(authConfig.willAuthError()).toBe(false);
  });

  it('places retryExchange after authExchange and before fetchExchange', async () => {
    // Order is the point: authExchange must see one settled result rather than
    // each retry attempt, so retries cannot interact with didAuthError /
    // refreshAuth. fetchExchange stays last.
    await initializeAuth();

    const { exchanges } = createClientMock.mock.calls[0][0];
    const authIndex = exchanges.findIndex((e: unknown) => e === authExchangeMock.mock.results[0].value);
    const retryIndex = exchanges.findIndex((e: unknown) => e === retryExchangeMock.mock.results[0].value);
    const fetchIndex = exchanges.findIndex(
      (e: unknown) => (e as { mockFetchExchange?: boolean })?.mockFetchExchange === true,
    );

    expect(authIndex).toBeGreaterThanOrEqual(0);
    expect(retryIndex).toBeGreaterThan(authIndex);
    expect(fetchIndex).toBeGreaterThan(retryIndex);
  });

  it('retries network errors but never GraphQL errors', async () => {
    await initializeAuth();

    const { retryIf } = retryExchangeMock.mock.calls[0][0];

    expect(retryIf({ networkError: new Error('offline') }, { kind: 'query' })).toBe(true);
    expect(retryIf({ graphQLErrors: [{ message: 'nope' }] }, { kind: 'query' })).toBe(false);
  });

  it('never retries a mutation, even on a network error', async () => {
    // `@urql/exchange-retry` does NOT exclude mutations on its own — `retryIf`
    // alone decides. Without this guard a write that failed mid-flight would be
    // resubmitted, and none of our mutations are idempotent.
    await initializeAuth();

    const { retryIf } = retryExchangeMock.mock.calls[0][0];

    expect(retryIf({ networkError: new Error('offline') }, { kind: 'mutation' })).toBe(false);
  });

  it('uses VITE_GRAPHQL_URL for the client endpoint when set', async () => {
    vi.stubEnv('VITE_GRAPHQL_URL', 'https://example.test/graphql');

    await initializeAuth();

    expect(createClientMock).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'https://example.test/graphql' }),
    );
  });

  it('falls back to the per-MODE endpoint when VITE_GRAPHQL_URL is unset', async () => {
    // Vite substitutes an unset `define` with an empty string rather than
    // dropping the key, so an empty value has to read as "not configured".
    vi.stubEnv('VITE_GRAPHQL_URL', '');

    await initializeAuth();

    expect(createClientMock).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'http://localhost:4000/graphql' }),
    );
  });

  it('resets the mutation dedupe guard on a business-scope switch', async () => {
    // Most mutations take their owner from the scope header, not their variables, so the same
    // call for another business is not a duplicate.
    const { urql } = await initializeAuth(['business-a']);
    resetMutationDedupeMock.mockClear();

    urql.setBusinessScope(['business-b']);

    expect(resetMutationDedupeMock).toHaveBeenCalledTimes(1);
  });
});
