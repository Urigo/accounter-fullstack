import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { totpCode, totpStepAt } from '../auth/totp.js';
import { setLogWriter } from '../observability/log.js';
import { TestDatabase } from './helpers/db-setup.js';
import { PasskeyAuthenticator } from './helpers/passkey-authenticator.js';
import {
  ageSessions,
  APP_URL,
  createSignInApp,
  deleteTestAccounts,
  googleSays,
  newEmail,
  requestLink,
  signInByEmail,
  throughGoogle,
  userIdOf,
  type SignInApp,
  type TestBrowser,
} from './helpers/sign-in-app.js';
import { qualifyTable } from './helpers/test-db-config.js';

/** The second step of signing in: an authenticator app and recovery codes, from the HTTP endpoints. */

const unbuiltPackageStub = vi.hoisted(
  () => () =>
    new Proxy({}, { has: () => true, get: (_, key) => (key === 'then' ? undefined : vi.fn()) }),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

const VIEWER = '{ viewer { email } }';
const SECOND_STEP = '{ myAccount { authenticatorApp { lastUsedAt } recoveryCodesLeft } }';
const KINDS = '{ myAccount { signInMethods { kind } } }';
const REMOVE = 'mutation { removeAuthenticatorApp { authenticatorApp { addedAt } } }';
const NEW_CODES = 'mutation { createRecoveryCodes { codes } }';

const WAITS = { status: 'SECOND_STEP' };
const WRONG = { status: 403, body: { error: { code: 'CODE_WRONG' } } };
const EXPIRED = { status: 410, body: { error: { code: 'STEP_EXPIRED' } } };

let db: TestDatabase;
let app: SignInApp;

const pool = () => db.getPool();

/** An app on a phone. It makes its codes from what the page showed, as the real ones do. */
class Phone {
  private readonly secret: Buffer;

  constructor(address: string) {
    const typed = new URL(address).searchParams.get('secret')!;
    const bits = Array.from(typed, character =>
      'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(character).toString(2).padStart(5, '0'),
    ).join('');
    this.secret = Buffer.from(bits.match(/.{8}/g)!.map(byte => Number.parseInt(byte, 2)));
  }

  /** The code it shows now. */
  code = () => totpCode(this.secret, totpStepAt(Date.now()));

  /** The one after it, once that is there. */
  nextCode() {
    vi.setSystemTime(Date.now() + 30_000);
    return this.code();
  }
}

async function setUpPhone(browser: TestBrowser) {
  const { body } = await browser.post('/auth/authenticator/start');
  const phone = new Phone(body.address);
  const { token } = body;
  const answer = await browser.post('/auth/authenticator/add', { token, code: phone.nextCode() });
  return { phone, recoveryCodes: answer.body.recoveryCodes as string[] };
}

/** Somebody who is signed in and has an app. */
async function openPerson() {
  const email = newEmail();
  const browser = app.openBrowser();
  await signInByEmail(app, browser, email);
  return { email, browser, ...(await setUpPhone(browser)) };
}

/** Opens an emailed link in a browser of its own, and returns where that leads. */
async function openLink(email: string, returnTo?: string) {
  const browser = app.openBrowser();
  const link = await requestLink(app, browser, email, { returnTo });
  const { body } = await browser.post('/auth/email/finish', link);
  return { browser, body };
}

const enter = (browser: TestBrowser, code: string) => browser.post('/auth/second-step', { code });
const emailOf = async (browser: TestBrowser) =>
  (await browser.graphql(VIEWER)).data?.viewer?.email ?? null;
const secondStepOf = async (browser: TestBrowser) =>
  (await browser.graphql(SECOND_STEP)).data?.myAccount;
const kindsOf = async (browser: TestBrowser) =>
  (await browser.graphql(KINDS)).data?.myAccount.signInMethods.map(
    ({ kind }: { kind: string }) => kind,
  );
const subjectsTo = (email: string) =>
  app.outbox.filter(({ to }) => to === email).map(({ subject }) => subject);

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  app = await createSignInApp(pool());
});

beforeEach(() => {
  // The clock that codes are made from stands still, so that no test runs into the next 30 seconds.
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
  setLogWriter();
});

afterAll(async () => {
  await deleteTestAccounts(pool());
  await db.close();
  vi.restoreAllMocks();
});

describe('signing in to an account with an authenticator app', () => {
  it('takes a code after the emailed link', async () => {
    const { email, phone } = await openPerson();
    const { browser, body } = await openLink(email, '/charges?page=2');
    expect(body).toEqual(WAITS);
    expect(await emailOf(browser)).toBeNull();
    const page = await browser.request('/auth/second-step');
    expect(await page.json()).toEqual({ email, returnTo: '/charges?page=2', passkey: false });

    const code = phone.nextCode();
    const response = await browser.request('/auth/second-step', { body: { code } });
    expect(await response.json()).toEqual({ status: 'SIGNED_IN', returnTo: '/charges?page=2' });
    expect(await emailOf(browser)).toBe(email);
    expect([...browser.cookies.values()].map(({ name }) => name)).toEqual(['accounter_session']);
    expect(response.headers.getSetCookie()).toEqual([
      expect.stringMatching(/^accounter_session=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax/),
      'accounter_second_step=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0',
    ]);

    const { data } = await browser.graphql('{ myAccount { recentSignIns { method secondStep } } }');
    expect(data?.myAccount.recentSignIns).toEqual([
      { method: 'EMAIL', secondStep: 'AUTHENTICATOR_APP' },
      { method: 'EMAIL', secondStep: null },
    ]);
  });

  it('takes a code after Google too', async () => {
    const { email, phone } = await openPerson();
    googleSays({ subject: `google-${email}`, email });
    const browser = app.openBrowser();
    expect(await throughGoogle(browser, { returnTo: '/charges' })).toBe('/login#second-step');
    expect(await emailOf(browser)).toBeNull();
    expect((await enter(browser, phone.nextCode())).body.returnTo).toBe('/charges');
    expect(await emailOf(browser)).toBe(email);
  });

  it('takes a code again to change how the person signs in', async () => {
    const { email, browser, phone } = await openPerson();
    const link = await requestLink(app, browser, email);
    expect((await browser.post('/auth/email/finish', link)).body).toEqual(WAITS);
    // Until then they are signed in as before.
    expect(await emailOf(browser)).toBe(email);
    await enter(browser, phone.nextCode());
    const { data } = await browser.graphql('{ myAccount { sessions { isCurrent } } }');
    expect(data?.myAccount.sessions).toEqual([{ isCurrent: true }]);
  });

  it('takes none with a passkey', async () => {
    const { email, browser } = await openPerson();
    const device = new PasskeyAuthenticator(APP_URL, 'localhost');
    const { body: adding } = await browser.post('/auth/passkey/options', { add: true });
    await browser.post('/auth/passkey/add', {
      name: 'Laptop',
      response: device.create(adding.challenge),
    });

    const { browser: other } = await openLink(email);
    const page = await other.request('/auth/second-step');
    expect(await page.json()).toMatchObject({ passkey: true });
    const { body: options } = await other.post('/auth/passkey/options');
    const response = device.get(options.challenge);
    expect((await other.post('/auth/passkey/sign-in', { response })).body.status).toBe('SIGNED_IN');
    expect(await emailOf(other)).toBe(email);
  });

  it('goes on after a wrong code, and with each code only once', async () => {
    const { email, phone } = await openPerson();
    const { browser } = await openLink(email);
    for (const code of ['', '000000', 'not a code', phone.code()]) {
      expect(await enter(browser, code), code).toMatchObject(WRONG);
    }
    const code = phone.nextCode();
    // The way apps show it.
    const shown = `${code.slice(0, 3)} ${code.slice(3)}`;
    expect((await enter(browser, shown)).body.status).toBe('SIGNED_IN');

    const { browser: thief } = await openLink(email);
    expect(await enter(thief, code)).toMatchObject(WRONG);
    expect(await emailOf(thief)).toBeNull();
  });

  it('lets one of two in who send the same code at once', async () => {
    const { email, phone } = await openPerson();
    const browsers = await Promise.all([openLink(email), openLink(email)]);
    const code = phone.nextCode();
    const answers = await Promise.all(browsers.map(({ browser }) => enter(browser, code)));
    expect(answers.map(({ status }) => status).toSorted()).toEqual([200, 403]);
  });

  it('works only in the browser that did the first step, for a while, and once', async () => {
    const { email, phone } = await openPerson();
    const { browser } = await openLink(email);
    const waiting = new Map(browser.cookies);
    expect(await enter(app.openBrowser(), phone.nextCode())).toMatchObject(EXPIRED);
    expect((await app.openBrowser().request('/auth/second-step')).status).toBe(410);

    expect((await enter(browser, phone.code())).status).toBe(200);
    for (const [key, cookie] of waiting) {
      browser.cookies.set(key, cookie);
    }
    expect(await enter(browser, phone.nextCode())).toMatchObject(EXPIRED);

    const { browser: late } = await openLink(email);
    await pool().query(
      `UPDATE ${qualifyTable('auth_flows')} SET expires_at = NOW() WHERE user_id = $1`,
      [await userIdOf(pool(), email)],
    );
    expect(await enter(late, phone.nextCode())).toMatchObject(EXPIRED);
    expect(await emailOf(late)).toBeNull();
  });
});

describe('a login whose second step was not done', () => {
  it('is not added to the account', async () => {
    const { email, browser: owner, phone } = await openPerson();
    googleSays({ subject: `google-${email}`, email });
    const browser = app.openBrowser();
    await throughGoogle(browser);
    await enter(browser, '000000');
    expect(await kindsOf(owner)).toEqual(['EMAIL']);

    await enter(browser, phone.nextCode());
    expect(await kindsOf(owner)).toEqual(['EMAIL', 'GOOGLE']);
    await vi.waitFor(() =>
      expect(subjectsTo(email)).toContainEqual(expect.stringMatching(/^New way to sign in/)),
    );
  });

  it('no longer counts once it is removed', async () => {
    const { email, browser: owner, phone } = await openPerson();
    googleSays({ subject: `google-${email}`, email });
    await throughGoogle(owner);
    await enter(owner, phone.nextCode());
    const browser = app.openBrowser();
    await throughGoogle(browser);

    const { data } = await owner.graphql('{ myAccount { signInMethods { id kind } } }');
    const { id } = data?.myAccount.signInMethods.find(
      ({ kind }: { kind: string }) => kind === 'GOOGLE',
    );
    await owner.graphql('mutation ($id: ID!) { removeSignInMethod(id: $id) { id } }', { id });
    expect((await enter(browser, phone.nextCode())).body.error.code).toBe('METHOD_REMOVED');
    expect(await emailOf(browser)).toBeNull();
  });
});

describe('a recovery code', () => {
  it('stands in for the app once, however it is typed', async () => {
    const { email, browser: owner, recoveryCodes } = await openPerson();
    expect(new Set(recoveryCodes).size).toBe(10);
    const [code] = recoveryCodes;
    const { browser } = await openLink(email);
    const typed = code.toLowerCase().replaceAll('-', ' ');
    expect((await enter(browser, typed)).body.status).toBe('SIGNED_IN');
    expect(await secondStepOf(owner)).toEqual({
      authenticatorApp: { lastUsedAt: null },
      recoveryCodesLeft: 9,
    });
    const { data } = await browser.graphql('{ myAccount { recentSignIns { secondStep } } }');
    expect(data?.myAccount.recentSignIns[0]).toEqual({ secondStep: 'RECOVERY_CODE' });

    const { browser: later } = await openLink(email);
    expect(await enter(later, code)).toMatchObject(WRONG);
    expect((await enter(later, recoveryCodes[1])).status).toBe(200);
  });

  it('opens only its own account', async () => {
    const [{ email }, { recoveryCodes }] = [await openPerson(), await openPerson()];
    const { browser } = await openLink(email);
    expect(await enter(browser, recoveryCodes[0])).toMatchObject(WRONG);
  });

  it('works when somebody who guesses used up the tries of the day', async () => {
    const { email, phone, recoveryCodes } = await openPerson();
    const { browser } = await openLink(email);
    const answers: number[] = [];
    for (let i = 0; i < 31; i++) {
      answers.push((await enter(browser, '000000')).status);
    }
    expect(answers).toEqual([...Array.from({ length: 30 }, () => 403), 429]);
    expect((await enter(browser, phone.nextCode())).body.error.code).toBe('TOO_MANY_CODES');
    expect((await enter(browser, recoveryCodes[0])).status).toBe(200);
  });

  it('is replaced with the others, by somebody who signed in just now', async () => {
    const { email, browser: owner, recoveryCodes } = await openPerson();
    const { data } = await owner.graphql(NEW_CODES);
    const codes: string[] = data?.createRecoveryCodes.codes;
    expect(new Set([...codes, ...recoveryCodes]).size).toBe(20);
    const { browser } = await openLink(email);
    expect(await enter(browser, recoveryCodes[0])).toMatchObject(WRONG);
    expect((await enter(browser, codes[0])).status).toBe(200);

    await ageSessions(pool(), await userIdOf(pool(), email), 16);
    const { errors } = await owner.graphql(NEW_CODES);
    expect(errors?.[0].extensions?.code).toBe('REAUTH_REQUIRED');
  });
});

describe('the authenticator app', () => {
  it('counts once the person entered a code of it', async () => {
    const email = newEmail();
    const browser = app.openBrowser();
    await signInByEmail(app, browser, email);
    const { body } = await browser.post('/auth/authenticator/start');
    const { token, secret, address } = body;
    expect(address).toBe(
      `otpauth://totp/Accounter:${encodeURIComponent(email)}?secret=${secret}&issuer=Accounter`,
    );
    const phone = new Phone(address);
    const add = (code: string, from = browser) =>
      from.post('/auth/authenticator/add', { token, code });
    expect(await add('000000')).toMatchObject(WRONG);
    expect(await secondStepOf(browser)).toEqual({ authenticatorApp: null, recoveryCodesLeft: 0 });
    expect((await openLink(email)).body.status).toBe('SIGNED_IN');

    const stranger = app.openBrowser();
    await signInByEmail(app, stranger, newEmail());
    expect(await add(phone.code(), stranger)).toMatchObject(EXPIRED);

    expect((await add(phone.code())).body.recoveryCodes).toHaveLength(10);
    expect(await add(phone.nextCode())).toMatchObject(EXPIRED);
    expect(await secondStepOf(browser)).toEqual({
      authenticatorApp: { lastUsedAt: null },
      recoveryCodesLeft: 10,
    });
    expect((await openLink(email)).body).toEqual(WAITS);
    await vi.waitFor(() =>
      expect(subjectsTo(email)).toContainEqual(expect.stringMatching(/^Signing in .* now takes/)),
    );
  });

  it('is set up only by somebody who signed in just now', async () => {
    const email = newEmail();
    const browser = app.openBrowser();
    expect((await browser.post('/auth/authenticator/start')).status).toBe(403);
    await signInByEmail(app, browser, email);
    const { body } = await browser.post('/auth/authenticator/start');
    await ageSessions(pool(), await userIdOf(pool(), email), 16);
    const code = new Phone(body.address).code();
    for (const answer of [
      await browser.post('/auth/authenticator/start'),
      await browser.post('/auth/authenticator/add', { token: body.token, code }),
    ]) {
      expect(answer.body.error.code).toBe('REAUTH_REQUIRED');
    }
  });

  it('is replaced by another one', async () => {
    const { email, browser: owner, phone: old, recoveryCodes } = await openPerson();
    const { phone } = await setUpPhone(owner);
    const { browser } = await openLink(email);
    expect(await enter(browser, old.nextCode())).toMatchObject(WRONG);
    expect(await enter(browser, recoveryCodes[0])).toMatchObject(WRONG);
    expect((await enter(browser, phone.code())).status).toBe(200);
  });

  it('can be removed, and then a login is enough again', async () => {
    const { email, browser } = await openPerson();
    const { browser: waiting } = await openLink(email);
    const userId = await userIdOf(pool(), email);
    await ageSessions(pool(), userId, 16);
    const { errors } = await browser.graphql(REMOVE);
    expect(errors?.[0].extensions?.code).toBe('REAUTH_REQUIRED');

    await ageSessions(pool(), userId, 0);
    const { data } = await browser.graphql(REMOVE);
    expect(data?.removeAuthenticatorApp).toEqual({ authenticatorApp: null });
    expect((await openLink(email)).body.status).toBe('SIGNED_IN');
    expect(await enter(waiting, '000000')).toMatchObject(WRONG);
    expect((await browser.graphql(NEW_CODES)).errors).toHaveLength(1);
    const { rows } = await pool().query(
      `SELECT 1 FROM ${qualifyTable('user_recovery_codes')} WHERE user_id = $1`,
      [userId],
    );
    expect(rows).toEqual([]);
    await vi.waitFor(() =>
      expect(subjectsTo(email)).toContainEqual(expect.stringMatching(/no longer takes a code/)),
    );
  });

  it('leaves nothing in the database that signs in', async () => {
    const { email, phone, recoveryCodes } = await openPerson();
    const { rows } = await pool().query<{ stored: string }>(
      `SELECT secret_encrypted AS stored FROM ${qualifyTable('user_authenticator_apps')}
       WHERE user_id = $1
       UNION ALL
       SELECT code_hash FROM ${qualifyTable('user_recovery_codes')} WHERE user_id = $1`,
      [await userIdOf(pool(), email)],
    );
    expect(rows).toHaveLength(11);
    const stored = JSON.stringify(rows);
    const secret = Reflect.get(phone, 'secret') as Buffer;
    for (const readable of [secret.toString('base64'), secret.toString('hex'), ...recoveryCodes]) {
      expect(stored).not.toContain(readable);
    }
  });
});

describe("the server's log", () => {
  it('says who was asked for a second step, and whose code was wrong', async () => {
    const { email, browser: owner, phone } = await openPerson();
    const userId = await userIdOf(pool(), email);
    const lines: Record<string, unknown>[] = [];
    setLogWriter(line => void lines.push(JSON.parse(line)));
    const { browser } = await openLink(email);
    await enter(browser, '123456');
    const code = phone.nextCode();
    await enter(browser, code);
    await owner.graphql(NEW_CODES);
    await owner.graphql(REMOVE);

    const { ipAddress } = browser;
    const known = lines.map(({ msg, code, action, method, userId, ipAddress }) => ({
      msg,
      what: code ?? action ?? method,
      userId,
      ipAddress,
    }));
    expect(known.filter(line => line.ipAddress === ipAddress)).toEqual([
      { msg: 'second-step-asked', what: 'EMAIL', userId, ipAddress },
      { msg: 'sign-in-refused', what: 'CODE_WRONG', userId, ipAddress },
      { msg: 'access-event', what: 'USER_LOGIN', userId, ipAddress },
    ]);
    expect(known.filter(line => line.ipAddress === owner.ipAddress)).toMatchObject([
      { msg: 'access-event', what: 'RECOVERY_CODES_CREATED', userId },
      { msg: 'access-event', what: 'AUTHENTICATOR_APP_REMOVED', userId },
    ]);
    const written = JSON.stringify(lines);
    for (const secret of [email, '123456', code]) {
      expect(written).not.toContain(secret);
    }
  });
});
