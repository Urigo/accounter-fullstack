import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeUUID } from '../demo-fixtures/helpers/deterministic-uuid.js';
import { TestDatabase } from './helpers/db-setup.js';
import { PasskeyAuthenticator } from './helpers/passkey-authenticator.js';
import { Phone, setUpPhone } from './helpers/phone.js';
import {
  API_URL,
  APP_URL,
  createSignInApp,
  deleteTestAccounts,
  googleSays,
  newEmail,
  requestLink,
  signInByEmail,
  signInEnv,
  throughGoogle,
  userIdOf,
  type SignInApp,
  type TestBrowser,
} from './helpers/sign-in-app.js';
import { qualifyTable } from './helpers/test-db-config.js';

/** A server on which everybody needs a second step from a day on (`SECOND_STEP_REQUIRED_FROM`). */

const unbuiltPackageStub = vi.hoisted(
  () => () =>
    new Proxy({}, { has: () => true, get: (_, key) => (key === 'then' ? undefined : vi.fn()) }),
);
vi.mock('@accounter/green-invoice-graphql', unbuiltPackageStub);
vi.mock('@accounter/shaam-uniform-format-generator', unbuiltPackageStub);

// Close to each other, so that a sign-in before the day is still a recent one after it.
const BEFORE = Date.now();
const THE_DAY = new Date(BEFORE + 5 * 60_000);
const theDayComes = () => vi.setSystemTime(THE_DAY);

/** The business `db.seedAdmin()` creates. */
const BUSINESS_ID = makeUUID('business', 'Admin Business');
const SET_UP = '/auth/second-step/authenticator';
const VIEWER = '{ viewer { email secondStepDue } }';
const ACCOUNT = `{ myAccount {
  secondStepRequiredFrom recoveryCodesLeft authenticatorApp { addedAt }
  signInMethods { id kind label } sessions { id } recentSignIns { method secondStep }
} }`;
const REMOVE_APP = 'mutation { removeAuthenticatorApp { recoveryCodesLeft } }';
const REMOVE_METHOD = 'mutation ($id: ID!) { removeSignInMethod(id: $id) { recoveryCodesLeft } }';
const NEW_CODES = 'mutation { createRecoveryCodes { codes } }';

const WAITS = { status: 'SECOND_STEP' };
const EXPIRED = { status: 410, body: { error: { code: 'STEP_EXPIRED' } } };

let db: TestDatabase;
let app: SignInApp;

const pool = () => db.getPool();
const newDevice = () => new PasskeyAuthenticator(APP_URL, 'localhost');

async function openPerson() {
  const email = newEmail();
  const browser = app.openBrowser();
  await signInByEmail(app, browser, email);
  return { email, browser };
}

/** Opens an emailed link in a browser of its own, and returns where that leads. */
async function openLink(email: string, returnTo?: string) {
  const browser = app.openBrowser();
  const link = await requestLink(app, browser, email, { returnTo });
  const { body } = await browser.post('/auth/email/finish', link);
  return { browser, body };
}

async function addPasskey(browser: TestBrowser, device = newDevice()) {
  const { body: options } = await browser.post('/auth/passkey/options', { add: true });
  const response = device.create(options.challenge);
  await browser.post('/auth/passkey/add', { name: 'Laptop', response });
  return device;
}

async function setUpPasskey(browser: TestBrowser, device = newDevice()) {
  const { body: options } = await browser.post('/auth/second-step/passkey/options');
  const response = device.create(options.challenge);
  return { device, answer: await browser.post('/auth/second-step/passkey/add', { response }) };
}

async function signInWith(device: PasskeyAuthenticator, browser = app.openBrowser()) {
  const { body: options } = await browser.post('/auth/passkey/options');
  await browser.post('/auth/passkey/sign-in', { response: device.get(options.challenge) });
  return browser;
}

const viewerOf = async (browser: TestBrowser) => (await browser.graphql(VIEWER)).data?.viewer;
const accountOf = async (browser: TestBrowser) =>
  (await browser.graphql(ACCOUNT)).data?.myAccount;
const kindsOf = async (browser: TestBrowser) =>
  (await accountOf(browser)).signInMethods.map(({ kind }: { kind: string }) => kind).toSorted();
const waitingIn = async (browser: TestBrowser) =>
  (await browser.request('/auth/second-step')).json();
const refusalOf = async (browser: TestBrowser, mutation: string, variables = {}) =>
  (await browser.graphql(mutation, variables)).errors?.[0].extensions?.code;

beforeAll(async () => {
  db = new TestDatabase();
  await db.connect();
  await db.ensureLatestSchema();
  app = await createSignInApp(pool(), {
    signIn: { ...signInEnv.signIn, secondStepRequiredFrom: THE_DAY },
  });
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: BEFORE });
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await deleteTestAccounts(pool());
  await db.close();
  vi.restoreAllMocks();
});

describe('before the day', () => {
  it('a login is enough, and whoever has nothing set up is told', async () => {
    const { email, browser } = await openPerson();
    expect(await viewerOf(browser)).toEqual({ email, secondStepDue: THE_DAY.toISOString() });
    expect(await accountOf(browser)).toMatchObject({
      secondStepRequiredFrom: THE_DAY.toISOString(),
    });
    expect((await openLink(email)).body.status).toBe('SIGNED_IN');
  });

  it('an app or a passkey is all that is asked for', async () => {
    const { browser: withApp } = await openPerson();
    await setUpPhone(withApp);
    expect(await viewerOf(withApp)).toMatchObject({ secondStepDue: null });

    const { browser: withPasskey, email } = await openPerson();
    await addPasskey(withPasskey);
    expect(await viewerOf(withPasskey)).toMatchObject({ secondStepDue: null });
    expect((await openLink(email)).body.status).toBe('SIGNED_IN');
  });

  it('a passkey alone can already have recovery codes, and nothing else can', async () => {
    const { browser } = await openPerson();
    expect(await refusalOf(browser, NEW_CODES)).toBe('BAD_REQUEST');
    await addPasskey(browser);
    const { data } = await browser.graphql(NEW_CODES);
    expect(data?.createRecoveryCodes.codes).toHaveLength(10);
    expect(await accountOf(browser)).toMatchObject({ recoveryCodesLeft: 10 });
  });

  it('everything can be removed, and the recovery codes go with the last of it', async () => {
    const { browser } = await openPerson();
    await addPasskey(browser);
    await setUpPhone(browser);
    expect((await browser.graphql(REMOVE_APP)).data).toEqual({
      removeAuthenticatorApp: { recoveryCodesLeft: 10 },
    });
    const { signInMethods } = await accountOf(browser);
    const { id } = signInMethods.find(({ kind }: { kind: string }) => kind === 'PASSKEY');
    expect((await browser.graphql(REMOVE_METHOD, { id })).data).toEqual({
      removeSignInMethod: { recoveryCodesLeft: 0 },
    });
  });
});

describe('from the day on', () => {
  it('ends the sessions that took one step, for good', async () => {
    const { email, browser: old } = await openPerson();
    const device = await addPasskey(old);
    const withPasskey = await signInWith(device);
    expect((await accountOf(withPasskey)).sessions).toHaveLength(2);

    theDayComes();
    expect((await accountOf(withPasskey)).sessions).toHaveLength(1);
    expect(await viewerOf(withPasskey)).toEqual({ email, secondStepDue: null });
    expect(await viewerOf(old)).toBeNull();
    // As when the day is put off.
    vi.setSystemTime(BEFORE);
    expect(await viewerOf(old)).toBeNull();
  });

  it('leaves the session that set up an app, and one that showed its code', async () => {
    const { email, browser } = await openPerson();
    const { phone } = await setUpPhone(browser);
    const { browser: other } = await openLink(email);
    await other.post('/auth/second-step', { code: phone.nextCode() });

    theDayComes();
    expect(await viewerOf(browser)).toMatchObject({ email });
    expect(await viewerOf(other)).toMatchObject({ email });
  });

  it('leaves tokens alone: a program cannot do a second step', async () => {
    const { email, browser } = await openPerson();
    await db.seedAdmin();
    const userId = await userIdOf(pool(), email);
    await pool().query(
      `INSERT INTO ${qualifyTable('business_users')} (user_id, business_id, role_id)
       VALUES ($1, $2, 'business_owner')`,
      [userId, BUSINESS_ID],
    );
    const { data } = await browser.graphql(
      'mutation { createAccessToken(input: { name: "Script" }) { token } }',
    );
    theDayComes();
    const response = await app.fetch(`${API_URL}/graphql`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${data?.createAccessToken.token}`,
      },
      body: JSON.stringify({ query: VIEWER }),
    });
    expect(await response.json()).toMatchObject({ data: { viewer: { email } } });
  });

  it('lets somebody in who sets up an app on the way', async () => {
    theDayComes();
    const email = newEmail();
    const { browser, body } = await openLink(email, '/charges');
    expect(body).toEqual(WAITS);
    expect(await viewerOf(browser)).toBeNull();
    const nothing = { email, returnTo: '/charges', app: false, passkey: false };
    expect(await waitingIn(browser)).toEqual(nothing);

    const { body: start } = await browser.post(`${SET_UP}/start`);
    expect(start.address).toContain(encodeURIComponent(email));
    const phone = new Phone(start.address);
    const add = (code: string) => browser.post(`${SET_UP}/add`, { token: start.token, code });
    expect((await add('000000')).body.error.code).toBe('CODE_WRONG');
    expect(await viewerOf(browser)).toBeNull();

    const { body: added } = await add(phone.code());
    expect(added).toEqual({
      status: 'SIGNED_IN',
      returnTo: '/charges',
      recoveryCodes: expect.any(Array),
    });
    expect(added.recoveryCodes).toHaveLength(10);
    expect([...browser.cookies.values()].map(({ name }) => name)).toEqual(['accounter_session']);
    expect(await viewerOf(browser)).toEqual({ email, secondStepDue: null });
    expect((await accountOf(browser)).recentSignIns).toEqual([
      { method: 'EMAIL', secondStep: 'AUTHENTICATOR_APP' },
    ]);
    await vi.waitFor(() => expect(app.outbox.map(({ subject }) => subject).at(-1)).toMatch(/code/));

    const { browser: next } = await openLink(email);
    expect(await waitingIn(next)).toMatchObject({ app: true });
    const { body: again } = await next.post('/auth/second-step', { code: phone.nextCode() });
    expect(again.status).toBe('SIGNED_IN');
  });

  it('lets somebody in who sets up a passkey on the way', async () => {
    theDayComes();
    const email = newEmail();
    const { browser } = await openLink(email, '/charges');
    const { device, answer } = await setUpPasskey(browser);
    expect(answer.body).toMatchObject({ status: 'SIGNED_IN', returnTo: '/charges' });
    expect(answer.body.recoveryCodes).toHaveLength(10);
    const { signInMethods, recentSignIns } = await accountOf(browser);
    expect(signInMethods).toMatchObject([
      { kind: 'EMAIL', label: email },
      { kind: 'PASSKEY', label: 'Chrome, macOS' },
    ]);
    expect(recentSignIns).toEqual([{ method: 'PASSKEY', secondStep: null }]);
    expect(await viewerOf(await signInWith(device))).toMatchObject({ email });
  });

  it.each([
    ['an app', (browser: TestBrowser) => setUpPhone(browser, SET_UP)],
    ['a passkey', (browser: TestBrowser) => setUpPasskey(browser)],
  ])('signs out a lost phone when %s is set up on the way', async (_, setUp) => {
    const { email, browser: lost } = await openPerson();
    await setUpPhone(lost);
    theDayComes();
    // An operator removed the app that was on it.
    await pool().query(
      `DELETE FROM ${qualifyTable('user_authenticator_apps')} WHERE user_id = $1`,
      [await userIdOf(pool(), email)],
    );
    expect(await viewerOf(lost)).toMatchObject({ email });

    const { browser } = await openLink(email);
    await setUp(browser);
    expect(await viewerOf(lost)).toBeNull();
    expect(await viewerOf(browser)).toMatchObject({ email });
  });

  it('asks for the passkey after a login, or for a recovery code', async () => {
    const { email, browser } = await openPerson();
    const device = await addPasskey(browser);
    const { data } = await browser.graphql(NEW_CODES);
    const [code] = data?.createRecoveryCodes.codes;

    theDayComes();
    const { browser: other, body } = await openLink(email);
    expect(body).toEqual(WAITS);
    expect(await waitingIn(other)).toMatchObject({ app: false, passkey: true });
    expect(await viewerOf(await signInWith(device, other))).toMatchObject({ email });

    const { browser: without } = await openLink(email);
    expect((await without.post('/auth/second-step', { code })).body.status).toBe('SIGNED_IN');
    expect(await accountOf(without)).toMatchObject({ recoveryCodesLeft: 9 });
  });

  it('adds a new login to an account with a passkey only after that was shown', async () => {
    const { email, browser } = await openPerson();
    const device = await addPasskey(browser);
    const { data } = await browser.graphql(NEW_CODES);
    const [code] = data?.createRecoveryCodes.codes;

    theDayComes();
    googleSays({ subject: `google-${email}`, email });
    const other = app.openBrowser();
    expect(await throughGoogle(other)).toBe('/login#second-step');
    const owner = await signInWith(device);
    expect(await kindsOf(owner)).toEqual(['EMAIL', 'PASSKEY']);

    await other.post('/auth/second-step', { code });
    expect(await kindsOf(owner)).toEqual(['EMAIL', 'GOOGLE', 'PASSKEY']);
  });

  it('lets a login alone set up nothing beside a second step that is there', async () => {
    const { email: withApp, browser: one } = await openPerson();
    await setUpPhone(one);
    const { email: withPasskey, browser: two } = await openPerson();
    await addPasskey(two);

    theDayComes();
    for (const email of [withApp, withPasskey]) {
      const { browser: thief } = await openLink(email);
      for (const path of [`${SET_UP}/start`, '/auth/second-step/passkey/options']) {
        expect(await thief.post(path), path).toMatchObject(EXPIRED);
      }
      expect(await viewerOf(thief)).toBeNull();
    }
  });

  it('takes the first of two that are set up at once', async () => {
    theDayComes();
    const email = newEmail();
    const [one, other] = [await openLink(email), await openLink(email)];
    const starts = [
      await one.browser.post(`${SET_UP}/start`),
      await other.browser.post(`${SET_UP}/start`),
    ];
    const answers = await Promise.all(
      [one, other].map(({ browser }, index) => {
        const { token, address } = starts[index].body;
        return browser.post(`${SET_UP}/add`, { token, code: new Phone(address).code() });
      }),
    );
    expect(answers.map(({ status }) => status).toSorted()).toEqual([200, 410]);
    const signedIn = [await viewerOf(one.browser), await viewerOf(other.browser)];
    expect(signedIn.filter(Boolean)).toHaveLength(1);
  });

  it('sets nothing up for a browser that did not do the login', async () => {
    theDayComes();
    const { browser } = await openLink(newEmail());
    const { body: options } = await browser.post('/auth/second-step/passkey/options');
    const { body: start } = await browser.post(`${SET_UP}/start`);

    const stranger = app.openBrowser();
    const { browser: another } = await openLink(newEmail());
    const code = new Phone(start.address).code();
    for (const other of [stranger, another]) {
      expect(await other.post(`${SET_UP}/add`, { token: start.token, code })).toMatchObject(
        EXPIRED,
      );
    }
    const response = newDevice().create(options.challenge);
    expect((await another.post('/auth/second-step/passkey/add', { response })).body).toMatchObject({
      error: { code: 'PASSKEY_FAILED' },
    });
    expect(await viewerOf(another)).toBeNull();
  });

  it('keeps the last second step', async () => {
    theDayComes();
    const { browser } = await openLink(newEmail());
    await setUpPhone(browser, SET_UP);
    expect(await refusalOf(browser, REMOVE_APP)).toBe('LAST_SECOND_STEP');
    expect((await accountOf(browser)).authenticatorApp).not.toBeNull();

    await addPasskey(browser);
    expect((await browser.graphql(REMOVE_APP)).data).toEqual({
      removeAuthenticatorApp: { recoveryCodesLeft: 10 },
    });
    const { signInMethods } = await accountOf(browser);
    const { id } = signInMethods.find(({ kind }: { kind: string }) => kind === 'PASSKEY');
    expect(await refusalOf(browser, REMOVE_METHOD, { id })).toBe('LAST_SECOND_STEP');
    expect((await accountOf(browser)).signInMethods).toHaveLength(2);
  });
});
