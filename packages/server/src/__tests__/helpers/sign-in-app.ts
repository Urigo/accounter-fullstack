import { randomInt, randomUUID } from 'node:crypto';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createYoga } from 'graphql-yoga';
import type { Pool } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { vi } from 'vitest';
import type { McpConfig, SignInConfig } from '../../auth/config.js';
import type { EmailMessage } from '../../auth/emails.js';
import { createOAuthServer } from '../../auth/oauth/server.js';
import { signInPlugin } from '../../auth/sign-in-plugin.js';
import { backupPlugin } from '../../backup/backup-plugin.js';
import { env } from '../../environment.js';
import type { openAtCloudinary } from '../../files/cloudinary-files.js';
import { filesPlugin } from '../../files/files-plugin.js';
import { createGraphQLApp } from '../../modules-app.js';
import { DBProvider } from '../../modules/app-providers/db.provider.js';
import { EmailProvider } from '../../modules/auth/providers/email.provider.js';
import {
  GoogleSignInProvider,
  type GoogleProfile,
} from '../../modules/auth/providers/google-sign-in.provider.js';
import { agentPlugins } from '../../plugins/agent-plugins.js';
import { authPlugin } from '../../plugins/auth-plugin.js';
import { corsOptionsFor } from '../../plugins/cors.js';
import { dbCleanupPlugin } from '../../plugins/db-cleanup-plugin.js';
import type { Environment } from '../../shared/types/index.js';
import { qualifyTable } from './test-db-config.js';

export const API_URL = 'http://localhost:4000';
export const APP_URL = 'http://localhost:3001';

export const signInEnv = {
  ...env,

  general: { ...env.general, frontendUrl: APP_URL },
  email: { provider: 'resend', apiKey: 'test', from: 'Accounter <accounter@example.com>' },
  signIn: {
    publicUrl: API_URL,
    frontendUrl: APP_URL,
    allowedOrigins: new Set([APP_URL]),
    secureCookies: false,
    google: { clientId: 'google-client', clientSecret: 'google-secret' },
    passkeyRpId: 'localhost',
    secondStepRequiredFrom: null,
    mcp: null,
  },
} satisfies Environment;

export const MCP_CONFIG = {
  resourceUrl: 'https://mcp.example.com/mcp',
  serverSecret: 'the-secret-of-the-mcp-server-in-tests',
};

export type GraphQLResult = {
  data?: Record<string, any> | null;
  errors?: { message: string; extensions?: { code?: string } }[];
};

type Fetch = (url: string, init: RequestInit) => Response | Promise<Response>;

type Cookie = { name: string; value: string; path: string };

/** A browser with the web app open: keeps cookies, and says which page its requests are from. */
export class TestBrowser {
  readonly cookies = new Map<string, Cookie>();
  // One address each, so that tests do not share a rate limit.
  readonly ipAddress = [10, randomInt(256), randomInt(256), randomInt(1, 255)].join('.');

  constructor(
    private readonly fetch: Fetch,
    private readonly origin: string | null = APP_URL,
    private readonly apiUrl = API_URL,
  ) {}

  /** `path` may be a whole address too, as redirects have it. */
  async request(path: string, init: { method?: string; body?: unknown } = {}): Promise<Response> {
    const url = new URL(path, this.apiUrl);
    const body = init.body === undefined ? undefined : JSON.stringify(init.body);
    const cookies = [...this.cookies.values()].filter(
      cookie => url.pathname === cookie.path || url.pathname.startsWith(withSlash(cookie.path)),
    );
    const response = await this.fetch(url.href, {
      method: init.method ?? (body === undefined ? 'GET' : 'POST'),
      headers: {
        'cf-connecting-ip': this.ipAddress,
        'user-agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
        ...(this.origin ? { origin: this.origin } : {}),
        ...(cookies.length
          ? { cookie: cookies.map(({ name, value }) => `${name}=${value}`).join('; ') }
          : {}),
        ...(body === undefined
          ? {}
          : {
              'content-type': 'application/json',
              'content-length': String(Buffer.byteLength(body)),
            }),
      },
      body,
      redirect: 'manual',
    });
    for (const header of response.headers.getSetCookie()) {
      const [name, value] = header.split(';')[0].split('=');
      const path = /; ?path=([^;]+)/i.exec(header)?.[1] ?? '/';
      if (value) {
        this.cookies.set(`${name} ${path}`, { name, value, path });
      } else {
        this.cookies.delete(`${name} ${path}`);
      }
    }
    return response;
  }

  async post(path: string, body: unknown = {}): Promise<{ status: number; body: any }> {
    const response = await this.request(path, { method: 'POST', body });
    return { status: response.status, body: await response.json() };
  }

  async graphql(query: string, variables: Record<string, unknown> = {}): Promise<GraphQLResult> {
    const { body } = await this.post('/graphql', { query, variables });
    return body;
  }
}

const withSlash = (path: string) => (path.endsWith('/') ? path : `${path}/`);

/**
 * The server's application with its sign-in endpoints, and an outbox in place of real email.
 * `agents` adds what the server has for AI assistants: its rules for them, and schema search.
 * `openStored` stands in for the storage of files.
 */
export async function createSignInApp(
  pool: Pool,
  overrides: Partial<Environment> = {},
  { agents = false, openStored }: { agents?: boolean; openStored?: typeof openAtCloudinary } = {},
) {
  const appEnv: Environment = { ...signInEnv, ...overrides };
  const { application, transformedSchema } = await createGraphQLApp(appEnv, pool);
  const outbox: EmailMessage[] = [];
  vi.spyOn(application.injector.get(EmailProvider), 'send').mockImplementation(async message => {
    outbox.push(message);
  });
  const oauthServer = createOAuthServer(appEnv, application.injector);
  const yoga = createYoga({
    logging: false,
    cors: corsOptionsFor(appEnv.signIn!.allowedOrigins),
    plugins: [
      signInPlugin(appEnv.signIn!, application.injector),
      ...(oauthServer ? [oauthServer.plugin] : []),
      backupPlugin(appEnv, application.injector.get(DBProvider)),
      filesPlugin(appEnv, application.injector.get(DBProvider), { open: openStored }),
      dbCleanupPlugin(),
      authPlugin({ signIn: appEnv.signIn }),
      ...(agents ? agentPlugins(transformedSchema, { confirmationSecret: 'test' }) : []),
      useGraphQLModules(application),
      useSchema(transformedSchema),
    ],
    context: () => ({ env: appEnv, pool }),
  });
  const fetch: Fetch = (url, init) => yoga.fetch(url, init);
  const listener: RequestListener = (req, res) =>
    oauthServer?.handles(req) ? oauthServer.handle(req, res) : yoga(req, res);

  return {
    outbox,
    fetch,
    listener,
    injector: application.injector,
    openBrowser: (origin?: string | null) => new TestBrowser(fetch, origin),
  };
}

export type SignInApp = Awaited<ReturnType<typeof createSignInApp>>;

/** The same with the OAuth server, and over HTTP: that one needs requests as Node has them. */
export async function startOAuthApp(
  pool: Pool,
  { mcp = MCP_CONFIG, agents = false }: { mcp?: McpConfig; agents?: boolean } = {},
) {
  const server = createServer();
  await new Promise<void>(resolve => {
    server.listen(0, resolve);
  });
  const publicUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
  const signIn: SignInConfig = { ...signInEnv.signIn, publicUrl, mcp };
  const app = await createSignInApp(pool, { signIn }, { agents });
  server.on('request', app.listener);

  return {
    ...app,
    publicUrl,
    resourceUrl: mcp.resourceUrl,
    openBrowser: (origin?: string | null) => new TestBrowser(fetch, origin, publicUrl),
    stop: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

export type OAuthApp = Awaited<ReturnType<typeof startOAuthApp>>;

// Of this test file only: others run at the same time, on the same database.
const EMAIL_DOMAIN = `${randomUUID()}.test`;

/** An address nobody used before. {@link deleteTestAccounts} finds its account again. */
export const newEmail = () => `${randomUUID()}@${EMAIL_DOMAIN}`;

/** Asks for a sign-in link and returns what the page it opens reads from it. */
export async function requestLink(
  app: SignInApp,
  browser: TestBrowser,
  email: string,
  options: { returnTo?: string; add?: boolean } = {},
): Promise<{ token: string; email: string }> {
  const { status, body } = await browser.post('/auth/email/start', { email, ...options });
  if (status !== 200) {
    throw new Error(`No link: ${JSON.stringify(body)}`);
  }
  return readLink(app, email.toLowerCase());
}

/** The secret in the last link that was sent to `email`. */
export function readLink(app: SignInApp, email: string): { token: string; email: string } {
  const message = app.outbox.findLast(({ to, text }) => to === email && text.includes('#token='));
  const link = message?.text.match(/https?:\S+/)?.[0];
  if (!link) {
    throw new Error('No link was sent');
  }
  const fragment = new URLSearchParams(new URL(link).hash.slice(1));
  return { token: fragment.get('token')!, email: fragment.get('email')! };
}

/** Signs the browser in with a link sent to `email`. */
export async function signInByEmail(app: SignInApp, browser: TestBrowser, email: string) {
  const link = await requestLink(app, browser, email);
  const { body } = await browser.post('/auth/email/finish', link);
  if (body.status !== 'SIGNED_IN') {
    throw new Error(`Not signed in: ${JSON.stringify(body)}`);
  }
}

/** Makes Google answer the next sign-in with this profile. */
export function googleSays(profile: Partial<GoogleProfile> & { subject: string; email: string }) {
  vi.spyOn(GoogleSignInProvider.prototype, 'start').mockImplementation(async state => ({
    url: `https://accounts.google.test/authorize?state=${state}`,
    codeVerifier: 'verifier',
    nonce: 'nonce',
  }));
  vi.spyOn(GoogleSignInProvider.prototype, 'finish').mockResolvedValue({
    displayName: 'Dana Levi',
    vouchesForEmail: true,
    ...profile,
  });
}

/** Signs in with Google in this browser, and returns the page it ends on. */
export async function throughGoogle(
  browser: TestBrowser,
  options: { returnTo?: string; add?: boolean } = {},
): Promise<string> {
  const { body } = await browser.post('/auth/google/start', options);
  const state = new URL(body.url).searchParams.get('state');
  const response = await browser.request(`/auth/google/callback?code=code&state=${state}`);
  return response.headers.get('location')!.replace(APP_URL, '');
}

export async function userIdOf(pool: Pool, email: string): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `SELECT id FROM ${qualifyTable('user_accounts')} WHERE email = $1`,
    [email],
  );
  return rows[0].id;
}

/** Makes the person's sign-ins as old as `minutes`. */
export async function ageSessions(pool: Pool, userId: string, minutes: number): Promise<void> {
  await pool.query(
    `UPDATE ${qualifyTable('user_sessions')}
     SET created_at = NOW() - $2::int * INTERVAL '1 minute'
     WHERE user_id = $1`,
    [userId, minutes],
  );
}

/** Deletes the accounts of {@link newEmail} addresses, with everything that hangs on them. */
export async function deleteTestAccounts(pool: Pool): Promise<void> {
  const { rows } = await pool.query<{ id: string }>(
    `SELECT id FROM ${qualifyTable('user_accounts')} WHERE email LIKE $1
     UNION
     SELECT user_id FROM ${qualifyTable('user_identities')} WHERE email LIKE $1`,
    [`%@${EMAIL_DOMAIN}`],
  );
  const ids = rows.map(({ id }) => id);
  for (const table of ['audit_logs', 'business_users']) {
    await pool.query(`DELETE FROM ${qualifyTable(table)} WHERE user_id = ANY($1)`, [ids]);
  }
  await pool.query(`DELETE FROM ${qualifyTable('user_accounts')} WHERE id = ANY($1)`, [ids]);
}
