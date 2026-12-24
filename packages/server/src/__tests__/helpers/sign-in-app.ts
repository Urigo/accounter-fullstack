import { randomInt, randomUUID } from 'node:crypto';
import { createYoga } from 'graphql-yoga';
import type { Pool } from 'pg';
import { useSchema } from '@envelop/core';
import { useGraphQLModules } from '@envelop/graphql-modules';
import { vi } from 'vitest';
import type { EmailMessage } from '../../auth/emails.js';
import { signInPlugin } from '../../auth/sign-in-plugin.js';
import { env } from '../../environment.js';
import { createGraphQLApp } from '../../modules-app.js';
import { EmailProvider } from '../../modules/auth/providers/email.provider.js';
import { authPlugin } from '../../plugins/auth-plugin.js';
import { corsOptionsFor } from '../../plugins/cors.js';
import { dbCleanupPlugin } from '../../plugins/db-cleanup-plugin.js';
import type { Environment } from '../../shared/types/index.js';
import { qualifyTable } from './test-db-config.js';

export const API_URL = 'http://localhost:4000';
export const APP_URL = 'http://localhost:3001';

export const signInEnv = {
  ...env,
  auth0: undefined,
  general: { ...env.general, frontendUrl: APP_URL },
  email: { provider: 'resend', apiKey: 'test', from: 'Accounter <accounter@example.com>' },
  signIn: {
    publicUrl: API_URL,
    frontendUrl: APP_URL,
    allowedOrigins: new Set([APP_URL]),
    secureCookies: false,
    google: { clientId: 'google-client', clientSecret: 'google-secret' },
    passkeyRpId: 'localhost',
    mcp: null,
  },
} satisfies Environment;

type GraphQLResult = {
  data?: Record<string, any> | null;
  errors?: { message: string; extensions?: { code?: string } }[];
};

type Fetch = (url: string, init: RequestInit) => Response | Promise<Response>;

/** A browser with the web app open: keeps cookies, and says which page its requests are from. */
export class TestBrowser {
  readonly cookies = new Map<string, string>();
  // One address each, so that tests do not share a rate limit.
  readonly ipAddress = [10, randomInt(256), randomInt(256), randomInt(1, 255)].join('.');

  constructor(
    private readonly fetch: Fetch,
    private readonly origin: string | null = APP_URL,
  ) {}

  async request(path: string, init: { method?: string; body?: unknown } = {}): Promise<Response> {
    const body = init.body === undefined ? undefined : JSON.stringify(init.body);
    const response = await this.fetch(`${API_URL}${path}`, {
      method: init.method ?? (body === undefined ? 'GET' : 'POST'),
      headers: {
        'cf-connecting-ip': this.ipAddress,
        'user-agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
        ...(this.origin ? { origin: this.origin } : {}),
        ...(this.cookies.size
          ? { cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ') }
          : {}),
        ...(body === undefined
          ? {}
          : {
              'content-type': 'application/json',
              'content-length': String(Buffer.byteLength(body)),
            }),
      },
      body,
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [name, value] = cookie.split(';')[0].split('=');
      if (value) {
        this.cookies.set(name, value);
      } else {
        this.cookies.delete(name);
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

/** The server's application with its sign-in endpoints, and an outbox in place of real email. */
export async function createSignInApp(pool: Pool, overrides: Partial<Environment> = {}) {
  const appEnv: Environment = { ...signInEnv, ...overrides };
  const outbox: EmailMessage[] = [];
  vi.spyOn(EmailProvider.prototype, 'send').mockImplementation(async message => {
    outbox.push(message);
  });

  const { application, transformedSchema } = await createGraphQLApp(appEnv, pool);
  const yoga = createYoga({
    logging: false,
    cors: corsOptionsFor(appEnv.signIn!.allowedOrigins),
    plugins: [
      signInPlugin(appEnv.signIn!, application.injector),
      dbCleanupPlugin(),
      authPlugin({ signIn: appEnv.signIn }),
      useGraphQLModules(application),
      useSchema(transformedSchema),
    ],
    context: () => ({ env: appEnv, pool }),
  });
  const fetch: Fetch = (url, init) => yoga.fetch(url, init);

  return {
    outbox,
    fetch,
    injector: application.injector,
    openBrowser: (origin?: string | null) => new TestBrowser(fetch, origin),
  };
}

export type SignInApp = Awaited<ReturnType<typeof createSignInApp>>;

/** An address nobody used before. {@link deleteTestAccounts} finds its account again. */
export const newEmail = () => `${randomUUID()}@sign-in.test`;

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
    `SELECT id FROM ${qualifyTable('user_accounts')} WHERE email LIKE '%@sign-in.test'
     UNION
     SELECT user_id FROM ${qualifyTable('user_identities')} WHERE email LIKE '%@sign-in.test'`,
  );
  const ids = rows.map(({ id }) => id);
  for (const table of ['audit_logs', 'business_users']) {
    await pool.query(`DELETE FROM ${qualifyTable(table)} WHERE user_id = ANY($1)`, [ids]);
  }
  await pool.query(`DELETE FROM ${qualifyTable('user_accounts')} WHERE id = ANY($1)`, [ids]);
}
