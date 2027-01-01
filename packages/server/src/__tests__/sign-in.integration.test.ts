import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { AuthRateLimitsProvider } from '../modules/auth/providers/auth-rate-limits.provider.js';
import { EmailProvider } from '../modules/auth/providers/email.provider.js';
import {
  GoogleSignInProvider,
  type GoogleProfile,
} from '../modules/auth/providers/google-sign-in.provider.js';
import { setLogWriter } from '../observability/log.js';
import { TestDatabase } from './helpers/db-setup.js';
import { PasskeyAuthenticator } from './helpers/passkey-authenticator.js';
import {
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
 * Signing in, from the HTTP endpoints to the database: links by email, Google, passkeys, the session
 * cookie, and changing the ways to sign in. Real apart from Google and the email provider.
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

describe("the server's log", () => {
  let lines: Record<string, unknown>[];

  beforeEach(() => {
    lines = [];
    setLogWriter(line => void lines.push(JSON.parse(line)));
  });

  afterEach(() => setLogWriter());

  /** What it says about this browser, the only one with its address. */
  const linesOf = ({ ipAddress }: TestBrowser) =>
    lines
      .filter(line => line['ipAddress'] === ipAddress)
      .map(({ msg, action, code, authType, userId }) => ({
        msg,
        what: action ?? code ?? authType,
        userId,
      }));

  it('says who came in and who was refused, and from where', async () => {
    const email = newEmail();
    const browser = app.openBrowser();
    await browser.post('/auth/email/finish', { token: randomUUID(), email });
    await signInByEmail(app, browser, email);
    const userId = await userIdOf(pool(), email);
    await ageSessions(pool(), userId, 60);
    await browser.post('/auth/passkey/options', { add: true });

    const copies = [app.openBrowser(), app.openBrowser('https://evil.example')];
    for (const copy of copies) {
      for (const [key, cookie] of browser.cookies) {
        copy.cookies.set(key, cookie);
      }
    }
    await browser.post('/auth/sign-out');
    await viewerOf(copies[0]);
    await copies[1].post('/auth/sign-out');

    expect(linesOf(browser)).toEqual([
      { msg: 'sign-in-refused', what: 'LINK_EXPIRED' },
      { msg: 'access-event', what: 'USER_LOGIN', userId },
      { msg: 'sign-in-refused', what: 'REAUTH_REQUIRED', userId },
      { msg: 'access-event', what: 'USER_LOGOUT', userId },
    ]);
    expect(linesOf(copies[0])).toEqual([{ msg: 'credentials-refused', what: 'session' }]);
    expect(linesOf(copies[1])).toEqual([{ msg: 'sign-in-refused', what: 'FORBIDDEN_ORIGIN' }]);
    expect(JSON.stringify(lines)).not.toContain(email);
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

describe('someone who was here when people signed in with Auth0', () => {
  /** A member whose account has nothing but the id that Auth0 gave them. */
  async function memberFromBefore(auth0UserId: string): Promise<string> {
    const { rows } = await pool().query<{ id: string }>(
      `INSERT INTO ${qualifyTable('user_accounts')} (id, auth0_user_id)
       VALUES (gen_random_uuid(), $1) RETURNING id`,
      [auth0UserId],
    );
    await makeMember(rows[0].id);
    return rows[0].id;
  }

  const acceptedInvitation = (userId: string, email: string) =>
    pool().query(
      `INSERT INTO ${qualifyTable('invitations')}
         (user_id, business_id, email, role_id, token_hash, expires_at, accepted_at)
       VALUES ($1, $2, $3, 'employee', $4, NOW(), NOW())`,
      [userId, BUSINESS_ID, email, randomUUID()],
    );

  it('gets back to their account with Google, whatever address it has now', async () => {
    const email = newEmail();
    const userId = await memberFromBefore(`google-oauth2|${email}`);

    googleSays({ subject: email, email, vouchesForEmail: false });
    const browser = app.openBrowser();
    expect(await throughGoogle(browser)).toBe('/');
    expect(await viewerOf(browser)).toMatchObject({ email, status: 'ACTIVE' });
    expect(await accountOf(browser)).toBe(`account:${userId}`);

    // From now on a link to the address leads there too.
    const later = app.openBrowser();
    await signInByEmail(app, later, email);
    expect(await accountOf(later)).toBe(`account:${userId}`);
    expect(await kindsOf(later)).toEqual(expect.arrayContaining(['EMAIL', 'GOOGLE']));
  });

  it('gets back to it with a link to the address they were invited at, if they had a password', async () => {
    const email = newEmail();
    const userId = await memberFromBefore(`auth0|${email}`);
    await acceptedInvitation(userId, email);

    const browser = app.openBrowser();
    await signInByEmail(app, browser, email);
    expect(await accountOf(browser)).toBe(`account:${userId}`);
    expect(await viewerOf(browser)).toMatchObject({ email, status: 'ACTIVE' });
  });

  it('gets back to it when an operator sets their address, if it was never shown to be theirs', async () => {
    const email = newEmail();
    const userId = await memberFromBefore(`auth0|${email}`);
    await acceptedInvitation(userId, email);
    // What a sign-in with a password left behind, while the server still took Auth0's word for it.
    await pool().query(
      `UPDATE ${qualifyTable('user_accounts')} SET opened_at = NOW() WHERE id = $1`,
      [userId],
    );
    await pool().query(
      `INSERT INTO ${qualifyTable('user_identities')} (user_id, provider, subject, email)
       VALUES ($1, 'AUTH0', $2, $3)`,
      [userId, `auth0|${email}`, email],
    );

    // The link opens an account of its own, without a business.
    const browser = app.openBrowser();
    await signInByEmail(app, browser, email);
    expect(await accountOf(browser)).not.toBe(`account:${userId}`);

    // The step in `docs/operations/moving-off-auth0.md`
    await pool().query(
      `UPDATE ${qualifyTable('user_accounts')} SET email = LOWER($2) WHERE id = $1 AND email IS NULL`,
      [userId, email],
    );
    await signInByEmail(app, browser, email);
    expect(await accountOf(browser)).toBe(`account:${userId}`);
    expect(await viewerOf(browser)).toMatchObject({ email, status: 'ACTIVE' });
  });

  it('is still an operator, if they were registered by the id they had there', async () => {
    const email = newEmail();
    const auth0UserId = `google-oauth2|${email}`;
    await memberFromBefore(auth0UserId);
    await pool().query(
      `INSERT INTO ${qualifyTable('super_admins')} (auth0_user_id, note) VALUES ($1, 'test')`,
      [auth0UserId],
    );
    try {
      googleSays({ subject: email, email });
      const browser = app.openBrowser();
      await throughGoogle(browser);
      const { data } = await browser.graphql('{ viewer { isSuperAdmin } }');
      expect(data).toEqual({ viewer: { isSuperAdmin: true } });
    } finally {
      await pool().query(`DELETE FROM ${qualifyTable('super_admins')} WHERE auth0_user_id = $1`, [
        auth0UserId,
      ]);
    }
  });

  it('stays signed in, and sees that sign-in in the list', async () => {
    const email = newEmail();
    const browser = app.openBrowser();
    await signInByEmail(app, browser, email);
    await pool().query(
      `UPDATE ${qualifyTable('user_sessions')} SET method = 'AUTH0' WHERE user_id = $1`,
      [await userIdOf(pool(), email)],
    );
    const { data } = await browser.graphql('{ myAccount { sessions { method isCurrent } } }');
    expect(data?.myAccount.sessions).toEqual([{ method: 'AUTH0', isCurrent: true }]);
  });
});
