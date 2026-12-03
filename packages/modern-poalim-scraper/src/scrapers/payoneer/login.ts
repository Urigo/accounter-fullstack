import type { Page, Request } from 'playwright';
import { PAYONEER_API_ORIGIN, PAYONEER_APP_URL, type PayoneerSession } from './api.js';

const USERNAME_SELECTOR = 'input[name="Username"]';
const PASSWORD_SELECTOR = 'input[name="Password"]';

export type PayoneerCredentials = {
  /** The sign-in email. */
  username: string;
  password: string;
};

export class PayoneerLoginError extends Error {
  constructor(
    readonly reason: 'TIMEOUT' | 'NO_SESSION',
    message: string,
  ) {
    super(message);
    this.name = 'PayoneerLoginError';
  }
}

/** A web-app API call, made by the signed-in app, that carries the session's credential. */
function isSignedInApiCall(request: Request): boolean {
  if (!request.url().startsWith(`${PAYONEER_API_ORIGIN}/api-v1/gw-`)) return false;
  const headers = request.headers();
  return !!headers['authorization'] && !!headers['payo_entity_id'];
}

/**
 * Signs in and returns the session the API calls need.
 *
 * With `credentials`, the email and password are filled in and submitted. Whatever Payoneer
 * asks next (a verification code, a device check) is left to the person at the browser
 * window: nothing here answers it. Without `credentials` the whole sign-in is theirs. Either
 * way the session is read off the first API call the signed-in app makes, within `timeoutMs`.
 */
export async function signIn(
  page: Page,
  credentials: PayoneerCredentials | undefined,
  { timeoutMs = 5 * 60_000 }: { timeoutMs?: number } = {},
): Promise<PayoneerSession> {
  const signedIn = page.waitForRequest(isSignedInApiCall, { timeout: timeoutMs });
  // Reported below; keep the rejection from surfacing as unhandled meanwhile.
  signedIn.catch(() => undefined);

  await page.goto(PAYONEER_APP_URL, { waitUntil: 'domcontentloaded' });

  if (credentials) {
    // An already signed-in browser goes straight to the app, without a sign-in form.
    const form = await page
      .waitForSelector(USERNAME_SELECTOR, { state: 'visible', timeout: 60_000 })
      .catch(() => null);
    if (form) {
      await page.locator(USERNAME_SELECTOR).fill(credentials.username);
      await page.locator(PASSWORD_SELECTOR).fill(credentials.password);
      await page.locator('button[type="submit"]', { hasText: 'Sign in' }).click();
    }
  }

  let request: Request;
  try {
    request = await signedIn;
  } catch {
    throw new PayoneerLoginError(
      'TIMEOUT',
      'Timed out waiting for the Payoneer sign-in to finish. Complete any verification Payoneer asks for in the browser window it opens.',
    );
  }

  const headers = await request.allHeaders();
  const authorization = headers['authorization'];
  const accountId = headers['payo_entity_id'];
  if (!authorization || !accountId) {
    throw new PayoneerLoginError(
      'NO_SESSION',
      'Signed in, but the Payoneer app did not send the credential its API needs',
    );
  }
  return { authorization, accountId };
}
