import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { totpCode, totpStepAt } from '../../server/src/auth/totp.js';
import { MEMBERS } from './data.js';
import {
  E2E_USER_ID,
  e2eDatabase,
  GRAPHQL_URL,
  SERVER_LOG,
  SERVER_URL,
  SESSION_CLIENT_URL,
} from './env.js';
import { isOperation, onBlocked } from './helpers.js';

/**
 * Signing in, from the email the server sends to the page the person wanted. The other tests run in
 * a build of their own, under dev auth.
 */

test.use({ baseURL: SESSION_CLIENT_URL });

let blocked: string[];

test.beforeEach(({ context }) => {
  blocked = [];
  context.on('page', page => onBlocked(page, message => blocked.push(message)));
});

test.afterEach(() => {
  expect(blocked, 'the security headers block something the pages need').toEqual([]);
});

/** The links the server has emailed to an address, oldest first. */
async function linksEmailedTo(address: string): Promise<string[]> {
  const log = await readFile(SERVER_LOG, 'utf8');
  return log
    .split(/^--- Email to /m)
    .filter(email => email.startsWith(`${address}: `))
    .map(email => /https?:\/\/\S+/.exec(email)![0]);
}

/** Asks for a link on the sign-in screen, and returns the one that arrives. */
async function requestLink(page: Page, address: string): Promise<string> {
  const { length } = await linksEmailedTo(address);
  await page.getByLabel('Email address').fill(address);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect.poll(() => linksEmailedTo(address)).toHaveLength(length + 1);
  return (await linksEmailedTo(address))[length]!;
}

/** Signs in from the sign-in screen that `page` shows, in the same tab. */
async function signInByEmail(page: Page, address: string): Promise<void> {
  await page.goto(await requestLink(page, address));
  await page.getByRole('button', { name: 'Sign in' }).click();
}

const sessionCookies = async (context: BrowserContext) =>
  (await context.cookies(SERVER_URL)).filter(({ name }) => name.includes('session'));

test('an emailed link signs in, once, to the page the person wanted', async ({ page, context }) => {
  await page.goto('/tags');
  await expect(page).toHaveURL('/login');
  const link = await requestLink(page, MEMBERS.link);

  // Opening the link does nothing yet: mail scanners open links too.
  const fromEmail = await context.newPage();
  await fromEmail.goto(link);
  await expect(fromEmail.getByText(MEMBERS.link)).toBeVisible();
  await expect(fromEmail).toHaveURL('/sign-in/email');
  expect(await sessionCookies(context)).toEqual([]);

  await fromEmail.getByRole('button', { name: 'Sign in' }).click();
  await expect(fromEmail).toHaveURL('/tags');
  await expect(fromEmail.getByRole('button', { name: 'Create Tag' })).toBeVisible();
  // The tab that waited on the sign-in screen goes on by itself.
  await expect(page).toHaveURL('/tags');

  // No script can read what signs the person in.
  const [cookie] = await sessionCookies(context);
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax' });
  const readable = await page.evaluate(() =>
    JSON.stringify([document.cookie, { ...localStorage }, { ...sessionStorage }]),
  );
  expect(readable).not.toContain(cookie!.value);

  const again = await context.newPage();
  await again.goto(link);
  await again.getByRole('button', { name: 'Sign in' }).click();
  await expect(again.getByText('This link was already used or has expired.')).toBeVisible();
});

test('a passkey added to the account signs in to it', async ({ page, context }) => {
  // Chrome's own test device: it holds passkeys and confirms every question.
  const devtools = await context.newCDPSession(page);
  await devtools.send('WebAuthn.enable');
  await devtools.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });

  await page.goto('/account');
  await signInByEmail(page, MEMBERS.passkey);
  await expect(page).toHaveURL('/account');
  await page.getByRole('button', { name: 'Add a passkey' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Test device');
  await page.getByRole('dialog').getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Test device' })).toContainText(
    'Never used',
  );

  await signOut(page);
  await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
  await expect(page).toHaveURL('/charges');
  await page.goto('/account');
  await expect(page.getByRole('listitem').filter({ hasText: 'Test device' })).toContainText(
    'Last used',
  );
});

/** What an authenticator app that was given `key` shows, `ahead` codes from now. */
function codeOf(key: string, ahead = 0): string {
  const bits = Array.from(key, character =>
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(character).toString(2).padStart(5, '0'),
  ).join('');
  const secret = Uint8Array.from(bits.match(/.{8}/g)!, byte => Number.parseInt(byte, 2));
  return totpCode(secret, totpStepAt(Date.now()) + ahead);
}

test('an authenticator app makes signing in take a code too', async ({ page, context }) => {
  await page.goto('/account');
  await signInByEmail(page, MEMBERS.secondStep);
  await page.getByRole('button', { name: 'Set up an authenticator app' }).click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('img', { name: 'QR code for your authenticator app' }),
  ).toBeVisible();
  const key = await dialog.getByLabel('Key for the app').inputValue();
  const firstCode = codeOf(key);
  await dialog.getByLabel('Code from the app').fill(firstCode);
  await dialog.getByRole('button', { name: 'Turn on' }).click();
  const recoveryCodes = dialog.getByRole('list', { name: 'Recovery codes' }).getByRole('listitem');
  await expect(recoveryCodes).toHaveCount(10);
  const [recoveryCode] = await recoveryCodes.allTextContents();
  await dialog.getByRole('button', { name: 'I kept them' }).click();
  const left = page.getByRole('listitem').filter({ hasText: 'Recovery codes' });
  await expect(left).toContainText('10 codes left');

  await signOut(page);
  await page.goto('/account');
  await signInByEmail(page, MEMBERS.secondStep);
  await expect(page).toHaveURL('/login#second-step');
  expect(await sessionCookies(context)).toEqual([]);
  const signIn = page.getByRole('button', { name: 'Sign in', exact: true });
  // Each code works once, and this one has set the app up.
  await page.getByLabel('Code from the app').fill(firstCode);
  await signIn.click();
  await expect(page.getByText('This code is wrong, or it was used before.')).toBeVisible();
  // The clock of a phone may be a little ahead.
  await page.getByLabel('Code from the app').fill(codeOf(key, 1));
  await signIn.click();
  await expect(page).toHaveURL('/account');

  // Without the phone.
  await signOut(page);
  await page.goto('/account');
  await signInByEmail(page, MEMBERS.secondStep);
  await page.getByRole('button', { name: 'Use a recovery code' }).click();
  await page.getByLabel('Recovery code').fill(recoveryCode!.toLowerCase());
  await signIn.click();
  await expect(left).toContainText('9 codes left');
});

async function signOut(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'User menu' }).click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(page).toHaveURL('/login');
}

test('signing out ends the session, in every tab and at the server', async ({ page, context }) => {
  await page.goto('/tags');
  await signInByEmail(page, MEMBERS.tabs);
  await expect(page).toHaveURL('/tags');
  const other = await context.newPage();
  await other.goto('/businesses');
  await expect(other).toHaveURL('/businesses');
  const cookies = await sessionCookies(context);

  // On a phone, whose header has the least room for the menu.
  await page.setViewportSize({ width: 390, height: 800 });
  await signOut(page);

  await expect(other).toHaveURL('/login');
  await other.goto('/businesses');
  await expect(other).toHaveURL('/login');

  // A copy of the cookie is of no use to anyone either.
  await context.addCookies(cookies);
  const answer = await context.request.post(GRAPHQL_URL, {
    headers: { origin: SESSION_CLIENT_URL },
    data: { query: '{ viewer { email } }' },
  });
  expect(await answer.json()).toEqual({ data: { viewer: null } });
});

test('a session that ends keeps the page, until its person has signed in again', async ({
  page,
  context,
}) => {
  await page.goto('/tags');
  await signInByEmail(page, MEMBERS.expiry);
  await page.getByRole('button', { name: 'Create Tag' }).click();
  const name = page.getByRole('dialog').getByRole('textbox').first();
  await name.fill('Typed before the session ended');

  // It ends as the save is sent. Were it to end before that, one of the header's own reads could find
  // out first, and the question would cover the button.
  let ended = false;
  await page.route('**/graphql**', async route => {
    if (!ended && isOperation(route.request(), 'UseAddTagMutation')) {
      ended = true;
      await endSessionsOf(MEMBERS.expiry);
    }
    await route.continue();
  });
  await page.getByRole('dialog').getByRole('button', { name: 'Create Tag' }).click();
  const question = page.getByRole('dialog', { name: 'Session expired' });
  await expect(question).toBeVisible();

  const opened = context.waitForEvent('page');
  await question.getByRole('button', { name: 'Sign in' }).click();
  const signInTab = await opened;
  await signInByEmail(signInTab, MEMBERS.expiry);

  // The tab that signed in closes, and the save goes through as if nothing had happened.
  await expect(question).toBeHidden();
  await expect.poll(() => signInTab.isClosed()).toBe(true);
  await expect(page.getByText('Typed before the session ended', { exact: true })).toBeVisible();
  await expect(page).toHaveURL('/tags');
});

/** Ends a person's sessions at the server, as a week without use does. */
async function endSessionsOf(address: string): Promise<void> {
  const client = new pg.Client({ ...e2eDatabase, ssl: false });
  await client.connect();
  try {
    await client.query(
      `UPDATE accounter_schema.user_sessions s SET expires_at = NOW()
       FROM accounter_schema.user_accounts a WHERE a.id = s.user_id AND a.email = $1`,
      [address],
    );
  } finally {
    await client.end();
  }
}

test('somebody invited signs in for the first time, and joins', async ({ page, request }) => {
  const address = `invited-${randomBytes(4).toString('hex')}@e2e.example`;
  const invitation = await request.post(GRAPHQL_URL, {
    headers: { 'x-dev-auth': E2E_USER_ID },
    data: {
      query: `mutation ($email: String!) {
        createInvitation(email: $email, roleId: "business_owner") { emailSent }
      }`,
      variables: { email: address },
    },
  });
  expect(await invitation.json()).toEqual({ data: { createInvitation: { emailSent: true } } });
  const [link] = await linksEmailedTo(address);

  await page.goto(link!);
  await page.getByRole('button', { name: 'Login / Create Account' }).click();
  await signInByEmail(page, address);
  await expect(page).toHaveURL(link!);
  await page.getByRole('button', { name: 'Accept Invitation' }).click();

  await expect(page).toHaveURL('/charges');
});

test('an AI assistant is let in, and disconnected again', async ({ page, context, request }) => {
  const redirectUri = 'https://assistant.example/callback';
  const registered = await request.post(`${SERVER_URL}/oauth/register`, {
    data: { client_name: 'Helpful assistant', redirect_uris: [redirectUri] },
  });
  const { client_id: clientId } = await registered.json();
  const verifier = randomBytes(32).toString('base64url');

  // It sends the person to the server, which has them sign in and asks them.
  await page.goto(
    `${SERVER_URL}/oauth/authorize?${new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      state: 'the-state',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
    })}`,
  );
  await signInByEmail(page, MEMBERS.assistant);
  await expect(
    page.getByRole('heading', { name: 'assistant.example wants to work in your books' }),
  ).toBeVisible();
  await expect(page.getByText(MEMBERS.assistant)).toBeVisible();
  await page.getByText('Only read').click();
  // Nothing answers at the assistant's address: what the browser takes there is enough.
  const sentBack = page.waitForRequest(sent => sent.url().startsWith(redirectUri));
  await page.getByRole('button', { name: 'Allow', exact: true }).click();

  // With that it gets a token for what the person allowed, and no more.
  const { searchParams } = new URL((await sentBack).url());
  expect(searchParams.get('state')).toBe('the-state');
  const tokens = await request.post(`${SERVER_URL}/oauth/token`, {
    form: {
      grant_type: 'authorization_code',
      client_id: clientId,
      redirect_uri: redirectUri,
      code: searchParams.get('code')!,
      code_verifier: verifier,
    },
  });
  expect(await tokens.json()).toMatchObject({ scope: 'accounter:read', token_type: 'Bearer' });

  const account = await context.newPage();
  await account.goto('/account');
  const app = account.getByRole('listitem').filter({ hasText: 'assistant.example' });
  await expect(app).toContainText('Helpful assistant');
  await expect(app).toContainText('Only read');
  await app.getByRole('button', { name: 'Disconnect' }).click();
  await account.getByRole('dialog').getByRole('button', { name: 'Disconnect' }).click();
  await expect(account.getByText('No app is connected.')).toBeVisible();
});

test('the pages for visitors run nothing the headers do not allow', async ({ page }) => {
  for (const address of ['/', '/en', '/pcn874', '/login', '/sign-in/email']) {
    const response = await page.goto(address);
    expect(response!.headers()['content-security-policy'], address).toContain("script-src 'self'");
    await expect(page.locator('#root')).not.toBeEmpty();
  }

  // Hebrew comes in a script of its own.
  await page.evaluate(() => localStorage.setItem('accounter-lang', 'he'));
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'התחברות' })).toBeVisible();
});
