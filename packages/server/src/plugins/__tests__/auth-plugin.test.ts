import { createSchema, createYoga } from 'graphql-yoga';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authPlugin, type RawAuth } from '../auth-plugin.js';
import { handleDevBypassAuth } from '../../modules/auth/providers/auth-context.provider.js';

vi.mock('../../modules/auth/providers/auth-context.provider.js', () => ({
  handleDevBypassAuth: vi.fn(),
}));

describe('authPlugin', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const createTestYoga = (options?: Parameters<typeof authPlugin>[0]) => {
    const mockPool = {
      query: vi.fn(),
    };

    return createYoga({
      plugins: [authPlugin(options)],
      schema: createSchema({
        typeDefs: `type Query { test: String }`,
        resolvers: {
          Query: {
            test: (_: unknown, __: unknown, context: { rawAuth: RawAuth, pool: typeof mockPool }) => {
              return JSON.stringify(context.rawAuth);
            },
          },
        },
      }),
      context: ({ request }) => ({
        request,
        pool: mockPool,
        rawAuth: { authType: null, token: null } as RawAuth,
      }),
    });
  };

  it('should extract JWT token from Authorization header', async () => {
    const yoga = createTestYoga();
    const token = 'valid.jwt.token';

    const response = await yoga.fetch('http://localhost:4000/graphql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ query: '{ test }' }),
    });

    const result = await response.json();
    const rawAuth = JSON.parse(result.data.test);

    expect(rawAuth).toEqual({
      authType: 'jwt',
      token,
    });
  });

  it('should extract API key from X-API-Key header', async () => {
    const yoga = createTestYoga();
    const key = 'active-api-key';

    const response = await yoga.fetch('http://localhost:4000/graphql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': key,
      },
      body: JSON.stringify({ query: '{ test }' }),
    });

    const result = await response.json();
    const rawAuth = JSON.parse(result.data.test);

    expect(rawAuth).toEqual({
      authType: 'apiKey',
      token: key,
    });
  });

  it('should prioritize JWT when both headers are present', async () => {
    const yoga = createTestYoga();
    const token = 'jwt.token.priority';
    const key = 'ignored-api-key';

    const response = await yoga.fetch('http://localhost:4000/graphql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-API-Key': key,
      },
      body: JSON.stringify({ query: '{ test }' }),
    });

    const result = await response.json();
    const rawAuth = JSON.parse(result.data.test);

    expect(rawAuth).toEqual({
      authType: 'jwt',
      token,
    });
  });

  it('should return null auth for missing headers', async () => {
    const yoga = createTestYoga();

    const response = await yoga.fetch('http://localhost:4000/graphql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query: '{ test }' }),
    });

    const result = await response.json();
    const rawAuth = JSON.parse(result.data.test);

    expect(rawAuth).toEqual({
      authType: null,
      token: null,
    });
  });

  it('should iterate gracefully on malformed Authorization header', async () => {
    const yoga = createTestYoga();

    const response = await yoga.fetch('http://localhost:4000/graphql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Basic somecreds',
      },
      body: JSON.stringify({ query: '{ test }' }),
    });

    const result = await response.json();
    const rawAuth = JSON.parse(result.data.test);

    // Should return null unless X-API-Key is also present (checked in logic)
    expect(rawAuth).toEqual({
      authType: null,
      token: null,
    });
  });

  it('should handle empty tokens as null', async () => {
    const yoga = createTestYoga();

    const response = await yoga.fetch('http://localhost:4000/graphql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ', // Empty token part
        'X-API-Key': '   ', // Whitespace only
      },
      body: JSON.stringify({ query: '{ test }' }),
    });

    const result = await response.json();
    const rawAuth = JSON.parse(result.data.test);

    expect(rawAuth).toEqual({
      authType: null,
      token: null,
    });
  });

  it('should ignore X-Dev-Auth when allowDevAuth is not set', async () => {
    vi.mocked(handleDevBypassAuth).mockResolvedValue({
      authType: 'devBypass',
      token: 'dev-user',
      tenant: { businessId: 'biz-1' },
      user: {
        userId: 'dev-user',
        email: 'dev-user',
        roleId: 'business_owner',
        permissions: [],
        emailVerified: true,
        permissionsVersion: 0,
      },
    });

    const yoga = createTestYoga();

    const response = await yoga.fetch('http://localhost:4000/graphql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Dev-Auth': 'dev-user',
      },
      body: JSON.stringify({ query: '{ test }' }),
    });

    const result = await response.json();
    const rawAuth = JSON.parse(result.data.test);

    expect(handleDevBypassAuth).not.toHaveBeenCalled();
    expect(rawAuth).toEqual({
      authType: null,
      token: null,
    });
  });

  it('should ignore X-Dev-Auth when allowDevAuth is false', async () => {
    const yoga = createTestYoga({ allowDevAuth: false });

    const response = await yoga.fetch('http://localhost:4000/graphql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Dev-Auth': 'dev-user',
        'X-API-Key': 'fallback-key',
      },
      body: JSON.stringify({ query: '{ test }' }),
    });

    const result = await response.json();
    const rawAuth = JSON.parse(result.data.test);

    expect(handleDevBypassAuth).not.toHaveBeenCalled();
    expect(rawAuth).toEqual({
      authType: 'apiKey',
      token: 'fallback-key',
    });
  });

  it('should call handleDevBypassAuth when allowDevAuth is true and X-Dev-Auth is present', async () => {
    vi.mocked(handleDevBypassAuth).mockResolvedValue({
      authType: 'devBypass',
      token: 'dev-user',
      tenant: { businessId: 'biz-1' },
      user: {
        userId: 'dev-user',
        email: 'dev-user',
        roleId: 'business_owner',
        permissions: [],
        emailVerified: true,
        permissionsVersion: 0,
      },
    });

    const yoga = createTestYoga({ allowDevAuth: true });

    const response = await yoga.fetch('http://localhost:4000/graphql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Dev-Auth': 'dev-user',
        Authorization: 'Bearer ignored.jwt.token',
      },
      body: JSON.stringify({ query: '{ test }' }),
    });

    const result = await response.json();
    const rawAuth = JSON.parse(result.data.test);

    expect(handleDevBypassAuth).toHaveBeenCalledWith(
      expect.objectContaining({ query: expect.any(Function) }),
      'dev-user',
    );
    expect(rawAuth).toEqual({
      authType: 'devBypass',
      token: 'dev-user',
    });
  });

  describe('X-Dev-Auth from outside this machine', () => {
    const devUserContext = {
      authType: 'devBypass' as const,
      token: 'dev-user',
      tenant: { businessId: 'biz-1' },
      user: {
        userId: 'dev-user',
        email: 'dev-user',
        roleId: 'business_owner',
        permissions: [],
        emailVerified: true,
        permissionsVersion: 0,
      },
    };

    const send = (url: string, headers: Record<string, string> = {}) =>
      createTestYoga({ allowDevAuth: true }).fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Dev-Auth': 'dev-user', ...headers },
        body: JSON.stringify({ query: '{ test }' }),
      });

    beforeEach(() => {
      vi.mocked(handleDevBypassAuth).mockResolvedValue(devUserContext);
    });

    // A page on another site: CORS lets its preflight through, so the header must be refused here.
    it.each(['https://evil.example', 'http://192.168.1.20:3001', 'null'])(
      'refuses a request from origin %s with 403, before looking the user up',
      async origin => {
        const response = await send('http://localhost:4000/graphql', { Origin: origin });

        expect(response.status).toBe(403);
        const result = await response.json();
        expect(result.data).toBeUndefined();
        expect(result.errors[0].extensions.code).toBe('FORBIDDEN');
        expect(handleDevBypassAuth).not.toHaveBeenCalled();
      },
    );

    // A DNS-rebound page reaches the server under its own host name, and a same-origin GET carries
    // no Origin at all, so the host is checked too.
    it('refuses a request for a host that is not loopback', async () => {
      const response = await send('http://evil.example:4000/graphql');

      expect(response.status).toBe(403);
      expect(handleDevBypassAuth).not.toHaveBeenCalled();
    });

    it.each(['http://localhost:3001', 'http://127.0.0.1:4183', 'http://[::1]:3001'])(
      'accepts a page on this machine (%s)',
      async origin => {
        const response = await send('http://localhost:4000/graphql', { Origin: origin });

        expect(response.status).toBe(200);
        const result = await response.json();
        expect(JSON.parse(result.data.test)).toEqual({ authType: 'devBypass', token: 'dev-user' });
      },
    );

    it('accepts a client that sends no Origin, on 127.0.0.1', async () => {
      const response = await send('http://127.0.0.1:4000/graphql');

      const result = await response.json();
      expect(JSON.parse(result.data.test)).toEqual({ authType: 'devBypass', token: 'dev-user' });
    });

    it('leaves requests without X-Dev-Auth alone, whatever their origin', async () => {
      const response = await createTestYoga({ allowDevAuth: true }).fetch(
        'http://evil.example:4000/graphql',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'https://evil.example',
            Authorization: 'Bearer some.jwt.token',
          },
          body: JSON.stringify({ query: '{ test }' }),
        },
      );

      const result = await response.json();
      expect(JSON.parse(result.data.test)).toEqual({ authType: 'jwt', token: 'some.jwt.token' });
    });
  });
});
