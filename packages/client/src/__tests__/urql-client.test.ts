import { ROUTES } from '../router/routes.js';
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
    mapExchangeMock: vi.fn((_options: { onResult: (result: unknown) => void }) => ({
      mockMapExchange: true,
    })),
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

type TestAccessTokenResult =
  | string
  | null
  | { status: 'token'; token: string }
  | { status: 'unauthenticated' }
  | { status: 'error'; error: unknown };

type TestAccessTokenProvider = (options?: { cacheMode?: 'on' | 'off' }) => Promise<TestAccessTokenResult>;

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

const { toastErrorMock, toastInfoMock } = vi.hoisted(() => ({
  toastErrorMock: vi.fn(),
  toastInfoMock: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: { error: toastErrorMock, info: toastInfoMock },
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

  async function initializeAuth(
    provider?: TestAccessTokenProvider,
    businessScopeIds: string[] = [],
  ) {
    const urql = await import('../providers/urql.js');
    urql.resetUrqlClient();
    urql.setUrqlAccessTokenProvider(provider ?? null);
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

  it('adds Authorization header when token is available', async () => {
    const provider = vi.fn(async () => 'token-123');
    const { authConfig } = await initializeAuth(provider);

    const operation = { context: {} };
    const enrichedOperation = authConfig.addAuthToOperation(operation);

    expect(appendHeadersMock).toHaveBeenCalledWith(operation, {
      Authorization: 'Bearer token-123',
    });
    expect(enrichedOperation.context.fetchOptions.headers.Authorization).toBe('Bearer token-123');
  });

  it('adds X-Dev-Auth header instead of Authorization when VITE_DEV_AUTH=1', async () => {
    vi.stubEnv('VITE_DEV_AUTH', '1');
    vi.stubEnv('VITE_DEV_AUTH_USER_ID', 'dev-user-123');

    const provider = vi.fn(async () => 'token-123');
    const { authConfig } = await initializeAuth(provider);

    const operation = { context: {} };
    const enrichedOperation = authConfig.addAuthToOperation(operation);

    expect(appendHeadersMock).toHaveBeenCalledWith(operation, {
      'X-Dev-Auth': 'dev-user-123',
    });
    expect(enrichedOperation.context.fetchOptions.headers['X-Dev-Auth']).toBe('dev-user-123');
    expect(enrichedOperation.context.fetchOptions.headers.Authorization).toBeUndefined();
    expect(provider).not.toHaveBeenCalled();
  });

  it('adds x-business-scope alongside Authorization when a scope is set', async () => {
    const provider = vi.fn(async () => 'token-123');
    const { authConfig } = await initializeAuth(provider, ['business-a', 'business-b']);

    const operation = { context: {} };
    const enrichedOperation = authConfig.addAuthToOperation(operation);

    expect(appendHeadersMock).toHaveBeenCalledWith(operation, {
      Authorization: 'Bearer token-123',
      'x-business-scope': 'business-a,business-b',
    });
    expect(enrichedOperation.context.fetchOptions.headers['x-business-scope']).toBe(
      'business-a,business-b',
    );
  });

  it('omits x-business-scope for an operation that opted out', async () => {
    const provider = vi.fn(async () => 'token-123');
    const { urql, authConfig } = await initializeAuth(provider, ['business-a', 'business-b']);

    const operation = { context: { ...urql.UNSCOPED_OPERATION_CONTEXT } };
    const enrichedOperation = authConfig.addAuthToOperation(operation);

    expect(appendHeadersMock).toHaveBeenCalledWith(operation, {
      Authorization: 'Bearer token-123',
    });
    expect(enrichedOperation.context.fetchOptions.headers['x-business-scope']).toBeUndefined();
    expect(enrichedOperation.context.fetchOptions.headers.Authorization).toBe('Bearer token-123');
  });

  it('adds x-business-scope alongside X-Dev-Auth when VITE_DEV_AUTH=1', async () => {
    vi.stubEnv('VITE_DEV_AUTH', '1');
    vi.stubEnv('VITE_DEV_AUTH_USER_ID', 'dev-user-123');

    const { authConfig } = await initializeAuth(undefined, ['business-a']);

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

    const { urql, authConfig } = await initializeAuth(undefined, ['business-a']);

    const operation = { context: { ...urql.UNSCOPED_OPERATION_CONTEXT } };
    const enrichedOperation = authConfig.addAuthToOperation(operation);

    expect(appendHeadersMock).toHaveBeenCalledWith(operation, {
      'X-Dev-Auth': 'dev-user-123',
    });
    expect(enrichedOperation.context.fetchOptions.headers['x-business-scope']).toBeUndefined();
  });

  it('detects only UNAUTHENTICATED GraphQL auth errors', async () => {
    const { authConfig } = await initializeAuth(async () => null);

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
    const { authConfig } = await initializeAuth(async () => null);

    // The token is valid — the account just has no workspace. Refreshing it
    // cannot help, and doing so drags the user through a pointless re-login.
    const onboardingError = {
      graphQLErrors: [{ extensions: { code: 'ONBOARDING_REQUIRED' } }],
    };

    expect(authConfig.didAuthError(onboardingError)).toBe(false);
  });

  it('does not eagerly trigger auth refresh before a server auth error', async () => {
    const { authConfig } = await initializeAuth(async () => null);

    expect(authConfig.willAuthError()).toBe(false);
  });

  it("refreshAuth forces a fresh token with cacheMode 'off'", async () => {
    const provider = vi
      .fn<TestAccessTokenProvider>()
      .mockResolvedValueOnce('cached-token')
      .mockResolvedValueOnce('fresh-token');

    const { authConfig } = await initializeAuth(provider);

    await authConfig.refreshAuth();

    expect(provider).toHaveBeenNthCalledWith(2, { cacheMode: 'off' });

    const operation = { context: {} };
    const refreshedOperation = authConfig.addAuthToOperation(operation);
    expect(refreshedOperation.context.fetchOptions.headers.Authorization).toBe('Bearer fresh-token');
  });

  it('redirects to /login when forced refresh reports unauthenticated', async () => {
    vi.stubGlobal('location', { href: 'http://localhost/' });

    const provider = vi
      .fn<TestAccessTokenProvider>()
      .mockResolvedValueOnce('initial-token')
      .mockResolvedValueOnce({ status: 'unauthenticated' });

    const { authConfig } = await initializeAuth(provider);

    await authConfig.refreshAuth();

    expect(globalThis.location.href).toBe(`${ROUTES.LOGIN}?reauth=1`);
  });

  it('resumes with a fresh token after interactive re-auth instead of redirecting', async () => {
    vi.stubGlobal('location', { href: 'http://localhost/' });

    const provider = vi
      .fn<TestAccessTokenProvider>()
      .mockResolvedValueOnce('initial-token')
      .mockResolvedValueOnce({ status: 'unauthenticated' })
      .mockResolvedValueOnce('fresh-token');

    const { setReauthHandler } = await import('../lib/reauth-coordinator.js');
    setReauthHandler(async () => 'authenticated');

    try {
      const { authConfig } = await initializeAuth(provider);

      await authConfig.refreshAuth();

      expect(globalThis.location.href).toBe('http://localhost/');
      const operation = authConfig.addAuthToOperation({ context: {} });
      expect(operation.context.fetchOptions.headers.Authorization).toBe('Bearer fresh-token');
    } finally {
      setReauthHandler(null);
    }
  });

  it('redirects to login when interactive re-auth is declined', async () => {
    vi.stubGlobal('location', { href: 'http://localhost/' });

    const provider = vi
      .fn<TestAccessTokenProvider>()
      .mockResolvedValueOnce('initial-token')
      .mockResolvedValueOnce({ status: 'unauthenticated' });

    const { setReauthHandler } = await import('../lib/reauth-coordinator.js');
    setReauthHandler(async () => 'redirect');

    try {
      const { authConfig } = await initializeAuth(provider);

      await authConfig.refreshAuth();

      expect(globalThis.location.href).toBe(`${ROUTES.LOGIN}?reauth=1`);
    } finally {
      setReauthHandler(null);
    }
  });

  it('redirects to /login?reauth=1 only once when repeated unauthenticated refresh attempts fail', async () => {
    vi.stubGlobal('location', { href: 'http://localhost/' });

    const provider = vi
      .fn<TestAccessTokenProvider>()
      .mockResolvedValueOnce('initial-token')
      .mockResolvedValueOnce({ status: 'unauthenticated' })
      .mockResolvedValueOnce({ status: 'unauthenticated' });

    const { authConfig } = await initializeAuth(provider);

    await authConfig.refreshAuth();
    await authConfig.refreshAuth();

    expect(globalThis.location.href).toBe(`${ROUTES.LOGIN}?reauth=1`);
  });

  it('does not redirect to login when forced refresh fails with a transient error', async () => {
    vi.stubGlobal('location', { href: 'http://localhost/' });

    const provider = vi
      .fn<TestAccessTokenProvider>()
      .mockResolvedValueOnce('initial-token')
      .mockRejectedValueOnce(new Error('network timeout'));

    const { authConfig } = await initializeAuth(provider);

    await expect(authConfig.refreshAuth()).rejects.toThrow('network timeout');
    expect(globalThis.location.href).toBe('http://localhost/');

    const operation = authConfig.addAuthToOperation({ context: {} });
    expect(operation.context.fetchOptions.headers.Authorization).toBe('Bearer initial-token');
  });

  it('silent refresh keeps in-flight requests using current token until refresh completes', async () => {
    let resolveRefresh: ((value: string | null) => void) | undefined;
    const refreshPromise = new Promise<string | null>(resolve => {
      resolveRefresh = resolve;
    });

    const provider = vi
      .fn<TestAccessTokenProvider>()
      .mockResolvedValueOnce('token-before-refresh')
      .mockImplementationOnce(() => refreshPromise);

    const { authConfig } = await initializeAuth(provider);

    const pendingRefresh = authConfig.refreshAuth();

    const inFlightOperation = authConfig.addAuthToOperation({ context: {} });
    expect(inFlightOperation.context.fetchOptions.headers.Authorization).toBe(
      'Bearer token-before-refresh',
    );

    resolveRefresh?.('token-after-refresh');
    await pendingRefresh;

    const postRefreshOperation = authConfig.addAuthToOperation({ context: {} });
    expect(postRefreshOperation.context.fetchOptions.headers.Authorization).toBe(
      'Bearer token-after-refresh',
    );
  });

  it('places retryExchange after authExchange and before fetchExchange', async () => {
    // Order is the point: authExchange must see one settled result rather than
    // each retry attempt, so retries cannot interact with didAuthError /
    // refreshAuth. fetchExchange stays last.
    await initializeAuth(async () => 'token-123');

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
    await initializeAuth(async () => 'token-123');

    const { retryIf } = retryExchangeMock.mock.calls[0][0];

    expect(retryIf({ networkError: new Error('offline') }, { kind: 'query' })).toBe(true);
    expect(retryIf({ graphQLErrors: [{ message: 'nope' }] }, { kind: 'query' })).toBe(false);
  });

  it('never retries a mutation, even on a network error', async () => {
    // `@urql/exchange-retry` does NOT exclude mutations on its own — `retryIf`
    // alone decides. Without this guard a write that failed mid-flight would be
    // resubmitted, and none of our mutations are idempotent.
    await initializeAuth(async () => 'token-123');

    const { retryIf } = retryExchangeMock.mock.calls[0][0];

    expect(retryIf({ networkError: new Error('offline') }, { kind: 'mutation' })).toBe(false);
  });

  it('uses VITE_GRAPHQL_URL for the client endpoint when set', async () => {
    vi.stubEnv('VITE_GRAPHQL_URL', 'https://example.test/graphql');

    await initializeAuth(async () => 'token-123');

    expect(createClientMock).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'https://example.test/graphql' }),
    );
  });

  it('falls back to the per-MODE endpoint when VITE_GRAPHQL_URL is unset', async () => {
    // Vite substitutes an unset `define` with an empty string rather than
    // dropping the key, so an empty value has to read as "not configured".
    vi.stubEnv('VITE_GRAPHQL_URL', '');

    await initializeAuth(async () => 'token-123');

    expect(createClientMock).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'http://localhost:4000/graphql' }),
    );
  });

  it('keeps existing Auth0 token flow untouched when VITE_DEV_AUTH is disabled', async () => {
    vi.stubEnv('VITE_DEV_AUTH', '0');
    vi.stubEnv('VITE_DEV_AUTH_USER_ID', 'dev-user-123');

    const provider = vi.fn(async () => 'token-abc');
    const { authConfig } = await initializeAuth(provider);

    const operation = { context: {} };
    const enrichedOperation = authConfig.addAuthToOperation(operation);

    expect(enrichedOperation.context.fetchOptions.headers.Authorization).toBe('Bearer token-abc');
    expect(enrichedOperation.context.fetchOptions.headers['X-Dev-Auth']).toBeUndefined();
  });

  it('resets the mutation dedupe guard on a business-scope switch', async () => {
    // Most mutations take their owner from the scope header, not their variables, so the same
    // call for another business is not a duplicate.
    const { urql } = await initializeAuth(async () => 'token-123', ['business-a']);
    resetMutationDedupeMock.mockClear();

    urql.setBusinessScope(['business-b']);

    expect(resetMutationDedupeMock).toHaveBeenCalledTimes(1);
  });

  it('resets the mutation dedupe guard when the client is reset, as on logout', async () => {
    const { urql } = await initializeAuth(async () => 'token-123');
    resetMutationDedupeMock.mockClear();

    urql.resetUrqlClientAndNotify();

    expect(resetMutationDedupeMock).toHaveBeenCalledTimes(1);
  });

  describe('a business scope the server refuses', () => {
    const SCOPE_KEY = 'urql:businessScope';

    function lastOnResult(): (result: unknown) => void {
      const call = mapExchangeMock.mock.calls.at(-1);
      if (!call) {
        throw new Error('mapExchange was not called');
      }
      return call[0].onResult;
    }

    function rejection(context: Record<string, unknown> = {}, reason = 'BUSINESS_SCOPE_REJECTED') {
      return {
        operation: { kind: 'query', context },
        error: {
          graphQLErrors: [
            {
              message: 'X-Business-Scope contains businesses outside your membership',
              extensions: { code: 'FORBIDDEN', reason },
            },
          ],
        },
      };
    }

    it('drops the saved scope, so the user context is read again across every business', async () => {
      // A membership removed elsewhere leaves the scope in localStorage naming a business the
      // caller can no longer read; every request, the boot one included, is then refused.
      const { urql } = await initializeAuth(async () => 'token-123', ['business-a', 'business-b']);
      expect(localStorage.getItem(SCOPE_KEY)).toBe('business-a,business-b');
      resetMutationDedupeMock.mockClear();

      lastOnResult()(rejection());
      await Promise.resolve();

      expect(urql.getBusinessScopeIds()).toEqual([]);
      expect(localStorage.getItem(SCOPE_KEY)).toBeNull();
      // The client was swapped, which is what makes mounted queries read again.
      expect(resetMutationDedupeMock).toHaveBeenCalledTimes(1);
      expect(toastInfoMock).toHaveBeenCalledTimes(1);
      expect(toastErrorMock).not.toHaveBeenCalled();
    });

    it('drops it once when several operations are refused together', async () => {
      const { urql } = await initializeAuth(async () => 'token-123', ['business-a']);
      resetMutationDedupeMock.mockClear();

      const onResult = lastOnResult();
      onResult(rejection());
      onResult(rejection());
      onResult(rejection());
      await Promise.resolve();

      expect(urql.getBusinessScopeIds()).toEqual([]);
      expect(resetMutationDedupeMock).toHaveBeenCalledTimes(1);
      expect(toastInfoMock).toHaveBeenCalledTimes(1);
    });

    it('keeps the scope when the refused operation sent its own business instead', async () => {
      // `operationContextForBusiness` opts out of the app-wide scope and sends one header of its
      // own; clearing the global scope would not change that answer.
      const { urql } = await initializeAuth(async () => 'token-123', ['business-a']);

      lastOnResult()(rejection({ skipBusinessScope: true }));
      await Promise.resolve();

      expect(urql.getBusinessScopeIds()).toEqual(['business-a']);
      expect(toastInfoMock).not.toHaveBeenCalled();
    });

    it('keeps the scope for any other FORBIDDEN error', async () => {
      const { urql } = await initializeAuth(async () => 'token-123', ['business-a']);

      lastOnResult()(rejection({}, 'SOMETHING_ELSE'));
      await Promise.resolve();

      expect(urql.getBusinessScopeIds()).toEqual(['business-a']);
    });
  });
});
