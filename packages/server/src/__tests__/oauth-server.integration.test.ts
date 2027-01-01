import { randomUUID } from 'node:crypto';
import { get, type OutgoingHttpHeaders } from 'node:http';
import { decodeJwt, decodeProtectedHeader } from 'jose';
import * as oauth from 'openid-client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { oauthAdapter } from '../auth/oauth/adapter.js';
import { hashSecret } from '../auth/secrets.js';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { cleanUpSignInData } from '../jobs/clean-up-sign-in-data.js';
import { AuthRateLimitsProvider } from '../modules/auth/providers/auth-rate-limits.provider.js';
import { OAuthRecordsProvider } from '../modules/auth/providers/oauth-records.provider.js';
import { setLogWriter } from '../observability/log.js';
import { Assistant, answerRequest, openRequest, readRequest } from './helpers/assistant.js';
import { TestDatabase } from './helpers/db-setup.js';
import {
  ageSessions,
  deleteTestAccounts,
  MCP_CONFIG,
  newEmail,
  signInByEmail,
  startOAuthApp,
  userIdOf,
  type GraphQLResult,
  type OAuthApp,
  type TestBrowser,
} from './helpers/sign-in-app.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * Connecting an AI assistant, from its registration to the calls it makes and the end of its
 * access. The assistant is `openid-client`, which checks what the server answers against the
 * standards, and everything between it and the database is real.
 */

const unbuiltPackageStub = vi.hoisted(
  () => () =>
    new Proxy({}, { has: () => true, get: (_, key) => (key === 'then' ? undefined : vi.fn()) }),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

/** The business `db.seedAdmin()` creates. */
const BUSINESS_ID = makeUUID('business', 'Admin Business');
// Of this run only, to find its records again.
const APP_HOST = `${randomUUID()}.example`;
const CALLBACK = `https://${APP_HOST}/callback`;
const VIEWER = '{ viewer { email status } }';
/** Any mutation will do, since the check comes before the resolver. */
const MUTATION = 'mutation { endOtherSessions { id } }';

let db: TestDatabase;
let app: OAuthApp;

const pool = () => db.getPool();

/** Someone who belongs to the business, signed in in the browser. */
async function openMember(): Promise<{ browser: TestBrowser; email: string; userId: string }> {
  const browser = app.openBrowser();
  const email = newEmail();
  await signInByEmail(app, browser, email);
  const userId = await userIdOf(pool(), email);
  await pool().query(
    `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
     VALUES ($1, $2, 'business_owner')`,
    [userId, BUSINESS_ID],
  );
  return { browser, email, userId };
}

/** `metadata` and `redirectUri` stand in for what a well-behaved assistant would send. */
const registerAssistant = (
  metadata: Partial<oauth.ClientMetadata> = {},
  redirectUri: string = CALLBACK,
) =>
  Assistant.register(
    app,
    { client_name: 'Assistant', redirect_uris: [CALLBACK], ...metadata },
    redirectUri,
  );

/** Everything at once: the person allows it, and the assistant gets its tokens. */
async function connect(
  browser: TestBrowser,
  assistant: Assistant,
  options: { access?: string; params?: Record<string, string> } = {},
) {
  const uid = await openRequest(browser, await assistant.authorizationUrl(options.params));
  return assistant.trade(await answerRequest(browser, uid, 'allow', options.access));
}

/** A call the MCP server passes on. */
async function callApi(
  token: string,
  query = VIEWER,
  headers: Record<string, string> = {
    'x-mcp-server-secret': MCP_CONFIG.serverSecret,
    'x-agent-client': 'mcp/test; client=vitest',
  },
): Promise<{ status: number; body: GraphQLResult }> {
  const response = await fetch(`${app.publicUrl}/graphql`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...headers },
    body: JSON.stringify({ query }),
  });
  return { status: response.status, body: (await response.json()) as GraphQLResult };
}

const connectedApps = async (browser: TestBrowser) =>
  (await browser.graphql('{ myAccount { connectedApps { id name address access lastUsedAt } } }')).data
    ?.myAccount.connectedApps;

const register = (body: unknown, headers: Record<string, string> = {}) =>
  fetch(`${app.publicUrl}/oauth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

const errorOf = (code: string) => expect.objectContaining({ error: code });

/** What the server's log says while `run` runs. */
async function logOf(run: () => Promise<unknown>): Promise<Record<string, unknown>[]> {
  const lines: Record<string, unknown>[] = [];
  setLogWriter(line => void lines.push(JSON.parse(line)));
  try {
    await run();
  } finally {
    setLogWriter();
  }
  return lines;
}

/** A random part of an IPv6 address. */
const hex = () => randomUUID().slice(0, 4);

/** Expects a page of ours, which leads nowhere. Returns its text. */
async function expectErrorPage(response: Response, status = 400): Promise<string> {
  const page = await response.text();
  expect({ status: response.status, page }).toMatchObject({ status });
  expect(response.headers.get('location')).toBeNull();
  expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
  expect(response.headers.get('cache-control')).toBe('no-store');
  // Not even as a form or a script, which other response modes would send the browser there with.
  expect(page).not.toContain(APP_HOST);
  return page;
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  app = await startOAuthApp(pool());
  // The assistants all register from this computer, so a few runs within an hour reach the limit.
  await pool().query(
    `DELETE FROM ${qualifyTable('auth_rate_limits')} WHERE bucket LIKE 'oauth-%'`,
  );
});

afterAll(async () => {
  app.stop();
  await deleteTestAccounts(pool());
  await pool().query(
    `DELETE FROM ${qualifyTable('oauth_records')} WHERE payload::text LIKE $1`,
    [`%${APP_HOST}%`],
  );
  await db.close();
  vi.restoreAllMocks();
});

describe('what the server says about itself', () => {
  it('names our own endpoints, only what it supports, and to any origin', async () => {
    const response = await fetch(`${app.publicUrl}/.well-known/oauth-authorization-server`, {
      headers: { origin: `https://${APP_HOST}` },
    });
    expect(response.headers.get('access-control-allow-origin')).toBe(`https://${APP_HOST}`);
    expect(await response.json()).toMatchObject({
      issuer: app.publicUrl,
      authorization_endpoint: `${app.publicUrl}/oauth/authorize`,
      token_endpoint: `${app.publicUrl}/oauth/token`,
      registration_endpoint: `${app.publicUrl}/oauth/register`,
      revocation_endpoint: `${app.publicUrl}/oauth/revoke`,
      jwks_uri: `${app.publicUrl}/oauth/jwks`,
      code_challenge_methods_supported: ['S256'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      response_types_supported: ['code'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: ['accounter:read', 'accounter:write', 'offline_access'],
    });
  });

  it('does not take its address from the request', async () => {
    const { port } = new URL(app.publicUrl);
    const body = await new Promise<string>((resolve, reject) => {
      const headers: OutgoingHttpHeaders = {
        host: 'evil.example',
        'x-forwarded-host': 'evil.example',
      };
      get({ port, path: '/.well-known/oauth-authorization-server', headers }, async response => {
        response.setEncoding('utf8');
        resolve((await response.toArray()).join(''));
      }).on('error', reject);
    });
    expect(JSON.parse(body).token_endpoint).toBe(`${app.publicUrl}/oauth/token`);
    expect(body).not.toContain('evil.example');
  });

  it('publishes only the public half of its keys', async () => {
    const { keys } = await (await fetch(`${app.publicUrl}/oauth/jwks`)).json();
    expect(keys).toEqual([
      { kty: 'RSA', use: 'sig', alg: 'RS256', kid: expect.any(String), e: 'AQAB', n: expect.any(String) },
    ]);
  });
});

describe('connecting an assistant', () => {
  it('asks the person, and then gives it the access they have', async () => {
    const { browser, email, userId } = await openMember();
    const assistant = await registerAssistant();
    const uid = await openRequest(browser, await assistant.authorizationUrl());

    expect(await readRequest(browser, uid)).toEqual({
      app: { name: 'Assistant', address: APP_HOST, page: CALLBACK },
      access: 'READ_WRITE',
      account: { id: userId, email },
      businesses: ['Admin Business'],
    });

    const tokens = await assistant.trade(await answerRequest(browser, uid, 'allow'));
    expect(tokens).toMatchObject({
      token_type: 'bearer',
      expires_in: 3600,
      scope: 'accounter:read accounter:write',
      refresh_token: expect.any(String),
    });
    expect(decodeProtectedHeader(tokens.access_token)).toMatchObject({ alg: 'RS256', typ: 'at+jwt' });
    expect(decodeJwt(tokens.access_token)).toMatchObject({
      iss: app.publicUrl,
      aud: MCP_CONFIG.resourceUrl,
      sub: userId,
      client_id: assistant.config.clientMetadata().client_id,
    });

    expect((await callApi(tokens.access_token)).body.data?.viewer).toEqual({
      email,
      status: 'ACTIVE',
    });
    expect(await connectedApps(browser)).toEqual([
      {
        id: expect.any(String),
        name: 'Assistant',
        address: APP_HOST,
        access: 'READ_WRITE',
        lastUsedAt: expect.any(String),
      },
    ]);
    const { rows } = await pool().query(
      `SELECT details, HOST(ip_address) AS ip FROM ${qualifyTable('audit_logs')}
       WHERE user_id = $1 AND action = 'APP_CONNECTED'`,
      [userId],
    );
    expect(rows).toEqual([
      {
        details: { name: 'Assistant', address: APP_HOST, page: CALLBACK, access: 'READ_WRITE' },
        ip: browser.ipAddress,
      },
    ]);
  });

  it('has the person sign in first, and shows only them what is asked', async () => {
    const browser = app.openBrowser();
    const assistant = await registerAssistant();
    const uid = await openRequest(browser, await assistant.authorizationUrl());
    const path = `/oauth/interaction/${uid}`;
    expect((await browser.request(`${path}/details`)).status).toBe(401);
    expect((await browser.post(`${path}/allow`, { access: 'READ' })).status).toBe(401);

    const email = newEmail();
    await signInByEmail(app, browser, email);
    expect(await readRequest(browser, uid)).toMatchObject({ account: { email }, businesses: [] });
  });

  it('has them sign in again when they did so a while ago', async () => {
    const { browser, email, userId } = await openMember();
    const assistant = await registerAssistant();
    const uid = await openRequest(browser, await assistant.authorizationUrl());
    // It is not enough that the page was opened in time.
    await readRequest(browser, uid);
    await ageSessions(pool(), userId, 16);

    const refused = { error: { code: 'REAUTH_REQUIRED' } };
    expect(await readRequest(browser, uid)).toMatchObject(refused);
    const answer = { access: 'READ', accountId: userId };
    expect(await browser.post(`/oauth/interaction/${uid}/allow`, answer)).toMatchObject({
      status: 403,
      body: refused,
    });
    expect(await connectedApps(browser)).toEqual([]);

    await signInByEmail(app, browser, email);
    expect((await assistant.trade(await answerRequest(browser, uid, 'allow'))).scope).toBeTruthy();
  });

  it('opens only the account that the page showed', async () => {
    const { browser, userId } = await openMember();
    const assistant = await registerAssistant();
    const uid = await openRequest(browser, await assistant.authorizationUrl());
    const { account } = await readRequest(browser, uid);
    expect(account.id).toBe(userId);

    // Somebody else signs in in another tab meanwhile.
    const other = newEmail();
    await signInByEmail(app, browser, other);
    const allow = `/oauth/interaction/${uid}/allow`;
    for (const answer of [{ access: 'READ', accountId: userId }, { access: 'READ' }]) {
      expect(await browser.post(allow, answer)).toMatchObject({
        status: 400,
        body: { error: { code: 'BAD_REQUEST' } },
      });
    }
    expect(await connectedApps(browser)).toEqual([]);
    const accountId = await userIdOf(pool(), other);
    expect((await browser.post(allow, { access: 'READ', accountId })).status).toBe(200);
  });

  it('tells the app when the person says no', async () => {
    const { browser } = await openMember();
    const assistant = await registerAssistant();
    const uid = await openRequest(browser, await assistant.authorizationUrl());
    const answer = await answerRequest(browser, uid, 'deny');
    expect(answer.origin + answer.pathname).toBe(CALLBACK);
    expect(answer.searchParams.get('error')).toBe('access_denied');
    await expect(assistant.trade(answer)).rejects.toMatchObject({ error: 'access_denied' });
    expect(await connectedApps(browser)).toEqual([]);
  });

  it('asks again every time, also for an app that is connected', async () => {
    const { browser } = await openMember();
    const assistant = await registerAssistant();
    const first = await connect(browser, assistant);
    const [before] = await connectedApps(browser);

    const second = await connect(browser, assistant);
    const [after, ...others] = await connectedApps(browser);
    expect(others).toEqual([]);
    expect(after.id).not.toBe(before.id);
    // The new connection takes the place of the old one.
    expect((await callApi(first.access_token)).status).toBe(401);
    expect((await callApi(second.access_token)).status).toBe(200);
  });

  it('connects whoever is signed in now, not who connected an app there before', async () => {
    const { browser, email } = await openMember();
    const assistant = await registerAssistant();
    await connect(browser, assistant);

    await browser.post('/auth/sign-out');
    const other = newEmail();
    await signInByEmail(app, browser, other);
    const tokens = await connect(browser, assistant);
    expect(decodeJwt(tokens.access_token).sub).toBe(await userIdOf(pool(), other));
    expect(decodeJwt(tokens.access_token).sub).not.toBe(await userIdOf(pool(), email));
  });

  it('keeps the answer to the browser the app opened, and to our own pages', async () => {
    const { browser, userId } = await openMember();
    const assistant = await registerAssistant();
    const path = `/oauth/interaction/${await openRequest(browser, await assistant.authorizationUrl())}`;

    // Someone who is sent the address of the page cannot be made to allow it.
    const { browser: victim } = await openMember();
    expect(await victim.post(`${path}/allow`, { access: 'READ' })).toMatchObject({
      status: 410,
      body: { error: { code: 'LINK_EXPIRED' } },
    });
    // Nor with the cookie of another request, for whatever reason it comes along.
    await openRequest(victim, await assistant.authorizationUrl());
    for (const [key, cookie] of victim.cookies) {
      victim.cookies.set(key, { ...cookie, path: '/' });
    }
    expect((await victim.post(`${path}/allow`, { access: 'READ' })).status).toBe(410);

    const elsewhere = app.openBrowser('https://evil.example');
    for (const [key, cookie] of browser.cookies) {
      elsewhere.cookies.set(key, cookie);
    }
    expect(await elsewhere.post(`${path}/allow`, { access: 'READ' })).toMatchObject({
      status: 403,
      body: { error: { code: 'FORBIDDEN_ORIGIN' } },
    });
    const answer = { access: 'READ', accountId: userId };
    expect((await browser.post(`${path}/allow`, answer)).status).toBe(200);
  });

  it('answers a request once', async () => {
    const { browser } = await openMember();
    const assistant = await registerAssistant();
    const uid = await openRequest(browser, await assistant.authorizationUrl());
    await answerRequest(browser, uid, 'allow');
    expect((await browser.post(`/oauth/interaction/${uid}/allow`, { access: 'READ' })).status).toBe(
      410,
    );
  });
});

/** Anyone can register an app, so a link to us would otherwise lead to any website. */
describe('before the person answered, nobody is sent to the app', () => {
  it.each<[string, Record<string, string>, RegExp]>([
    ['without a page to ask on', { prompt: 'none' }, /login_required/],
    ['in a form', { prompt: 'none', response_mode: 'form_post' }, /login_required/],
    ['behind a #', { prompt: 'none', response_mode: 'fragment' }, /login_required/],
    ['for another kind of answer', { response_type: 'token' }, /unsupported_response_type/],
    ['for another server', { resource: 'https://other.example/mcp' }, /invalid_target/],
    ['with a challenge that is none', { code_challenge: 'short' }, /invalid_request/],
  ])('not %s', async (_, params, reason) => {
    const { browser } = await openMember();
    const url = await (await registerAssistant()).authorizationUrl(params);
    const page = await expectErrorPage(await browser.request(url));
    expect(page).toMatch(reason);
    expect(page).toContain('Go back to the app and connect again');
  });

  it('nor by an address that only the library takes for the same', async () => {
    const { browser } = await openMember();
    const url = await (await registerAssistant()).authorizationUrl({ prompt: 'none' });
    for (const path of ['/oauth/authorize/', '/OAuth/Authorize', '/oauth//authorize']) {
      const response = await browser.request(url.replace('/oauth/authorize', path));
      expect(response.status).toBe(404);
      expect(response.headers.get('location')).toBeNull();
    }
    const posted = await fetch(url, { method: 'POST', redirect: 'manual' });
    expect(posted.status).toBe(404);
  });

  it('says what to do when the server cannot answer', async () => {
    const { browser } = await openMember();
    const url = await (await registerAssistant()).authorizationUrl();
    const limits = vi.spyOn(app.injector.get(AuthRateLimitsProvider), 'allow');
    limits.mockRejectedValueOnce(new Error('The database is down'));
    const page = await expectErrorPage(await browser.request(url), 503);
    expect(page).toContain('Accounter has a problem right now');
    limits.mockRestore();
    await openRequest(browser, url);
  });

  it('stops for a place that keeps on asking, and not for others', async () => {
    const network = `2001:db8:${hex()}:${hex()}`;
    const url = `${app.publicUrl}/oauth/authorize?client_id=nobody`;
    const attempt = (address: string) =>
      fetch(url, { headers: { 'x-forwarded-for': address }, redirect: 'manual' });

    let answers: Response[] = [];
    const lines = await logOf(async () => {
      answers = await Promise.all(
        Array.from({ length: 101 }, (_value, index) => attempt(`${network}::${index.toString(16)}`)),
      );
    });
    const stopped = answers.filter(({ status }) => status !== 400);
    expect(stopped.map(({ status }) => status)).toEqual([429]);
    expect(lines.filter(({ code }) => code === 'rate_limited')).toMatchObject([
      { msg: 'oauth-request-refused', ipAddress: expect.stringContaining(network) },
    ]);
    expect(await expectErrorPage(stopped[0], 429)).toContain('There were too many attempts');
    await expectErrorPage(await attempt(`2001:db8:${hex()}:${hex()}::1`));
  });
});

describe('access to only read', () => {
  it('is what the person can choose, whatever the app asks for', async () => {
    const { browser } = await openMember();
    const tokens = await connect(browser, await registerAssistant(), { access: 'READ' });
    expect(await connectedApps(browser)).toMatchObject([{ access: 'READ' }]);
    expect(tokens.scope).toBe('accounter:read');
    expect((await callApi(tokens.access_token)).body.data?.viewer.status).toBe('ACTIVE');
    const { errors } = (await callApi(tokens.access_token, MUTATION)).body;
    expect(errors?.[0].message).toMatch(/only for reading/);
  });

  it('is all an app gets that asks for no more', async () => {
    const { browser } = await openMember();
    const assistant = await registerAssistant();
    const url = await assistant.authorizationUrl({ scope: 'accounter:read offline_access' });
    const uid = await openRequest(browser, url);
    expect(await readRequest(browser, uid)).toMatchObject({ access: 'READ' });
    const tokens = await assistant.trade(await answerRequest(browser, uid, 'allow', 'READ_WRITE'));
    expect(tokens.scope).toBe('accounter:read');
  });
});

describe('a token', () => {
  it('opens nothing without the MCP server, and always as an agent', async () => {
    const { browser } = await openMember();
    const { access_token } = await connect(browser, await registerAssistant());
    const secret = { 'x-mcp-server-secret': MCP_CONFIG.serverSecret };
    const agent = { 'x-agent-client': 'mcp/test; client=vitest' };
    for (const headers of [{}, secret, agent, { ...agent, 'x-mcp-server-secret': 'a guess' }]) {
      expect((await callApi(access_token, VIEWER, headers)).body.data?.viewer).toBeNull();
    }
    // It acts for a person but is not one, so it cannot touch their account.
    const { errors } = (await callApi(access_token, '{ myAccount { id } }')).body;
    expect(errors?.[0].extensions?.code).toBe('FORBIDDEN');
  });

  it('reaches no more than its owner does now', async () => {
    const { browser, userId } = await openMember();
    const { access_token } = await connect(browser, await registerAssistant());
    await pool().query(`DELETE FROM ${qualifyTable('business_users')} WHERE user_id = $1`, [userId]);
    const { errors } = (await callApi(access_token, '{ allCharges { nodes { id } } }')).body;
    expect(errors?.[0]).toMatchObject({ extensions: { code: 'FORBIDDEN' } });
  });

  it('stops working at once when the person disconnects the app', async () => {
    const { browser, userId } = await openMember();
    const assistant = await registerAssistant();
    const tokens = await connect(browser, assistant);
    const [{ id }] = await connectedApps(browser);

    const { browser: stranger } = await openMember();
    await stranger.graphql('mutation ($id: ID!) { disconnectApp(id: $id) { id } }', { id });
    expect((await callApi(tokens.access_token)).status).toBe(200);

    await browser.graphql('mutation ($id: ID!) { disconnectApp(id: $id) { id } }', { id });
    const { status, body } = await callApi(tokens.access_token);
    expect(status).toBe(401);
    expect(body.errors?.[0].extensions?.code).toBe('UNAUTHENTICATED');
    await expect(assistant.refresh(tokens.refresh_token)).rejects.toEqual(errorOf('invalid_grant'));
    const { rows } = await pool().query(
      `SELECT entity_id FROM ${qualifyTable('audit_logs')}
       WHERE user_id = $1 AND action = 'APP_DISCONNECTED'`,
      [userId],
    );
    expect(rows).toEqual([{ entity_id: id }]);
  });

  it('is for the MCP server, also when the app names it by its origin', async () => {
    const { browser } = await openMember();
    const assistant = await registerAssistant();
    const { origin } = new URL(MCP_CONFIG.resourceUrl);
    const uid = await openRequest(browser, await assistant.authorizationUrl({ resource: origin }));
    const tokens = await assistant.trade(await answerRequest(browser, uid, 'allow'), origin);
    expect(decodeJwt(tokens.access_token).aud).toBe(MCP_CONFIG.resourceUrl);
    expect((await callApi(tokens.access_token)).status).toBe(200);
  });
});

describe('a code', () => {
  it('works once, and using it again ends what came of it', async () => {
    const { browser } = await openMember();
    const assistant = await registerAssistant();
    const uid = await openRequest(browser, await assistant.authorizationUrl());
    const answer = await answerRequest(browser, uid, 'allow');
    const tokens = await assistant.trade(answer);
    await expect(assistant.trade(answer)).rejects.toEqual(errorOf('invalid_grant'));
    expect((await callApi(tokens.access_token)).status).toBe(401);
  });

  it('works once also for two requests that both found it unused', async () => {
    const codes = oauthAdapter(app.injector.get(OAuthRecordsProvider), 'AuthorizationCode');
    const code = randomUUID();
    await codes.upsert(code, { redirectUri: CALLBACK }, 60);
    const found = await Promise.all([codes.find(code), codes.find(code)]);
    expect(found.map(record => record?.consumed)).toEqual([undefined, undefined]);
    const results = await Promise.allSettled([codes.consume(code), codes.consume(code)]);
    expect(results.map(({ status }) => status).toSorted()).toEqual(['fulfilled', 'rejected']);
  });

  it('is worth nothing to an app that did not start the request', async () => {
    const { browser } = await openMember();
    const assistant = await registerAssistant();
    const uid = await openRequest(browser, await assistant.authorizationUrl());
    const answer = await answerRequest(browser, uid, 'allow');
    const thief = await registerAssistant();
    const code = answer.searchParams.get('code')!;
    const response = await fetch(`${app.publicUrl}/oauth/token`, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: thief.config.clientMetadata().client_id,
        redirect_uri: CALLBACK,
        code_verifier: oauth.randomPKCECodeVerifier(),
        code,
      }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: 'invalid_grant' });
  });

  it('is not given without PKCE', async () => {
    const { browser } = await openMember();
    const url = new URL(await (await registerAssistant()).authorizationUrl());
    url.searchParams.delete('code_challenge');
    url.searchParams.delete('code_challenge_method');
    const page = await expectErrorPage(await browser.request(url.href));
    expect(page).toContain('invalid_request');
  });
});

describe('a refresh token', () => {
  /** Makes the use of the token as old as `seconds`. */
  const age = (token: string | undefined, seconds: number) =>
    pool().query(
      `UPDATE ${qualifyTable('oauth_records')}
       SET consumed_at = consumed_at - $2::int * INTERVAL '1 second' WHERE id = $1`,
      [hashSecret(token!), seconds],
    );

  it('changes with every use, and allows a retry right after', async () => {
    const { browser } = await openMember();
    const assistant = await registerAssistant();
    const first = await connect(browser, assistant);
    const second = await assistant.refresh(first.refresh_token);
    expect(second.refresh_token).not.toBe(first.refresh_token);
    expect(second.scope).toBe('accounter:read accounter:write');
    expect((await callApi(second.access_token)).status).toBe(200);

    // The app never got the answer above, and asks again.
    const retried = await assistant.refresh(first.refresh_token);
    expect((await callApi(retried.access_token)).status).toBe(200);
  });

  it('disconnects the app when an old one comes back: it was copied', async () => {
    const { browser } = await openMember();
    const assistant = await registerAssistant();
    const first = await connect(browser, assistant);
    const second = await assistant.refresh(first.refresh_token);
    await age(first.refresh_token, 31);
    await expect(assistant.refresh(first.refresh_token)).rejects.toEqual(errorOf('invalid_grant'));
    expect((await callApi(second.access_token)).status).toBe(401);
    await expect(assistant.refresh(second.refresh_token)).rejects.toEqual(errorOf('invalid_grant'));
    expect(await connectedApps(browser)).toEqual([]);
  });

  it('is in the log when it opens nothing, with where it came from', async () => {
    const assistant = await registerAssistant();
    const lines = await logOf(() =>
      expect(assistant.refresh('made-up')).rejects.toEqual(errorOf('invalid_grant')),
    );
    expect(lines).toMatchObject([
      {
        msg: 'oauth-request-refused',
        route: 'token',
        code: 'invalid_grant',
        ipAddress: expect.stringMatching(/^(127\.0\.0\.1|::1)$/),
      },
    ]);
    expect(JSON.stringify(lines)).not.toContain('made-up');
  });

  it('ends when the app gives it back', async () => {
    const { browser } = await openMember();
    const assistant = await registerAssistant();
    const tokens = await connect(browser, assistant);
    await oauth.tokenRevocation(assistant.config, tokens.refresh_token!);
    await expect(assistant.refresh(tokens.refresh_token)).rejects.toEqual(errorOf('invalid_grant'));
  });
});

describe('registering', () => {
  it('gives no secret, and does not take the word of the app for anything else', async () => {
    const response = await register({
      client_name: '  Clau\u202Ede\u0000   app ',
      redirect_uris: [CALLBACK],
      token_endpoint_auth_method: 'client_secret_basic',
      grant_types: ['implicit', 'client_credentials'],
      sector_identifier_uri: 'http://169.254.169.254/latest',
      jwks_uri: 'http://localhost:5432/',
      client_id: 'mine',
    });
    expect(response.status).toBe(201);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      client_id: expect.stringMatching(/^[\da-f-]{36}$/),
      client_id_issued_at: expect.any(Number),
      client_name: 'Claude app',
      redirect_uris: [CALLBACK],
      application_type: 'web',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    });
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,hi',
    'http://assistant.example/callback',
    'https://assistant.example/callback#part',
    'https://user:password@assistant.example/callback',
    'https://localhost/callback',
    'not an address',
    // A browser takes these and opens whatever website they name.
    'microsoft-edge:https://assistant.example/callback',
    'googlechromes://assistant.example/callback',
    'intent://assistant.example/callback#Intent;scheme=https;end',
    'intent://assistant.example/callback',
    // Any app may take a scheme that is not its own domain name.
    'my-app://callback',
  ])('refuses to send answers to %s', async uri => {
    const response = await register({ redirect_uris: [CALLBACK, uri] });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: 'invalid_redirect_uri' });
  });

  it.each([
    [`https://other.${APP_HOST}:8443/callback`, `other.${APP_HOST}:8443`],
    [`com.example.app:/${APP_HOST}`, `com.example.app:/${APP_HOST}`],
    [`cursor://${APP_HOST}/oauth/callback`, `cursor://${APP_HOST}/oauth/callback`],
  ])('takes answers at %s, and the person is told of that one', async (uri, address) => {
    const { browser, userId } = await openMember();
    // The first address would be the one to trust, and gets nothing.
    const assistant = await registerAssistant({ redirect_uris: [CALLBACK, uri] }, uri);
    const uid = await openRequest(browser, await assistant.authorizationUrl());
    expect((await readRequest(browser, uid)).app).toEqual({
      name: 'Assistant',
      address,
      page: uri.startsWith('https:') ? uri : null,
    });

    const answer = await answerRequest(browser, uid, 'allow');
    expect(answer.href.startsWith(`${uri}?code=`)).toBe(true);
    await assistant.trade(answer);
    expect(await connectedApps(browser)).toMatchObject([{ name: 'Assistant', address }]);
    const { rows } = await pool().query(
      `SELECT details->>'address' AS address FROM ${qualifyTable('audit_logs')}
       WHERE user_id = $1 AND action = 'APP_CONNECTED'`,
      [userId],
    );
    expect(rows).toEqual([{ address }]);
  });

  it.each([[null], [{}], [{ redirect_uris: [] }], [{ redirect_uris: CALLBACK }]])(
    'refuses %j',
    async body => {
      const response = await register(body);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: 'invalid_client_metadata' });
    },
  );

  it('stops for a place that keeps on registering, and not for others', async () => {
    const network = `2001:db8:${hex()}:${hex()}`;
    const attempt = (address: string) => register({}, { 'x-forwarded-for': address });

    const answers = await Promise.all(
      Array.from({ length: 201 }, (_value, index) => attempt(`${network}::${index.toString(16)}`)),
    );
    const stopped = answers.filter(({ status }) => status !== 400);
    expect(stopped.map(({ status }) => status)).toEqual([429]);
    expect(await stopped[0].json()).toMatchObject({ error: 'temporarily_unavailable' });
    expect((await attempt(`2001:db8:${hex()}:${hex()}::1`)).status).toBe(400);
  });

  it('lets a program on the computer use any free port', async () => {
    const { browser } = await openMember();
    const assistant = await registerAssistant(
      { redirect_uris: [`http://127.0.0.1/${APP_HOST}`, `cursor://${APP_HOST}/mcp`] },
      `http://127.0.0.1:53682/${APP_HOST}`,
    );
    const uid = await openRequest(browser, await assistant.authorizationUrl());
    expect((await readRequest(browser, uid)).app).toEqual({
      name: 'Assistant',
      address: null,
      page: null,
    });
    const answer = await answerRequest(browser, uid, 'allow');
    expect(answer.host).toBe('127.0.0.1:53682');
    expect((await assistant.trade(answer)).access_token).toBeTruthy();
  });

  it('is forgotten when nobody connects the app, and kept when someone did', async () => {
    const { browser } = await openMember();
    const [used, unused] = [await registerAssistant(), await registerAssistant()];
    await connect(browser, used);
    const idOf = ({ config }: Assistant) => hashSecret(config.clientMetadata().client_id);
    const daysLeft = async (assistant: Assistant) => {
      const { rows } = await pool().query<{ days: number }>(
        `SELECT EXTRACT(DAY FROM expires_at - NOW())::int AS days
         FROM ${qualifyTable('oauth_records')} WHERE model = 'Client' AND id = $1`,
        [idOf(assistant)],
      );
      return rows[0]?.days;
    };
    expect(await daysLeft(used)).toBe(209);
    expect(await daysLeft(unused)).toBe(29);

    await pool().query(
      `UPDATE ${qualifyTable('oauth_records')} SET expires_at = NOW() - INTERVAL '1 second'
       WHERE id = $1`,
      [idOf(unused)],
    );
    await cleanUpSignInData(app.injector);
    expect(await daysLeft(unused)).toBeUndefined();
    expect(await daysLeft(used)).toBe(209);

    // The person sees a page of ours: there is no address left that is safe to send them to.
    const page = await expectErrorPage(await browser.request(await unused.authorizationUrl()));
    expect(page).toContain('Remove the connection in the app and add it again');
  });
});
