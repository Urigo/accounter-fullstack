import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { McpConfig } from '../auth/config.js';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { Assistant, answerRequest, openRequest } from './helpers/assistant.js';
import { TestDatabase } from './helpers/db-setup.js';
import {
  deleteTestAccounts,
  newEmail,
  signInByEmail,
  startOAuthApp,
  userIdOf,
  type OAuthApp,
  type TestBrowser,
} from './helpers/sign-in-app.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * An assistant that knows only the address of the connector, and gets from there to the books: the
 * MCP server (`packages/mcp-server`), this server and the database are all real. What the OAuth
 * server does by itself is in `oauth-server.integration.test.ts`.
 */

const unbuiltPackageStub = vi.hoisted(
  () => () =>
    new Proxy({}, { has: () => true, get: (_, key) => (key === 'then' ? undefined : vi.fn()) }),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

/** The business `db.seedAdmin()` creates. */
const BUSINESS_ID = makeUUID('business', 'Admin Business');
const APP_HOST = `${randomUUID()}.example`;
const VIEWER = '{ viewer { email } }';

let db: TestDatabase;
let app: OAuthApp;
let mcpServer: Server;
let connectorUrl: string;
/** What the API knows of the MCP server. */
let mcp: McpConfig;

const pool = () => db.getPool();

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  await pool().query(
    `DELETE FROM ${qualifyTable('auth_rate_limits')} WHERE bucket LIKE 'oauth-register:%'`,
  );

  mcpServer = createServer();
  await new Promise<void>(resolve => {
    mcpServer.listen(0, resolve);
  });
  const mcpBaseUrl = `http://localhost:${(mcpServer.address() as AddressInfo).port}`;
  connectorUrl = `${mcpBaseUrl}/mcp`;
  mcp = { resourceUrl: connectorUrl, serverSecret: 'the-secret-both-servers-know-in-tests' };
  app = await startOAuthApp(pool(), { mcp, agents: true });

  // Set even where empty, so that a developer's own `packages/mcp-server/.env` adds nothing.
  const settings = {
    MCP_PUBLIC_BASE_URL: mcpBaseUrl,
    GRAPHQL_UPSTREAM_URL: `${app.publicUrl}/graphql`,
    AUTH_PUBLIC_URL: app.publicUrl,
    MCP_SERVER_SECRET: mcp.serverSecret,
    AUTH0_ISSUER_URL: '',
    AUTH0_AUDIENCE: '',
    MCP_ENABLED: '1',
    MCP_ENABLE_WRITE_TOOLS: '1',
    MCP_TOOL_ALLOWLIST: '',
    MCP_LOCAL_DEV_AUTH_USER_ID: '',
  };
  for (const [name, value] of Object.entries(settings)) {
    vi.stubEnv(name, value);
  }
  const { requestHandler } = await import('../../../mcp-server/src/server.js');
  mcpServer.on('request', requestHandler);
});

afterAll(async () => {
  mcpServer.closeAllConnections();
  mcpServer.close();
  app.stop();
  await pool().query(
    `DELETE FROM ${qualifyTable('agent_feedback')} WHERE summary LIKE $1`,
    [`%${APP_HOST}%`],
  );
  await deleteTestAccounts(pool());
  await pool().query(
    `DELETE FROM ${qualifyTable('oauth_records')} WHERE payload::text LIKE $1`,
    [`%${APP_HOST}%`],
  );
  await db.close();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** Someone signed in in the browser, with this role in the business, or in none. */
async function openPerson(role: string | null = 'business_owner') {
  const browser = app.openBrowser();
  const email = newEmail();
  await signInByEmail(app, browser, email);
  if (role) {
    await pool().query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, $3)`,
      [await userIdOf(pool(), email), BUSINESS_ID, role],
    );
  }
  return { browser, email };
}

const post = (token: string | null, method: string, params: object = {}) =>
  fetch(connectorUrl, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(token && { authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });

async function call(token: string, method: string, params?: object): Promise<any> {
  const response = await post(token, method, params);
  expect(response.status).toBe(200);
  return (await response.json()).result;
}

/** What the tool answers, as the model reads it. */
async function useTool(token: string, name: string, args: object): Promise<string> {
  const { content } = await call(token, 'tools/call', { name, arguments: args });
  return content.map(({ text }: { text: string }) => text).join('\n');
}

const initialize = (token: string) =>
  call(token, 'initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'vitest', version: '1' },
  });

/** From the connector's address alone to a token, the way the MCP specification lays it out. */
async function connect(browser: TestBrowser, access?: string): Promise<string> {
  const refusal = await post(null, 'initialize');
  expect(refusal.status).toBe(401);
  const challenge = refusal.headers.get('www-authenticate')!;
  const metadataUrl = /resource_metadata="([^"]+)"/.exec(challenge)![1];
  const metadata = await (await fetch(metadataUrl)).json();
  expect(metadata).toMatchObject({
    resource: connectorUrl,
    scopes_supported: ['accounter:read', 'accounter:write'],
  });

  const assistant = await Assistant.register(
    { publicUrl: metadata.authorization_servers[0], resourceUrl: metadata.resource },
    { client_name: 'Assistant', redirect_uris: [`https://${APP_HOST}/callback`] },
  );
  const uid = await openRequest(browser, await assistant.authorizationUrl());
  const tokens = await assistant.trade(await answerRequest(browser, uid, 'allow', access));
  return tokens.access_token;
}

async function expectSignInAgain(token: string) {
  const response = await post(token, 'tools/list');
  expect(response.status).toBe(401);
  expect(response.headers.get('www-authenticate')).toContain('error="invalid_token"');
}

describe('an assistant that was given the address of the connector', () => {
  it('works in the books as the person who allowed it, until they disconnect it', async () => {
    const { browser, email } = await openPerson();
    const token = await connect(browser);

    expect((await initialize(token)).instructions).toContain('Admin Business');
    expect(await useTool(token, 'accounter_query', { query: VIEWER })).toContain(email);

    const { data } = await browser.graphql('{ myAccount { connectedApps { id } } }');
    const [{ id }] = data!.myAccount.connectedApps;
    await browser.graphql('mutation ($id: ID!) { disconnectApp(id: $id) { id } }', { id });
    await expectSignInAgain(token);
  });

  it('changes nothing when it was allowed only to read, and can still send feedback', async () => {
    const { browser, email } = await openPerson();
    const token = await connect(browser, 'READ');

    expect(await useTool(token, 'accounter_query', { query: VIEWER })).toContain(email);
    const change = 'mutation { addTag(name: "from a reader") }';
    expect(await useTool(token, 'accounter_mutate', { mutation: change })).toContain(
      'This access is only for reading.',
    );
    const { rows } = await pool().query(
      `SELECT id FROM ${qualifyTable('tags')} WHERE name = 'from a reader'`,
    );
    expect(rows).toEqual([]);

    const feedback = { kind: 'IDEA', summary: `From ${APP_HOST}` };
    expect(await useTool(token, 'accounter_feedback', feedback)).not.toContain('only for reading');
    const sent = await pool().query(
      `SELECT kind FROM ${qualifyTable('agent_feedback')} WHERE summary = $1`,
      [feedback.summary],
    );
    expect(sent.rows).toEqual([{ kind: 'IDEA' }]);
  });

  it.each([
    ['belongs to no business yet', null],
    ['may not read the books', 'employee'],
  ])('is told that there is nothing to read when the person %s', async (_who, role) => {
    const { browser } = await openPerson(role);
    const token = await connect(browser);

    expect((await initialize(token)).instructions).toContain('cannot read the books');
  });

  it('is not sent to sign in again when the two servers have different secrets', async () => {
    const { browser } = await openPerson();
    const token = await connect(browser);

    const { serverSecret } = mcp;
    mcp.serverSecret = 'the-secret-that-only-the-api-knows';
    const answer = await post(token, 'tools/list');
    mcp.serverSecret = serverSecret;

    expect(answer.status).toBe(500);
  });
});

describe('a program with an access token', () => {
  it('uses the connector until its owner revokes the token', async () => {
    const { browser, email } = await openPerson();
    const created = await browser.graphql(
      `mutation { createAccessToken(input: { name: "Script" }) { token account { accessTokens { id } } } }`,
    );
    const { token, account } = created.data!.createAccessToken;

    expect(await useTool(token, 'accounter_query', { query: VIEWER })).toContain(email);

    await browser.graphql('mutation ($id: ID!) { revokeAccessToken(id: $id) { id } }', {
      id: account.accessTokens[0].id,
    });
    await expectSignInAgain(token);
  });

  it('is refused with a token that never was', async () => {
    await expectSignInAgain('acct_pat_0123456789012345678901234567890123456789');
  });
});
