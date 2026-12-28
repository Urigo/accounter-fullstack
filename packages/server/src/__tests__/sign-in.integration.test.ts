import { randomUUID } from 'node:crypto';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { AuthRateLimitsProvider } from '../modules/auth/providers/auth-rate-limits.provider.js';
import { Auth0ManagementProvider } from '../modules/auth/providers/auth0-management.provider.js';
import { EmailProvider } from '../modules/auth/providers/email.provider.js';
import {
  GoogleSignInProvider,
  type GoogleProfile,
} from '../modules/auth/providers/google-sign-in.provider.js';
import { UserAccountsProvider } from '../modules/auth/providers/user-accounts.provider.js';
import { TestDatabase } from './helpers/db-setup.js';
import { PasskeyAuthenticator } from './helpers/passkey-authenticator.js';
import {
  API_URL,
  ageSessions,
  APP_URL,
  createSignInApp,
  deleteTestAccounts,
  newEmail,
  readLink,
  requestLink,
  signInByEmail,
  userIdOf,
  type SignInApp,
  type TestBrowser,
} from './helpers/sign-in-app.js';
import { qualifyTable } from './helpers/test-db-config.js';

/**
 * Signing in without Auth0, from the HTTP endpoints to the database: links by email, Google,
 * passkeys, the session cookie, and changing the ways to sign in. Real apart from Google and the
 * email provider.
 */

const unbuiltPackageStub = vi.hoisted(
  () => () =>
    new Proxy({}, { has: () => true, get: (_, key) => (key === 'then' ? undefined : vi.fn()) }),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

/** The business `db.seedAdmin()` creates. */
const BUSINESS_ID = makeUUID('business', 'Admin Business');
const VIEWER = '{ viewer { email emailVerified status } }';
const METHODS = '{ myAccount { signInMethods { id kind label } } }';

let db: TestDatabase;
let app: SignInApp;

const pool = () => db.getPool();

async function addToBusiness(email: string, roleId = 'business_owner') {
  await makeMember(await userIdOf(pool(), email), roleId);
}

async function makeMember(userId: string, roleId = 'business_owner') {
  await pool().query(
    `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
     VALUES ($1, $2, $3)`,
    [userId, BUSINESS_ID, roleId],
  );
}

async function auditOf(email: string, action: string) {
  const { rows } = await pool().query<{ details: Record<string, unknown>; ip_address: string }>(
    `SELECT details, HOST(ip_address) AS ip_address FROM ${qualifyTable('audit_logs')}
     WHERE user_id = $1 AND action = $2 ORDER BY created_at`,
    [await userIdOf(pool(), email), action],
  );
  return rows;
}

const viewerOf = async (browser: TestBrowser) => (await browser.graphql(VIEWER)).data?.viewer;

const methodsOf = async (browser: TestBrowser): Promise<{ id: string; kind: string }[]> =>
  (await browser.graphql(METHODS)).data?.myAccount.signInMethods;

const kindsOf = async (browser: TestBrowser) => (await methodsOf(browser)).map(({ kind }) => kind);

const accountOf = async (browser: TestBrowser): Promise<string> =>
  (await browser.graphql('{ myAccount { id } }')).data?.myAccount.id;

const REMOVE = 'mutation ($id: ID!) { removeSignInMethod(id: $id) { signInMethods { kind } } }';

/** Removes the way to sign in that has this label or is of this kind. */
async function removeMethod(browser: TestBrowser, which: string) {
  const { data } = await browser.graphql(METHODS);
  const methods: { id: string; kind: string; label: string }[] = data?.myAccount.signInMethods;
  const method = methods.find(({ kind, label }) => kind === which || label === which);
  return browser.graphql(REMOVE, { id: method?.id });
}

const noticesTo = (email: string) =>
  app.outbox.filter(({ to, text }) => to === email && !text.includes('#token=')).length;

/** Makes Google answer the next sign-in with this profile. */
function googleSays(profile: Partial<GoogleProfile> & { subject: string; email: string }) {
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
async function throughGoogle(
  browser: TestBrowser,
  options: { returnTo?: string; add?: boolean } = {},
): Promise<string> {
  const { body } = await browser.post('/auth/google/start', options);
  const state = new URL(body.url).searchParams.get('state');
  const response = await browser.request(`/auth/google/callback?code=code&state=${state}`);
  expect(response.status).toBe(303);
  return response.headers.get('location')!.replace(APP_URL, '');
}

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  await db.seedAdmin();
  app = await createSignInApp(pool());
});

afterAll(async () => {
  await deleteTestAccounts(pool());
  await db.close();
  vi.restoreAllMocks();
});

describe('a link by email', () => {
  it('signs in, and to the same account the next time', async () => {
    const email = newEmail();
    const browser = app.openBrowser();
    const link = await requestLink(app, browser, email.toUpperCase());
    expect(link.email).toBe(email);

    const response = await browser.request('/auth/email/finish', { method: 'POST', body: link });
    expect(await response.json()).toEqual({ status: 'SIGNED_IN', returnTo: '/' });
    const [cookie] = response.headers.getSetCookie();
    expect(cookie).toMatch(/^accounter_session=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=/);
    expect(await viewerOf(browser)).toEqual({ email, emailVerified: true, status: 'NO_WORKSPACE' });

    const other = app.openBrowser();
    await signInByEmail(app, other, email);
    expect((await other.graphql('{ myAccount { id } }')).data).toEqual(
      (await browser.graphql('{ myAccount { id } }')).data,
    );
  });

  it('gives a member their business', async () => {
    const email = newEmail();
    const browser = app.openBrowser();
    await signInByEmail(app, browser, email);
    await addToBusiness(email);
    expect(await viewerOf(browser)).toMatchObject({ email, status: 'ACTIVE' });
  });

  it('works once', async () => {
    const email = newEmail();
    const link = await requestLink(app, app.openBrowser(), email);
    expect((await app.openBrowser().post('/auth/email/finish', link)).body.status).toBe('SIGNED_IN');
    expect(await app.openBrowser().post('/auth/email/finish', link)).toMatchObject({
      status: 410,
      body: { error: { code: 'LINK_EXPIRED' } },
    });
  });

  it('does not work after its time, or with another address than the page showed', async () => {
    const email = newEmail();
    const browser = app.openBrowser();
    const { token } = await requestLink(app, browser, email);
    expect((await browser.post('/auth/email/finish', { token, email: newEmail() })).status).toBe(410);

    const link = await requestLink(app, browser, email);
    await pool().query(
      `UPDATE ${qualifyTable('auth_flows')} SET expires_at = NOW() - INTERVAL '1 second'
       WHERE data ->> 'email' = $1`,
      [email],
    );
    expect((await browser.post('/auth/email/finish', link)).status).toBe(410);
    expect(browser.cookies.size).toBe(0);
  });

  it('goes back to the page that was open, and only on our own site', async () => {
    const browser = app.openBrowser();
    const email = newEmail();
    const inApp = await requestLink(app, browser, email, { returnTo: '/charges?page=2' });
    expect((await browser.post('/auth/email/finish', inApp)).body.returnTo).toBe('/charges?page=2');
    const outside = await requestLink(app, browser, email, { returnTo: '//evil.example/charges' });
    expect((await browser.post('/auth/email/finish', outside)).body.returnTo).toBe('/');
  });

  it('stops sending to one address after a while, and sooner to whoever asks from one place', async () => {
    const email = newEmail();
    const ask = async (browser: TestBrowser) =>
      (await browser.post('/auth/email/start', { email })).status;

    const somebody = app.openBrowser();
    const answers: number[] = [];
    for (let i = 0; i < 8; i++) {
      answers.push(await ask(somebody));
    }
    expect(answers).toEqual([200, 200, 200, 200, 200, 429, 429, 429]);
    // They cannot keep the owner of the address out.
    for (let i = 0; i < 10; i++) {
      expect(await ask(app.openBrowser())).toBe(200);
    }
    expect(await ask(app.openBrowser())).toBe(429);
  });

  it('does not count what is refused against others', async () => {
    const limits = app.injector.get(AuthRateLimitsProvider);
    const window = { key: randomUUID(), windowSeconds: 900 };
    const ofOne = { action: 'test-of-one', limit: 1, ...window };
    const ofAll = { action: 'test-of-all', limit: 2, ...window };
    expect(await limits.allow([ofOne, ofAll])).toBe(true);
    expect(await limits.allow([ofOne, ofAll])).toBe(false);
    expect(await limits.allow([ofOne, ofAll])).toBe(false);
    expect(await limits.allow([ofAll])).toBe(true);
    expect(await limits.allow([ofAll])).toBe(false);
  });

  it('refuses what is not an address', async () => {
    const answer = await app.openBrowser().post('/auth/email/start', { email: 'nobody' });
    expect(answer).toMatchObject({ status: 400, body: { error: { code: 'BAD_REQUEST' } } });
  });
});

describe('the session cookie', () => {
  it('counts only in requests from our own pages', async () => {
    const browser = app.openBrowser();
    await signInByEmail(app, browser, newEmail());

    for (const origin of ['https://evil.example', null]) {
      const elsewhere = app.openBrowser(origin);
      for (const [key, cookie] of browser.cookies) {
        elsewhere.cookies.set(key, cookie);
      }
      expect(await viewerOf(elsewhere)).toBeNull();
      expect(await elsewhere.post('/auth/sign-out')).toMatchObject({
        status: 403,
        body: { error: { code: 'FORBIDDEN_ORIGIN' } },
      });
    }
    expect(await viewerOf(browser)).not.toBeNull();
  });

  it('stops working at once when the person signs out, also for whoever copied it', async () => {
    const email = newEmail();
    const browser = app.openBrowser();
    await signInByEmail(app, browser, email);
    const thief = app.openBrowser();
    for (const [key, cookie] of browser.cookies) {
      thief.cookies.set(key, cookie);
    }
    expect(await viewerOf(thief)).not.toBeNull();

    expect((await browser.post('/auth/sign-out')).body).toEqual({ status: 'SIGNED_OUT' });
    expect(browser.cookies.size).toBe(0);
    expect(await viewerOf(thief)).toBeNull();
    expect(await auditOf(email, 'USER_LOGOUT')).toHaveLength(1);
  });

  it('ends after a week without use', async () => {
    const email = newEmail();
    const browser = app.openBrowser();
    await signInByEmail(app, browser, email);
    await pool().query(
      `UPDATE ${qualifyTable('user_sessions')} SET last_seen_at = NOW() - INTERVAL '8 days'
       WHERE user_id = $1`,
      [await userIdOf(pool(), email)],
    );
    expect(await viewerOf(browser)).toBeNull();
  });
});

describe('the account page', () => {
  it('lists the sessions and sign-ins, and ends the others at once', async () => {
    const email = newEmail();
    const [here, there] = [app.openBrowser(), app.openBrowser()];
    await signInByEmail(app, here, email);
    await signInByEmail(app, there, email);

    const { data } = await here.graphql(`{
      myAccount {
        email
        sessions { method browser system ipAddress isCurrent }
        recentSignIns { method browser system ipAddress }
      }
    }`);
    const known = { method: 'EMAIL', browser: 'Chrome', system: 'macOS' };
    expect(data?.myAccount).toMatchObject({
      email,
      sessions: expect.arrayContaining([
        { ...known, ipAddress: here.ipAddress, isCurrent: true },
        { ...known, ipAddress: there.ipAddress, isCurrent: false },
      ]),
      recentSignIns: [
        { ...known, ipAddress: there.ipAddress },
        { ...known, ipAddress: here.ipAddress },
      ],
    });

    const ended = await here.graphql('mutation { endOtherSessions { sessions { isCurrent } } }');
    expect(ended.data?.endOtherSessions.sessions).toEqual([{ isCurrent: true }]);
    expect(await viewerOf(there)).toBeNull();
    expect(await viewerOf(here)).not.toBeNull();
    expect(await auditOf(email, 'USER_SESSIONS_ENDED')).toMatchObject([
      { details: { count: 1 }, ip_address: here.ipAddress },
    ]);
  });

  it('cannot end the session of someone else', async () => {
    const [owner, other] = [app.openBrowser(), app.openBrowser()];
    await signInByEmail(app, owner, newEmail());
    await signInByEmail(app, other, newEmail());
    const { data } = await owner.graphql('{ myAccount { sessions { id } } }');
    await other.graphql('mutation ($id: ID!) { endSession(id: $id) { id } }', {
      id: data?.myAccount.sessions[0].id,
    });
    expect(await viewerOf(owner)).not.toBeNull();
  });

  it('is only for people', async () => {
    const { errors } = await app.openBrowser().graphql('{ myAccount { id } }');
    expect(errors?.[0].extensions?.code).toBe('UNAUTHENTICATED');
  });
});

describe('Google', () => {
  it('signs in, and remembers the account by its id when the address changes', async () => {
    const [first, later] = [newEmail(), newEmail()];
    const subject = `google-${first}`;
    const browser = app.openBrowser();
    googleSays({ subject, email: first });
    expect(await throughGoogle(browser, { returnTo: '/charges' })).toBe('/charges');
    const before = await browser.graphql('{ myAccount { id email name } }');
    expect(before.data?.myAccount).toMatchObject({ email: first, name: 'Dana Levi' });

    googleSays({ subject, email: later });
    const other = app.openBrowser();
    await throughGoogle(other);
    expect((await other.graphql('{ myAccount { id } }')).data?.myAccount.id).toBe(
      before.data?.myAccount.id,
    );
  });

  it('leads to the account that already has the address, and tells its owner', async () => {
    const email = newEmail();
    const byEmail = app.openBrowser();
    await signInByEmail(app, byEmail, email);
    googleSays({ subject: `google-${email}`, email });
    const byGoogle = app.openBrowser();
    expect(await throughGoogle(byGoogle)).toBe('/');

    expect((await methodsOf(byGoogle)).map(({ kind }) => kind)).toEqual(['EMAIL', 'GOOGLE']);
    expect(await methodsOf(byEmail)).toEqual(await methodsOf(byGoogle));
    expect(await auditOf(email, 'SIGN_IN_METHOD_ADDED')).toMatchObject([
      { details: { method: 'GOOGLE', reason: 'same_verified_email' } },
    ]);
    await vi.waitFor(() =>
      expect(
        app.outbox.some(({ to, subject }) => to === email && subject.startsWith('New way')),
      ).toBe(true),
    );
  });

  it('needs the mailbox to confirm an address Google does not run', async () => {
    const email = newEmail();
    const owner = app.openBrowser();
    await signInByEmail(app, owner, email);

    googleSays({ subject: `google-${email}`, email, vouchesForEmail: false });
    const browser = app.openBrowser();
    expect(await throughGoogle(browser)).toBe(`/login#confirm=${encodeURIComponent(email)}`);
    expect(await viewerOf(browser)).toBeNull();
    expect(await methodsOf(owner)).toHaveLength(1);

    // Its owner opens the link, and from then on the Google account signs in.
    await browser.post('/auth/email/finish', readLink(app, email));
    expect(await viewerOf(browser)).toMatchObject({ email });
    expect(await accountOf(browser)).toBe(await accountOf(owner));
    expect(await throughGoogle(app.openBrowser())).toBe('/');
  });

  it('adds the Google account only for the browser that signed in with it', async () => {
    const email = newEmail();
    const owner = app.openBrowser();
    await signInByEmail(app, owner, email);
    // Somebody who once read the mailbox made a Google account with it. The owner gets the link.
    googleSays({ subject: `google-${email}`, email, vouchesForEmail: false });
    const somebody = app.openBrowser();
    await throughGoogle(somebody);

    const { body } = await owner.post('/auth/email/finish', readLink(app, email));
    expect(body.status).toBe('SIGNED_IN');
    expect(await kindsOf(owner)).toEqual(['EMAIL']);
    expect(await throughGoogle(somebody)).toBe(`/login#confirm=${encodeURIComponent(email)}`);
    expect(await viewerOf(somebody)).toBeNull();
  });

  it('is refused for such an address where no email can be sent', async () => {
    const isConfigured = vi.spyOn(app.injector.get(EmailProvider), 'isConfigured', 'get');
    isConfigured.mockReturnValue(false);
    googleSays({ subject: 'unconfirmed', email: newEmail(), vouchesForEmail: false });
    expect(await throughGoogle(app.openBrowser())).toBe('/login?error=EMAIL_UNCONFIRMED');
    isConfigured.mockRestore();
  });

  it('cannot finish in a browser that did not start it', async () => {
    googleSays({ subject: 'attacker', email: newEmail() });
    const attacker = app.openBrowser();
    const { body } = await attacker.post('/auth/google/start');
    const state = new URL(body.url).searchParams.get('state');
    const victim = app.openBrowser();
    const response = await victim.request(`/auth/google/callback?code=code&state=${state}`);
    expect(response.headers.get('location')).toBe(`${APP_URL}/login?error=GOOGLE_FAILED`);
    expect(await viewerOf(victim)).toBeNull();
  });
});

describe('a passkey', () => {
  const newDevice = () => new PasskeyAuthenticator(APP_URL, 'localhost');

  async function addPasskey(browser: TestBrowser, device: PasskeyAuthenticator) {
    const { body: options } = await browser.post('/auth/passkey/options', { add: true });
    return browser.post('/auth/passkey/add', {
      name: 'Laptop',
      response: device.create(options.challenge),
    });
  }

  async function signInWith(device: PasskeyAuthenticator, browser = app.openBrowser()) {
    const { body: options } = await browser.post('/auth/passkey/options');
    const response = device.get(options.challenge);
    return { browser, response, answer: await browser.post('/auth/passkey/sign-in', { response }) };
  }

  it('is added to an account and then signs in to it', async () => {
    const email = newEmail();
    const browser = app.openBrowser();
    await signInByEmail(app, browser, email);
    const device = newDevice();
    expect(await addPasskey(browser, device)).toEqual({ status: 200, body: { status: 'ADDED' } });

    const { browser: other, response, answer } = await signInWith(device);
    expect(answer.body).toEqual({ status: 'SIGNED_IN', returnTo: '/' });
    expect(await viewerOf(other)).toMatchObject({ email });
    expect(await auditOf(email, 'USER_LOGIN')).toMatchObject([
      { details: { method: 'EMAIL' } },
      { details: { method: 'PASSKEY' } },
    ]);

    // What the device answered once is worth nothing the second time.
    expect((await app.openBrowser().post('/auth/passkey/sign-in', { response })).body).toMatchObject(
      { error: { code: 'PASSKEY_FAILED' } },
    );
  });

  it('is refused when it is unknown, or was made for another site', async () => {
    expect((await signInWith(newDevice())).answer).toMatchObject({
      status: 403,
      body: { error: { code: 'PASSKEY_UNKNOWN' } },
    });
    const browser = app.openBrowser();
    await signInByEmail(app, browser, newEmail());
    const phished = new PasskeyAuthenticator('https://evil.example', 'localhost');
    expect((await addPasskey(browser, phished)).body.error.code).toBe('PASSKEY_FAILED');
  });

  it('cannot be added long after signing in', async () => {
    const email = newEmail();
    const browser = app.openBrowser();
    await signInByEmail(app, browser, email);
    await ageSessions(pool(), await userIdOf(pool(), email), 16);
    expect(await browser.post('/auth/passkey/options', { add: true })).toMatchObject({
      status: 403,
      body: { error: { code: 'REAUTH_REQUIRED' } },
    });
  });
});

describe('changing the ways to sign in', () => {
  it('adds another address, only in the browser that asked', async () => {
    const [email, second] = [newEmail(), newEmail()];
    const browser = app.openBrowser();
    await signInByEmail(app, browser, email);
    const link = await requestLink(app, browser, second, { add: true, returnTo: '/account' });
    const stranger = app.openBrowser();
    await signInByEmail(app, stranger, newEmail());
    expect((await stranger.post('/auth/email/finish', link)).status).toBe(401);

    const again = await requestLink(app, browser, second, { add: true, returnTo: '/account' });
    expect((await browser.post('/auth/email/finish', again)).body).toEqual({
      status: 'ADDED',
      returnTo: '/account',
    });
    const other = app.openBrowser();
    await signInByEmail(app, other, second);
    expect(await viewerOf(other)).toMatchObject({ email });
  });

  it('removes one: it no longer signs in, and every other session ends', async () => {
    const email = newEmail();
    const browser = app.openBrowser();
    await signInByEmail(app, browser, email);
    googleSays({ subject: `google-${email}`, email });
    const byGoogle = app.openBrowser();
    await throughGoogle(byGoogle);

    const { data } = await removeMethod(browser, 'GOOGLE');
    expect(data?.removeSignInMethod.signInMethods).toEqual([{ kind: 'EMAIL' }]);
    expect(await viewerOf(byGoogle)).toBeNull();
    expect(await viewerOf(browser)).not.toBeNull();
    // Not even through the address, which is still one of the account's own.
    expect(await throughGoogle(app.openBrowser())).toBe('/login?error=METHOD_REMOVED');
    expect(await auditOf(email, 'SIGN_IN_METHOD_REMOVED')).toHaveLength(1);
  });

  it('leaves no session of a sign-in that was under way when its login was removed', async () => {
    const email = newEmail();
    const browser = app.openBrowser();
    await signInByEmail(app, browser, email);
    googleSays({ subject: `google-${email}`, email });
    await throughGoogle(browser);
    const userId = await userIdOf(pool(), email);

    // The removal as `removeWayIn` does it, held just before it is saved.
    const removal = await pool().connect();
    try {
      await removal.query('BEGIN');
      await removal.query(`SELECT 1 FROM ${qualifyTable('user_accounts')} WHERE id = $1 FOR UPDATE`, [
        userId,
      ]);
      await removal.query(
        `UPDATE ${qualifyTable('user_identities')} SET removed_at = NOW()
         WHERE user_id = $1 AND provider = 'GOOGLE'`,
        [userId],
      );
      const { rows } = await removal.query<{ pid: number }>('SELECT PG_BACKEND_PID() AS pid');
      const late = app.openBrowser();
      const page = throughGoogle(late);
      await vi.waitFor(async () => {
        const waiting = await pool().query(
          'SELECT 1 FROM pg_stat_activity WHERE $1 = ANY (PG_BLOCKING_PIDS(pid))',
          [rows[0].pid],
        );
        expect(waiting.rowCount).toBe(1);
      });
      await removal.query('COMMIT');
      expect(await page).toBe('/login?error=METHOD_REMOVED');
      expect(await viewerOf(late)).toBeNull();
    } finally {
      removal.release();
    }
  });

  it('moves on to another address when the main one goes, and tells both', async () => {
    const [email, second] = [newEmail(), newEmail()];
    const browser = app.openBrowser();
    await signInByEmail(app, browser, email);
    const link = await requestLink(app, browser, second, { add: true });
    await browser.post('/auth/email/finish', link);
    await vi.waitFor(() => expect([noticesTo(email), noticesTo(second)]).toEqual([1, 1]));

    await removeMethod(browser, email);
    expect(await viewerOf(browser)).toMatchObject({ email: second });
    await vi.waitFor(() => expect([noticesTo(email), noticesTo(second)]).toEqual([2, 2]));
  });

  it('keeps out a mailbox that was removed, also by way of another account', async () => {
    const email = newEmail();
    const owner = app.openBrowser();
    await signInByEmail(app, owner, email);
    googleSays({ subject: `google-${email}`, email });
    await throughGoogle(owner);
    await removeMethod(owner, 'EMAIL');

    // Whoever reads the mailbox has an account too, and tries to add the address to it.
    const reader = app.openBrowser();
    await signInByEmail(app, reader, newEmail());
    const link = await requestLink(app, reader, email, { add: true });
    expect(await reader.post('/auth/email/finish', link)).toMatchObject({
      status: 409,
      body: { error: { code: 'METHOD_IN_USE' } },
    });
    // They can also confirm the address for a Google account of their own.
    googleSays({ subject: `another-${email}`, email, vouchesForEmail: false });
    await throughGoogle(reader);
    await reader.post('/auth/email/finish', readLink(app, email));
    expect(await accountOf(reader)).not.toBe(await accountOf(owner));
  });

  it('lets a removed address go to another account once nothing here has it', async () => {
    const [email, moving] = [newEmail(), newEmail()];
    const [before, after] = [app.openBrowser(), app.openBrowser()];
    await signInByEmail(app, before, email);
    await before.post(
      '/auth/email/finish',
      await requestLink(app, before, moving, { add: true }),
    );
    await signInByEmail(app, after, newEmail());
    const add = async () =>
      (await after.post('/auth/email/finish', await requestLink(app, after, moving, { add: true })))
        .status;

    await addToBusiness(email);
    expect(await add()).toBe(409);
    await removeMethod(before, moving);
    expect(await add()).toBe(200);
    expect(await kindsOf(after)).toEqual(['EMAIL', 'EMAIL']);
  });

  it('keeps the last one', async () => {
    const browser = app.openBrowser();
    await signInByEmail(app, browser, newEmail());
    const [method] = await methodsOf(browser);
    const { errors } = await browser.graphql(REMOVE, { id: method.id });
    expect(errors?.[0].extensions?.code).toBe('LAST_METHOD');
    expect(await methodsOf(browser)).toEqual([method]);
  });

  it('asks for a recent sign-in', async () => {
    const email = newEmail();
    const browser = app.openBrowser();
    await signInByEmail(app, browser, email);
    await ageSessions(pool(), await userIdOf(pool(), email), 16);
    const [method] = await methodsOf(browser);
    const { errors } = await browser.graphql(REMOVE, { id: method.id });
    expect(errors?.[0].extensions?.code).toBe('REAUTH_REQUIRED');
  });

  it('leaves the methods of other people alone', async () => {
    const [owner, other] = [app.openBrowser(), app.openBrowser()];
    await signInByEmail(app, owner, newEmail());
    await signInByEmail(app, other, newEmail());
    const [method] = await methodsOf(owner);
    const { errors } = await other.graphql(REMOVE, { id: method.id });
    expect(errors).toBeUndefined();
    expect(await methodsOf(owner)).toEqual([method]);
  });
});

describe('someone who was removed from a business', () => {
  const INVITE = `mutation ($email: String!, $inviteRemovedMember: Boolean) {
    createInvitation(
      email: $email
      roleId: "employee"
      inviteRemovedMember: $inviteRemovedMember
    ) { id }
  }`;

  it('gets back in only when an owner says that the address is still theirs', async () => {
    const [owner, person] = [app.openBrowser(), app.openBrowser()];
    const [ownerEmail, email] = [newEmail(), newEmail()];
    await signInByEmail(app, owner, ownerEmail);
    await signInByEmail(app, person, email);
    await addToBusiness(ownerEmail);
    await addToBusiness(email, 'employee');
    const userId = await userIdOf(pool(), email);

    const removal = await owner.graphql(
      'mutation ($userId: ID!) { removeBusinessUser(userId: $userId) }',
      { userId },
    );
    expect(removal.data).toEqual({ removeBusinessUser: true });
    expect(await viewerOf(person)).toMatchObject({ status: 'NO_WORKSPACE' });

    // Whoever has the address today may be somebody else, whom the owner means to invite.
    const refused = await owner.graphql(INVITE, { email });
    expect(refused.errors?.[0].extensions?.code).toBe('REMOVED_MEMBER');

    const invited = await owner.graphql(INVITE, { email, inviteRemovedMember: true });
    const claimed = await person.graphql(
      'mutation ($id: UUID!) { claimInvitation(invitationId: $id) { success } }',
      { id: invited.data?.createInvitation.id },
    );
    expect(claimed.data).toEqual({ claimInvitation: { success: true } });
    expect(await viewerOf(person)).toMatchObject({ status: 'ACTIVE' });
  });
});

describe('a token of Auth0', () => {
  const auth0 = {
    domain: 'accounter.auth0.test',
    audience: 'https://api.accounter.test',
    clientId: 'client',
    clientSecret: 'secret',
    managementAudience: 'https://accounter.auth0.test/api/v2/',
    webClientId: 'web-app',
  };
  let withAuth0: SignInApp;
  let sign: (claims: {
    sub: string;
    aud?: string;
    /** The app it was given to. */
    azp?: string;
    issuedAt?: string;
    expiresAt?: string;
  }) => Promise<string>;
  const fetchKeys = vi.fn<() => Promise<Response>>();

  beforeAll(async () => {
    withAuth0 = await createSignInApp(pool(), { auth0 });
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const key = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256' };
    fetchKeys.mockImplementation(async () => Response.json({ keys: [key] }));
    vi.stubGlobal('fetch', fetchKeys);
    sign = ({ sub, aud = auth0.audience, azp = auth0.webClientId, ...times }) =>
      new SignJWT({ azp })
        .setProtectedHeader({ alg: 'RS256', kid: 'test' })
        .setIssuer(`https://${auth0.domain}/`)
        .setAudience(aud)
        .setSubject(sub)
        .setIssuedAt(times.issuedAt ?? '0s')
        .setExpirationTime(times.expiresAt ?? '1h')
        .sign(privateKey);
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  const profileIs = (email: string, emailVerified = true) =>
    vi
      .spyOn(Auth0ManagementProvider.prototype, 'getUserEmailById')
      .mockResolvedValue({ email, emailVerified });

  /** A member from before accounts knew more than the id Auth0 gave them. */
  async function memberFromBefore(sub: string): Promise<string> {
    const { rows } = await pool().query<{ id: string }>(
      `INSERT INTO ${qualifyTable('user_accounts')} (id, auth0_user_id)
       VALUES (gen_random_uuid(), $1) RETURNING id`,
      [sub],
    );
    await makeMember(rows[0].id);
    return rows[0].id;
  }

  /** Asks with the token itself, as the web app does while it signs people in with Auth0. */
  const askWith = async (token: string, query: string, headers: Record<string, string> = {}) => {
    const response = await withAuth0.fetch(`${API_URL}/graphql`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...headers },
      body: JSON.stringify({ query }),
    });
    return response.json();
  };

  it('says that Auth0 is unreachable, instead of that the person is signed out', async () => {
    fetchKeys.mockRejectedValueOnce(new Error('connect ETIMEDOUT'));
    const answer = await withAuth0
      .openBrowser()
      .post('/auth/auth0', { token: await sign({ sub: 'auth0|down' }) });
    expect(answer).toMatchObject({ status: 503, body: { error: { code: 'UNAVAILABLE' } } });
  });

  it('is traded for a session of the same account, with the businesses it had', async () => {
    const email = newEmail();
    const sub = `auth0|${email}`;
    const userId = await memberFromBefore(sub);
    profileIs(email);

    const browser = withAuth0.openBrowser();
    const token = await sign({ sub });
    expect((await browser.post('/auth/auth0', { token, returnTo: '/charges' })).body).toEqual({
      status: 'SIGNED_IN',
      returnTo: '/charges',
    });
    expect(await viewerOf(browser)).toMatchObject({ email, status: 'ACTIVE' });
    expect(await userIdOf(pool(), email)).toBe(userId);

    // From now on the address alone is enough, with no Auth0.
    const later = app.openBrowser();
    await signInByEmail(app, later, email);
    expect(await viewerOf(later)).toMatchObject({ email, status: 'ACTIVE' });
  });

  it('opens no account for an address that nobody verified', async () => {
    const email = newEmail();
    profileIs(email, false);
    const browser = withAuth0.openBrowser();
    const token = await sign({ sub: `auth0|${email}` });
    expect(await browser.post('/auth/auth0', { token })).toMatchObject({
      status: 403,
      body: { error: { code: 'EMAIL_UNVERIFIED' } },
    });
    expect(await viewerOf(browser)).toBeNull();
  });

  // Auth0 calls an address verified once its mailbox was read, however long ago. A company gives the
  // address of someone who left to the next person, and the old login still works.
  it.each([
    ['a password', 'auth0|'],
    ['a Google account that somebody made with the address', 'google-oauth2|'],
  ])('leads to no account by its address, with %s', async (_, prefix) => {
    const email = newEmail();
    const owner = app.openBrowser();
    await signInByEmail(app, owner, email);
    await addToBusiness(email);

    profileIs(email);
    const token = await sign({ sub: `${prefix}${email}` });
    const { errors } = await askWith(token, '{ myMemberships { businessId } }');
    expect(errors[0].extensions.code).toBe('ONBOARDING_REQUIRED');
    const browser = withAuth0.openBrowser();
    expect((await browser.post('/auth/auth0', { token })).body).toEqual({
      status: 'CONFIRM_EMAIL',
      email,
    });
    expect(await viewerOf(browser)).toBeNull();
    expect(await kindsOf(owner)).toEqual(['EMAIL']);

    // Unless they show that the mailbox is theirs today.
    await browser.post('/auth/email/finish', readLink(withAuth0, email));
    expect(await accountOf(browser)).toBe(await accountOf(owner));
  });

  it('leads to the account with its address when Google runs the mailbox', async () => {
    const email = `${randomUUID()}@gmail.com`;
    const owner = app.openBrowser();
    await signInByEmail(app, owner, email);
    profileIs(email);
    const browser = withAuth0.openBrowser();
    const token = await sign({ sub: `google-oauth2|${email}` });
    expect((await browser.post('/auth/auth0', { token })).body.status).toBe('SIGNED_IN');
    expect(await accountOf(browser)).toBe(await accountOf(owner));
    await pool().query(`DELETE FROM ${qualifyTable('user_accounts')} WHERE email = $1`, [email]);
  });

  describe('of someone who joined while the web app used Auth0', () => {
    /** Has an account that was opened on Auth0's word, and then used a link here first. */
    async function joined(auth0Id: string) {
      const email = newEmail();
      const auth0UserId = `${auth0Id}${email}`;
      const caller = { userId: null, auth0UserId, email, emailVerified: true };
      const userId = await app.injector.get(UserAccountsProvider).openForCaller(caller, email);
      await makeMember(userId);
      const account = `account:${userId}`;

      const browser = withAuth0.openBrowser();
      await signInByEmail(withAuth0, browser, email);
      // The link shows whose mailbox it is, and not that the account of Auth0 is theirs too.
      expect(await accountOf(browser)).not.toBe(account);
      return { email, auth0UserId, account, browser };
    }

    async function whereLinkLeads(email: string): Promise<string> {
      const browser = withAuth0.openBrowser();
      await signInByEmail(withAuth0, browser, email);
      return accountOf(browser);
    }

    it('leads back to their account with Google, and then so does a link', async () => {
      const { email, account, browser } = await joined('google-oauth2|');
      googleSays({ subject: email, email });
      await throughGoogle(browser);
      expect(await accountOf(browser)).toBe(account);
      expect(await whereLinkLeads(email)).toBe(account);
    });

    it('leads back to their account, and so does a link once they add the address', async () => {
      const { email, auth0UserId, account, browser } = await joined('auth0|');
      profileIs(email);
      await browser.post('/auth/auth0', { token: await sign({ sub: auth0UserId }) });
      expect(await accountOf(browser)).toBe(account);
      expect(await whereLinkLeads(email)).not.toBe(account);

      const link = await requestLink(withAuth0, browser, email, { add: true });
      expect((await browser.post('/auth/email/finish', link)).body.status).toBe('ADDED');
      expect(await whereLinkLeads(email)).toBe(account);
    });
  });

  it('opens an account made without Auth0 once an operator connects the two', async () => {
    const email = newEmail();
    await signInByEmail(app, app.openBrowser(), email);
    await addToBusiness(email);
    const sub = `auth0|${email}`;
    profileIs(email);
    const statusOf = async () =>
      (await askWith(await sign({ sub }), '{ viewer { status } }')).data.viewer.status;
    expect(await statusOf()).toBe('NO_WORKSPACE');

    // As "Going back to Auth0" in the runbook says.
    await pool().query(
      `UPDATE ${qualifyTable('user_accounts')} SET auth0_user_id = $1
       WHERE id = $2 AND auth0_user_id IS NULL`,
      [sub, await userIdOf(pool(), email)],
    );
    expect(await statusOf()).toBe('ACTIVE');
  });

  it('is worth nothing a few minutes after it was issued', async () => {
    const email = newEmail();
    const sub = `auth0|${email}`;
    await memberFromBefore(sub);
    profileIs(email);
    const browser = withAuth0.openBrowser();
    const answer = await browser.post('/auth/auth0', { token: await sign({ sub, issuedAt: '-6m' }) });
    expect(answer).toMatchObject({ status: 401, body: { error: { code: 'UNAUTHENTICATED' } } });
    expect((await browser.post('/auth/auth0', { token: await sign({ sub }) })).status).toBe(200);
  });

  it('is refused when it is expired, for something else, or made up', async () => {
    const browser = withAuth0.openBrowser();
    const sub = 'auth0|someone';
    for (const token of [
      await sign({ sub, expiresAt: '-1h' }),
      await sign({ sub, aud: 'https://other.test' }),
      'not.a.token',
    ]) {
      expect((await browser.post('/auth/auth0', { token })).status).toBe(401);
    }
  });

  it('does not count where Auth0 is not used, or the web app is not known', async () => {
    const token = await sign({ sub: 'auth0|someone' });
    const unnamed = await createSignInApp(pool(), { auth0: { ...auth0, webClientId: undefined } });
    for (const { openBrowser } of [app, unnamed]) {
      expect(await openBrowser().post('/auth/auth0', { token })).toMatchObject({
        status: 404,
        body: { error: { code: 'METHOD_UNAVAILABLE' } },
      });
    }
  });

  describe('that an AI assistant has', () => {
    const AS_AGENT = { 'x-agent-client': 'vitest' };
    let token: string;

    beforeAll(async () => {
      const email = newEmail();
      const sub = `auth0|${email}`;
      profileIs(email);
      await memberFromBefore(sub);
      // Its first sign-in gives the account the address that the clean-up finds it by.
      await withAuth0.openBrowser().post('/auth/auth0', { token: await sign({ sub }) });
      token = await sign({ sub, azp: 'an-assistant' });
    });

    const ask = (query: string, headers: Record<string, string> = AS_AGENT) =>
      askWith(token, query, headers);

    it('cannot be traded for a session', async () => {
      const browser = withAuth0.openBrowser();
      expect((await browser.post('/auth/auth0', { token })).status).toBe(401);
      expect(await viewerOf(browser)).toBeNull();
    });

    it('works in the books, and is not the person themself', async () => {
      expect(await ask('{ myMemberships { businessId } }')).toEqual({
        data: { myMemberships: [{ businessId: BUSINESS_ID }] },
      });
      for (const operation of [
        '{ myAccount { id } }',
        'mutation { generateApiKey(name: "Key", roleId: "scraper") { apiKey } }',
      ]) {
        const { errors } = await ask(operation);
        expect(errors[0].message).toContain('Only a person who is signed in can do this.');
      }
    });

    it('opens nothing without the header that marks an agent', async () => {
      const { errors } = await ask('{ myMemberships { businessId } }', {});
      expect(errors[0].extensions.code).toBe('UNAUTHENTICATED');
    });
  });
});
