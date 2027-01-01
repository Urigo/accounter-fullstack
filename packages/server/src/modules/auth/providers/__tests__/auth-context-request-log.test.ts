import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLogWriter } from '../../../../observability/log.js';
import type { RawAuth } from '../../../../plugins/auth-plugin.js';
import type { Environment, RequestLogState } from '../../../../shared/types/index.js';
import type { DBProvider } from '../../../app-providers/db.provider.js';
import { AuthContextProvider } from '../auth-context.provider.js';

function requestLogState(): RequestLogState {
  return {
    startedAt: 0,
    requestId: 'req-1',
    correlationId: null,
    operationName: null,
    operationType: null,
    userId: null,
    businessId: null,
    executed: false,
    errorCount: 0,
    errorCodes: new Set(),
    logged: false,
  };
}

function apiKeyDb(rows: unknown[]) {
  return {
    query: vi.fn().mockResolvedValueOnce({ rows }).mockResolvedValue({ rows: [] }),
  } as unknown as DBProvider;
}

describe('AuthContextProvider request log identity', () => {
  it('records the user and business once auth resolves', async () => {
    const requestLog = requestLogState();
    const provider = new AuthContextProvider(
      {} as Environment,
      { authType: 'apiKey', token: 'plaintext-key' },
      apiKeyDb([{ id: 'key-1', business_id: 'business-1', role_id: 'scraper' }]),
      { requestLog } as unknown as GraphQLModules.GlobalContext,
    );

    await provider.getAuthContext();

    expect(requestLog.userId).toBe('api-key:key-1');
    expect(requestLog.businessId).toBe('business-1');
  });

  it('records nothing when auth fails', async () => {
    const requestLog = requestLogState();
    const provider = new AuthContextProvider(
      {} as Environment,
      { authType: 'apiKey', token: 'unknown-key' },
      apiKeyDb([]),
      { requestLog } as unknown as GraphQLModules.GlobalContext,
    );

    await expect(provider.getAuthContext()).resolves.toBeNull();

    expect(requestLog.userId).toBeNull();
    expect(requestLog.businessId).toBeNull();
  });

  it('records no business for a context without a tenant', async () => {
    const requestLog = requestLogState();
    const provider = new AuthContextProvider(
      { gatewayControlPlane: { token: 'cp-token' } } as unknown as Environment,
      { authType: 'gatewayControlPlane', token: 'cp-token' },
      {} as DBProvider,
      { requestLog } as unknown as GraphQLModules.GlobalContext,
    );

    await provider.getAuthContext();

    expect(requestLog.userId).toBe('gateway-control-plane');
    expect(requestLog.businessId).toBeNull();
  });
});

describe('credentials that open nothing', () => {
  let lines: Record<string, unknown>[];

  beforeEach(() => {
    lines = [];
    setLogWriter(line => void lines.push(JSON.parse(line)));
  });

  afterEach(() => setLogWriter());

  const requestFrom = (ipAddress: string) =>
    ({
      request: new Request('https://api.example.com/graphql', {
        headers: { 'cf-connecting-ip': ipAddress },
      }),
    }) as unknown as GraphQLModules.GlobalContext;

  const providerFor = (rawAuth: RawAuth, rows: unknown[] = []) =>
    new AuthContextProvider(
      { gatewayControlPlane: { token: 'the-right-token' } } as unknown as Environment,
      rawAuth,
      apiKeyDb(rows),
      requestFrom('192.0.2.1'),
    );

  it.each<RawAuth['authType']>(['apiKey', 'gatewayControlPlane', 'session', 'accessToken'])(
    'are in the log once, with where they came from and not with what they were: %s',
    async authType => {
      const db = { pool: { query: vi.fn().mockResolvedValue({ rows: [] }) }, query: vi.fn() };
      db.query.mockResolvedValue({ rows: [] });
      const provider = new AuthContextProvider(
        { gatewayControlPlane: { token: 'the-right-token' } } as unknown as Environment,
        { authType, token: 'a-wrong-one' },
        db as unknown as DBProvider,
        requestFrom('192.0.2.1'),
      );

      // Every field of an operation that needs to know asks for itself.
      await Promise.allSettled([
        provider.getAuthContext(),
        provider.getAuthContext(),
        provider.getCallerIdentity(),
      ]);

      expect(lines).toMatchObject([
        { msg: 'credentials-refused', level: 'info', authType, ipAddress: '192.0.2.1' },
      ]);
      expect(JSON.stringify(lines)).not.toContain('a-wrong-one');
    },
  );

  it.each(['mcp', 'unknown'] as const)(
    'are in the log once when they are a token that nobody can use here: %s',
    async refusedToken => {
      const provider = providerFor({ authType: null, token: null, refusedToken });

      const contexts = [provider.getAuthContext(), provider.getAuthContext()];

      // It is refused as before: the request has no credentials.
      expect(await Promise.all(contexts)).toEqual([null, null]);
      expect(lines).toMatchObject([
        {
          msg: 'credentials-refused',
          level: 'info',
          authType: refusedToken,
          ipAddress: '192.0.2.1',
        },
      ]);
    },
  );

  it('are not in the log when they work, or when there are none', async () => {
    const key = { id: 'key-1', business_id: 'business-1', role_id: 'scraper' };
    await providerFor({ authType: 'apiKey', token: 'a-key' }, [key]).getAuthContext();
    await providerFor({
      authType: 'gatewayControlPlane',
      token: 'the-right-token',
    }).getAuthContext();
    await providerFor({ authType: null, token: null }).getAuthContext();
    expect(lines).toEqual([]);
  });
});
