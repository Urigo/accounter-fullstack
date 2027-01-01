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

  it('should extract an access token from the Authorization header', async () => {
    const yoga = createTestYoga();
    const token = 'acct_pat_of-somebody';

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
      authType: 'accessToken',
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

  it('should prioritize the access token when both headers are present', async () => {
    const yoga = createTestYoga();
    const token = 'acct_pat_priority';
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
      authType: 'accessToken',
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
        Authorization: 'Bearer acct_pat_ignored',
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
    const jwtFrom = (iss: string) =>
      [{ alg: 'RS256' }, { iss }]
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
    });

    // Nobody can use these here. The request counts as one without credentials, and the log gets to
    // know that it had a token.
    const UNKNOWN = { authType: null, token: null, refusedToken: 'unknown' };
    const NOT_FROM_MCP_SERVER = { authType: null, token: null, refusedToken: 'mcp' };

    it('one that somebody else gave out, which is nobody here', async () => {
      for (const token of [jwtFrom('https://login.example.com/'), jwtFrom(''), 'not a token']) {
        expect(await rawAuthOf(token)).toEqual(UNKNOWN);
        expect(await rawAuthOf(token, FROM_MCP_SERVER)).toEqual(UNKNOWN);
        // Nor does it fall back to other credentials of the request.
        expect(await rawAuthOf(token, { 'X-API-Key': 'key' })).toEqual(UNKNOWN);
      }
    });

    it("an assistant's token on a server without the MCP server, which is nobody either", async () => {
      expect(
        await rawAuthOf(OURS, FROM_MCP_SERVER, { signIn: { ...signIn, mcp: null } }),
      ).toEqual(UNKNOWN);
    });

    it("an assistant's token, only from the MCP server and only as an agent", async () => {
      expect(await rawAuthOf(OURS, FROM_MCP_SERVER)).toEqual({ authType: 'mcp', token: OURS });

      const { 'X-MCP-Server-Secret': secret, ...asAgent } = FROM_MCP_SERVER;
      expect(await rawAuthOf(OURS, asAgent)).toEqual(NOT_FROM_MCP_SERVER);
      for (const wrong of ['', secret.slice(1), secret.replace('s', 'x')]) {
        expect(await rawAuthOf(OURS, { ...asAgent, 'X-MCP-Server-Secret': wrong })).toEqual(
          NOT_FROM_MCP_SERVER,
        );
      }
      // Without the header that puts it under the rules for agents.
      expect(await rawAuthOf(OURS, { 'X-MCP-Server-Secret': secret })).toEqual(
        NOT_FROM_MCP_SERVER,
      );
    });
  });
});
