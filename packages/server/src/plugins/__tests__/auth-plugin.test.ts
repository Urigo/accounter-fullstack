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

  describe('tells bearer tokens apart', () => {
    const signIn = {
      publicUrl: 'https://api.accounter.test',
      allowedOrigins: new Set(['https://app.accounter.test']),
      secureCookies: true,
      mcp: { resourceUrl: 'https://mcp.accounter.test/mcp', serverSecret: 's'.repeat(32) },
    };
    const jwtFrom = (iss: string, claims: object = {}) =>
      [{ alg: 'RS256' }, { iss, ...claims }]
        .map(part => Buffer.from(JSON.stringify(part)).toString('base64url'))
        .join('.') + '.signature';
    const OURS = jwtFrom(signIn.publicUrl);
    const FROM_MCP_SERVER = {
      'X-MCP-Server-Secret': signIn.mcp.serverSecret,
      'X-Agent-Client': 'Claude',
    };

    async function rawAuthOf(
      token: string,
      headers: Record<string, string> = {},
      options: Parameters<typeof authPlugin>[0] = { signIn },
    ): Promise<RawAuth> {
      const response = await createTestYoga(options).fetch('http://localhost:4000/graphql', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...headers,
        },
        body: JSON.stringify({ query: '{ test }' }),
      });
      return JSON.parse((await response.json()).data.test);
    }

    it('an access token that someone made', async () => {
      const token = `acct_pat_${'a'.repeat(43)}`;
      expect(await rawAuthOf(token)).toEqual({ authType: 'accessToken', token });
      // Also where people still sign in with Auth0.
      expect(await rawAuthOf(token, {}, {})).toEqual({ authType: 'accessToken', token });
    });

    it('a token of Auth0', async () => {
      const token = jwtFrom('https://accounter.auth0.test/');
      expect(await rawAuthOf(token)).toEqual({ authType: 'jwt', token });
      expect(await rawAuthOf(token, FROM_MCP_SERVER)).toEqual({ authType: 'jwt', token });
      expect(await rawAuthOf('not a token')).toEqual({ authType: 'jwt', token: 'not a token' });
    });

    it('a token that Auth0 gave an assistant, once the web app is known', async () => {
      const auth0 = { webClientId: 'web-app' };
      const issuer = 'https://accounter.auth0.test/';
      // The claim with the app's name depends on the token profile that the API has at Auth0.
      for (const claim of ['azp', 'client_id']) {
        const ofWebApp = jwtFrom(issuer, { [claim]: 'web-app' });
        expect(await rawAuthOf(ofWebApp, {}, { auth0 })).toEqual({
          authType: 'jwt',
          token: ofWebApp,
        });

        const token = jwtFrom(issuer, { [claim]: 'an-assistant' });
        expect(await rawAuthOf(token, { 'X-Agent-Client': 'Claude' }, { auth0 })).toEqual({
          authType: 'auth0App',
          token,
        });
        expect(await rawAuthOf(token, {}, { auth0 })).toEqual({ authType: null, token: null });
      }
      const ofUnknownApp = jwtFrom(issuer);
      expect(await rawAuthOf(ofUnknownApp, {}, { auth0 })).toEqual({ authType: null, token: null });
    });

    it("an assistant's token, only from the MCP server and only as an agent", async () => {
      expect(await rawAuthOf(OURS, FROM_MCP_SERVER)).toEqual({ authType: 'mcp', token: OURS });

      const nobody = { authType: null, token: null };
      const { 'X-MCP-Server-Secret': secret, ...asAgent } = FROM_MCP_SERVER;
      expect(await rawAuthOf(OURS, asAgent)).toEqual(nobody);
      for (const wrong of ['', secret.slice(1), secret.replace('s', 'x')]) {
        expect(await rawAuthOf(OURS, { ...asAgent, 'X-MCP-Server-Secret': wrong })).toEqual(nobody);
      }
      // Without the header that puts it under the rules for agents.
      expect(await rawAuthOf(OURS, { 'X-MCP-Server-Secret': secret })).toEqual(nobody);
    });
  });
});
