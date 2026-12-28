import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * Local dev-auth mode, end to end: the real MCP HTTP server and the real upstream client, against
 * a fake GraphQL upstream on a loopback socket that records the headers it receives.
 *
 * Pins that, with MCP_LOCAL_DEV_AUTH_USER_ID set, a request with no bearer token is served as
 * that user, that every upstream call carries X-Dev-Auth and never Authorization (even when the
 * caller sent one), that the Auth0 verifier is never consulted, and that a request from a browser
 * page on another origin is refused before anything reaches the upstream.
 */

const verifyAccessToken = vi.fn(async () => {
  throw new Error('the Auth0 verifier must not run in local dev-auth mode');
});
vi.mock('../auth/verifier.js', () => ({ verifyAccessToken }));

const USER_ID = '1bb10fc7-90de-5fe9-9e2a-102fb80b9bee';
const BUSINESS_ID = 'e98dc777-a472-51a5-a834-3cba59409987';

const TAGS = 'query { allTags { id name } }';

const upstreamRequests: { headers: IncomingHttpHeaders; query: string }[] = [];
let upstream: Server;
let mcp: Server;
let mcpUrl: string;

function listen(server: Server): Promise<number> {
  return new Promise(resolve =>
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)),
  );
}

beforeAll(async () => {
  upstream = createServer((req, res) => {
    let body = '';
    req.on('data', chunk => (body += chunk));
    req.on('end', () => {
      const { query } = JSON.parse(body) as { query: string };
      upstreamRequests.push({ headers: req.headers, query });
      const authorized = req.headers['x-dev-auth'] === USER_ID;
      const unauthenticated = {
        data: null,
        errors: [{ message: 'Authentication required', extensions: { code: 'UNAUTHENTICATED' } }],
      };
      let answer: unknown = unauthenticated;
      if (authorized && query.includes('myMemberships')) {
        answer = {
          data: {
            myMemberships: [
              { businessId: BUSINESS_ID, roleId: 'business_owner', businessName: 'Local Co' },
            ],
          },
        };
      } else if (authorized && query.includes('allTags')) {
        answer = { data: { allTags: [{ id: 'tag-1', name: 'travel' }] } };
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(answer));
    });
  });
  const upstreamPort = await listen(upstream);

  vi.stubEnv('MCP_PUBLIC_BASE_URL', 'http://localhost:3100');
  vi.stubEnv('AUTH0_ISSUER_URL', 'https://tenant.auth0.com/');
  vi.stubEnv('AUTH0_AUDIENCE', 'mcp-api');
  vi.stubEnv('GRAPHQL_UPSTREAM_URL', `http://127.0.0.1:${upstreamPort}/graphql`);
  vi.stubEnv('MCP_ENABLED', '1');
  vi.stubEnv('MCP_LOCAL_DEV_AUTH_USER_ID', USER_ID);
  const { resetEnvCache } = await import('../config/env.js');
  const { resetUpstreamClient } = await import('../upstream/default-client.js');
  const { setNativeUpstream } = await import('../native/upstream.js');
  resetEnvCache();
  resetUpstreamClient();
  setNativeUpstream();

  const { createHttpServer } = await import('../server.js');
  mcp = createHttpServer();
  mcpUrl = `http://127.0.0.1:${await listen(mcp)}/mcp`;
});

afterAll(async () => {
  await Promise.all(
    [mcp, upstream].map(
      server => new Promise<void>(resolve => server.close(() => resolve())),
    ),
  );
  const { resetEnvCache } = await import('../config/env.js');
  const { resetUpstreamClient } = await import('../upstream/default-client.js');
  const { setNativeUpstream } = await import('../native/upstream.js');
  vi.unstubAllEnvs();
  resetEnvCache();
  resetUpstreamClient();
  setNativeUpstream();
});

/** Run a query through `accounter_query`. */
async function runQuery(headers: Record<string, string> = {}) {
  const res = await fetch(mcpUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'accounter_query', arguments: { query: TAGS } },
    }),
  });
  return { status: res.status, body: (await res.json()) as { result?: Record<string, unknown> } };
}

describe('local dev-auth mode', () => {
  it('serves a request without a bearer token as the configured user', async () => {
    upstreamRequests.length = 0;
    const { status, body } = await runQuery();

    expect(status).toBe(200);
    expect(body.result?.isError).not.toBe(true);
    expect(JSON.stringify(body.result)).toContain('travel');
    // The query ran in that user's business: the membership lookup found it, and the query
    // that followed was scoped to it.
    const query = upstreamRequests.find(request => request.query.includes('allTags'));
    expect(query?.headers['x-business-scope']).toBe(BUSINESS_ID);
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });

  it('sends X-Dev-Auth upstream and never forwards the caller’s Authorization', async () => {
    upstreamRequests.length = 0;
    await runQuery({ authorization: 'Bearer caller-token' });

    // Both ways this server reaches the GraphQL server: the membership lookup and the query.
    expect(upstreamRequests.some(request => request.query.includes('myMemberships'))).toBe(true);
    expect(upstreamRequests.some(request => request.query.includes('allTags'))).toBe(true);
    for (const request of upstreamRequests) {
      expect(request.headers['x-dev-auth']).toBe(USER_ID);
      expect(request.headers.authorization).toBeUndefined();
    }
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });

  // What a page on another site sends with `fetch(url, { method: 'POST', mode: 'no-cors' })`: a
  // text/plain body (no CORS preflight) and its own Origin. DNS rebinding sends the same Origin.
  it('refuses a request from another origin before calling the upstream', async () => {
    upstreamRequests.length = 0;
    const { status, body } = await callTool('accounter_list_business_memberships', {
      'content-type': 'text/plain;charset=UTF-8',
      origin: 'https://attacker.example',
    });

    expect(status).toBe(403);
    expect(body.result).toBeUndefined();
    expect(upstreamRequests).toHaveLength(0);
  });

  it('accepts a request whose Origin is the public base URL', async () => {
    const { status, body } = await callTool('accounter_list_business_memberships', {
      origin: 'http://localhost:3100',
    });

    expect(status).toBe(200);
    expect(JSON.stringify(body.result)).toContain(BUSINESS_ID);
  });
});
