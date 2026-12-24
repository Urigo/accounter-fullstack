import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TokenVerificationError, type AuthPrincipal } from '../auth/token.js';
import { fakeServer } from '../native/__tests__/native-harness.js';
import { setNativeUpstream } from '../native/upstream.js';

/**
 * End-to-end integration / security tests.
 *
 * These drive the real HTTP server in-process over a loopback socket and
 * exercise the full request pipeline — routing, OAuth discovery, the 401
 * challenge, bearer verification, upstream membership resolution, per-tool
 * authorization, and the error taxonomy. Only the true external dependencies
 * are replaced, so the suite stays deterministic and service-free:
 *
 * - `verifyAccessToken` (would otherwise fetch a remote JWKS), and
 * - the GraphQL server, in the two ways this server reaches it: the upstream
 *   client that resolves the caller's memberships, and the endpoint the four
 *   tools send their operations to.
 *
 * Everything between — the transport, auth context, policy, and tools — is the
 * real production code.
 */

// --- Mock the Auth0 verifier: map opaque test tokens to principals. ---------
vi.mock('../auth/verifier.js', () => ({
  verifyAccessToken: vi.fn(async (token: string): Promise<AuthPrincipal> => {
    const base = {
      issuer: 'https://tenant.auth0.com/',
      audience: 'mcp-api',
      expiresAt: undefined,
    };
    if (token === 'owner-token') {
      return {
        ...base,
        subject: 'user-owner',
        scopes: ['business_owner'],
        email: 'owner@example.com',
        claims: { sub: 'user-owner' },
      };
    }
    if (token === 'viewer-token') {
      // Authenticated, but holds no roles/scopes.
      return {
        ...base,
        subject: 'user-viewer',
        scopes: [],
        email: 'viewer@example.com',
        claims: { sub: 'user-viewer' },
      };
    }
    throw new TokenVerificationError('token is invalid');
  }),
}));

// --- The GraphQL server, in the two ways this server reaches it. -------------
const AUTHORIZED_BUSINESS = 'aa000000-0000-4000-8000-000000000001';
const OTHER_BUSINESS = 'bb000000-0000-4000-8000-000000000999';

/**
 * The membership bootstrap, through the upstream client. It answers by the forwarded caller: the
 * owner holds a business, the viewer holds none. Every call is recorded with the business scope
 * it carried, because the query that discovers the scope must never carry one.
 */
const bootstrapCalls: Array<{ query: string; businessScope?: readonly string[] }> = [];

const fakeUpstreamClient = {
  query: vi.fn(
    async (
      request: { query: string },
      context: { authorization?: string; businessScope?: readonly string[] },
    ) => {
      bootstrapCalls.push({ query: request.query, businessScope: context.businessScope });
      if (!request.query.includes('myMemberships')) {
        throw new Error(`the upstream client is for the membership bootstrap only: ${request.query}`);
      }
      if (context.authorization === 'Bearer owner-token') {
        // Upstream payload keys, not the internal shape: `myMemberships` rows arrive as
        // `businessId` and `coerceMembership` maps them onto the internal `memberBusinessId`.
        return {
          myMemberships: [
            { businessId: AUTHORIZED_BUSINESS, roleId: 'business_owner', businessName: 'Acme Ltd' },
          ],
        };
      }
      return { myMemberships: [] };
    },
  ),
};

vi.mock('../upstream/default-client.js', () => ({
  getUpstreamClient: () => fakeUpstreamClient,
  resetUpstreamClient: () => {},
}));

/** The endpoint the four tools send to. It records each request and answers by its document. */
const graphql = fakeServer({
  execute: request => {
    const document = String(request.body.query ?? '');
    if (document.includes('addTag')) {
      return { data: { addTag: true } };
    }
    if (document.includes('allTags')) {
      return { data: { allTags: [{ id: 'tag-1', name: 'travel' }] } };
    }
    return { data: {} };
  },
  search: () => ({ sdl: 'type Query {\n  allTags: [Tag!]!\n}' }),
});

// ---------------------------------------------------------------------------

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  vi.stubEnv('MCP_PUBLIC_BASE_URL', 'https://mcp.example.com');
  vi.stubEnv('AUTH0_ISSUER_URL', 'https://tenant.auth0.com/');
  vi.stubEnv('AUTH0_AUDIENCE', 'mcp-api');
  vi.stubEnv('GRAPHQL_UPSTREAM_URL', 'http://localhost:4000/graphql');
  vi.stubEnv('MCP_ENABLED', '1');
  const { resetEnvCache } = await import('../config/env.js');
  resetEnvCache();
  setNativeUpstream(graphql.graphql);

  const { createHttpServer } = await import('../server.js');
  server = createHttpServer();
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close(error => (error ? reject(error) : resolve())),
  );
  setNativeUpstream();
  const { resetEnvCache } = await import('../config/env.js');
  vi.unstubAllEnvs();
  resetEnvCache();
});

type JsonRecord = Record<string, unknown>;

interface ToolCallResult {
  isError?: boolean;
  content: Array<{ type: string; text: string }>;
  structuredContent?: unknown;
}

async function getPath(path: string, token?: string) {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  return res;
}

async function rpcTo(
  url: string,
  method: string,
  { params, token, id = 1 }: { params?: unknown; token?: string; id?: number | string | null } = {},
) {
  const res = await fetch(`${url}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, ...(params !== undefined && { params }) }),
  });
  return res;
}

const rpc = (method: string, options?: Parameters<typeof rpcTo>[2]) =>
  rpcTo(baseUrl, method, options);

/** Call a tool and return its result with the text it answered in. */
async function callToolAt(url: string, name: string, args: JsonRecord, token: string) {
  const res = await rpcTo(url, 'tools/call', { params: { name, arguments: args }, token });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { result: ToolCallResult };
  return { ...body.result, text: body.result.content.map(part => part.text).join('\n') };
}

const callTool = (name: string, args: JsonRecord, token: string) =>
  callToolAt(baseUrl, name, args, token);

async function listToolNames(url: string, token = 'owner-token'): Promise<string[]> {
  const res = await rpcTo(url, 'tools/list', { token });
  return ((await res.json()) as { result: { tools: Array<{ name: string }> } }).result.tools.map(
    tool => tool.name,
  );
}

const TAGS = 'query { allTags { id name } }';
const ADD_TAG = 'mutation { addTag(name: "travel") }';

describe('discovery and the 401 challenge', () => {
  it('serves health without auth', async () => {
    const res = await getPath('/health');
    expect(res.status).toBe(200);
    expect(((await res.json()) as JsonRecord).status).toBe('ok');
  });

  it('serves OAuth protected-resource metadata', async () => {
    const res = await getPath('/.well-known/oauth-protected-resource');
    expect(res.status).toBe(200);
    const body = (await res.json()) as JsonRecord;
    expect(body.resource).toBe('https://mcp.example.com');
    expect(body.authorization_servers).toEqual(['https://tenant.auth0.com/']);
  });

  it('serves the path-suffixed OAuth protected-resource metadata alias', async () => {
    const res = await getPath('/.well-known/oauth-protected-resource/mcp');
    expect(res.status).toBe(200);
    const body = (await res.json()) as JsonRecord;
    expect(body.resource).toBe('https://mcp.example.com');
    expect(body.authorization_servers).toEqual(['https://tenant.auth0.com/']);
  });

  it('challenges an unauthenticated POST /mcp with 401 + resource_metadata pointer', async () => {
    const res = await rpc('tools/list');
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toContain(
      'resource_metadata="https://mcp.example.com/.well-known/oauth-protected-resource"',
    );
  });

  it('rejects an invalid token with 401 + error="invalid_token"', async () => {
    const res = await rpc('tools/list', { token: 'garbage' });
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toContain('error="invalid_token"');
  });
});

describe('the tools, over the wire', () => {
  it('initializes, naming the caller’s business, and lists the tools that read', async () => {
    const initRes = await rpc('initialize', { token: 'owner-token' });
    expect(initRes.status).toBe(200);
    const { result } = (await initRes.json()) as { result: JsonRecord };
    expect(result.protocolVersion).toBeTruthy();
    expect(result.instructions).toContain('Acme Ltd');

    // MCP_ENABLE_WRITE_TOOLS is unset here, which is the default a deployment upgrades into:
    // the tool that changes data must not appear. Nor is the internal smoke tool advertised.
    expect(await listToolNames(baseUrl)).toEqual([
      'accounter_search',
      'accounter_query',
      'accounter_feedback',
    ]);
  });

  it('answers accounter_mutate as unknown while writes are disabled', async () => {
    const res = await rpc('tools/call', {
      params: { name: 'accounter_mutate', arguments: { mutation: ADD_TAG } },
      token: 'owner-token',
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { error?: { message: string } };
    // Indistinguishable from a nonexistent tool — a disabled capability must not
    // announce itself as merely switched off.
    expect(body.error?.message).toMatch(/Unknown tool/);
  });

  it('runs a query as the caller, scoped to their business', async () => {
    const before = graphql.executed.length;
    const result = await callTool('accounter_query', { query: TAGS }, 'owner-token');

    expect(result.isError).toBeUndefined();
    expect(result.text).toContain('travel');
    // Text only: the result is read by a model, and a second copy as JSON would double it.
    expect(result.structuredContent).toBeUndefined();

    expect(graphql.executed).toHaveLength(before + 1);
    const sent = graphql.executed.at(-1)!;
    expect(sent.body.query).toContain('allTags');
    expect(sent.headers['authorization']).toBe('Bearer owner-token');
    expect(sent.headers['x-business-scope']).toBe(AUTHORIZED_BUSINESS);
    expect(sent.headers['x-agent-client']).toBeTruthy();
  });

  it('never scopes the membership bootstrap', async () => {
    bootstrapCalls.length = 0;
    await callTool('accounter_query', { query: TAGS }, 'owner-token');

    expect(bootstrapCalls.length).toBeGreaterThan(0);
    // Scoping the scope-discovery query would be circular; it must stay unscoped.
    for (const call of bootstrapCalls) {
      expect(call.query).toContain('myMemberships');
      expect(call.businessScope).toBeUndefined();
    }
  });

  it('searches the schema for a caller with no business: the schema is not tenant data', async () => {
    const result = await callTool('accounter_search', { intents: ['tags'] }, 'viewer-token');

    expect(result.isError).toBeUndefined();
    expect(result.text).toContain('allTags');
  });
});

describe('tenant isolation and authorization', () => {
  it('refuses a business outside the memberships, before anything is sent', async () => {
    const before = graphql.executed.length;
    const result = await callTool(
      'accounter_query',
      { query: TAGS, business: OTHER_BUSINESS },
      'owner-token',
    );

    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/^VALIDATION_ERROR: /);
    expect(graphql.executed).toHaveLength(before);
  });

  it('refuses the data tools to an authenticated caller with no business', async () => {
    const before = graphql.executed.length;
    const result = await callTool('accounter_query', { query: TAGS }, 'viewer-token');

    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/^AUTHORIZATION_ERROR: /);
    expect(graphql.executed).toHaveLength(before);
  });
});

describe('malformed input and error taxonomy', () => {
  it('maps an unknown tool-input field to a VALIDATION_ERROR that names it', async () => {
    const result = await callTool('accounter_query', { query: TAGS, bogusField: true }, 'owner-token');

    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/^VALIDATION_ERROR: /);
    expect(result.text).toContain('bogusField');
  });

  it('refuses a mutation sent through the tool that reads', async () => {
    const before = graphql.executed.length;
    const result = await callTool('accounter_query', { query: ADD_TAG }, 'owner-token');

    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/^VALIDATION_ERROR: /);
    expect(graphql.executed).toHaveLength(before);
  });

  it('maps a non-existent tool name to a JSON-RPC InvalidParams error', async () => {
    const res = await rpc('tools/call', {
      params: { name: 'accounter_not_a_tool', arguments: {} },
      token: 'owner-token',
    });
    const body = (await res.json()) as { error?: { code: number; message: string } };
    expect(body.error?.code).toBe(-32602);
    expect(body.error?.message).toContain('Unknown tool');
  });

  it('answers the name of a tool this server used to have like any unknown one', async () => {
    const res = await rpc('tools/call', {
      params: { name: 'accounter_search_charges', arguments: {} },
      token: 'owner-token',
    });
    const body = (await res.json()) as { error?: { code: number; message: string } };
    expect(body.error?.code).toBe(-32602);
    expect(body.error?.message).toBe('Unknown tool: accounter_search_charges');
  });

  it('maps invalid JSON to a JSON-RPC ParseError', async () => {
    const res = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer owner-token' },
      body: '{ not json',
    });
    const body = (await res.json()) as { error?: { code: number } };
    expect(body.error?.code).toBe(-32700);
  });
});

/**
 * The tool that changes data, on a server started with `MCP_ENABLE_WRITE_TOOLS=1`.
 *
 * A second server is spun up rather than flipping the flag on the shared one:
 * the config is memoized per process, and the default-off case above is exactly
 * what the rest of this file must keep asserting.
 */
describe('with MCP_ENABLE_WRITE_TOOLS=1', () => {
  let writeServer: Server;
  let writeBaseUrl: string;

  beforeAll(async () => {
    vi.stubEnv('MCP_ENABLE_WRITE_TOOLS', '1');
    const { resetEnvCache } = await import('../config/env.js');
    resetEnvCache();

    const { createHttpServer } = await import('../server.js');
    writeServer = createHttpServer();
    await new Promise<void>(resolve => writeServer.listen(0, '127.0.0.1', resolve));
    const { port } = writeServer.address() as AddressInfo;
    writeBaseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      writeServer.close(error => (error ? reject(error) : resolve())),
    );
    // Restore the default so nothing after this block inherits write access.
    vi.stubEnv('MCP_ENABLE_WRITE_TOOLS', '0');
    const { resetEnvCache } = await import('../config/env.js');
    resetEnvCache();
  });

  it('lists accounter_mutate after the tools that find and read', async () => {
    // Reads still lead: a tool that changes data should not be the first thing the model
    // reaches for.
    expect(await listToolNames(writeBaseUrl)).toEqual([
      'accounter_search',
      'accounter_query',
      'accounter_mutate',
      'accounter_feedback',
    ]);
  });

  it('runs a mutation as the caller, scoped to their business', async () => {
    const before = graphql.executed.length;
    const result = await callToolAt(
      writeBaseUrl,
      'accounter_mutate',
      { mutation: ADD_TAG },
      'owner-token',
    );

    expect(result.isError).toBeUndefined();
    expect(graphql.executed).toHaveLength(before + 1);
    const sent = graphql.executed.at(-1)!;
    expect(sent.body.query).toContain('addTag');
    expect(sent.headers['authorization']).toBe('Bearer owner-token');
    expect(sent.headers['x-business-scope']).toBe(AUTHORIZED_BUSINESS);
  });

  it('refuses a query sent through the tool that changes data', async () => {
    const before = graphql.executed.length;
    const result = await callToolAt(
      writeBaseUrl,
      'accounter_mutate',
      { mutation: TAGS },
      'owner-token',
    );

    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/^VALIDATION_ERROR: /);
    expect(graphql.executed).toHaveLength(before);
  });

  it('denies a write to a caller with no memberships', async () => {
    const before = graphql.executed.length;
    const result = await callToolAt(
      writeBaseUrl,
      'accounter_mutate',
      { mutation: ADD_TAG },
      'viewer-token',
    );

    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/^AUTHORIZATION_ERROR: /);
    expect(graphql.executed).toHaveLength(before);
  });
});
