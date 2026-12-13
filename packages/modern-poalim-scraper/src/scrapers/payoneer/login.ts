import type { BrowserContext, Page, Request } from 'playwright';
import { PAYONEER_APP_URL, type PayoneerSession } from './api.js';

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

/**
 * The base of the web app's API gateways if `request` calls one, else `null`. The app calls
 * `https://account.payoneer.com/api-v1/gw-…` or `https://myaccount.payoneer.com/gw-…`,
 * depending on the host it runs on.
 */
export function payoneerApiBase(requestUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !/(^|\.)payoneer\.com$/.test(url.hostname)) return null;
  const match = /^(\/api-v1)?\/gw-[\w-]+\//.exec(url.pathname);
  return match ? `${url.origin}${match[1] ?? ''}` : null;
}

/**
 * Signs in and returns the session the API calls need, and the page the signed-in app runs in.
 *
 * With `credentials`, the email and password are filled in and submitted. Whatever Payoneer
 * asks next (a WhatsApp or SMS code, a "turn the picture" check, an email confirmation) is left
 * to the person at the browser window: nothing here answers it. Without `credentials` the whole
 * sign-in is theirs.
 *
 * The session is read off the first API call the signed-in app makes, in any tab of the
 * context (a verification step can open one), within `timeoutMs`. Its headers are read with
 * `allHeaders()`: `headers()` leaves out the security-related ones.
 */
export async function signIn(
  context: BrowserContext,
  page: Page,
  credentials: PayoneerCredentials | undefined,
  { timeoutMs = 15 * 60_000 }: { timeoutMs?: number } = {},
): Promise<{ session: PayoneerSession; page: Page }> {
  let onRequest: ((request: Request) => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const signedIn = new Promise<{ session: PayoneerSession; page: Page }>((resolve, reject) => {
    timer = setTimeout(() => {
      let at = 'an unknown page';
      try {
        const url = new URL(page.url());
        at = `${url.host}${url.pathname}`;
      } catch {
        // keep the default
      }
      reject(
        new PayoneerLoginError(
          'TIMEOUT',
          `Timed out after ${Math.round(timeoutMs / 60_000)} minutes waiting for the Payoneer sign-in to finish (the window is at ${at}). Complete the verification Payoneer asks for in the browser window the run opens.`,
        ),
      );
    }, timeoutMs);

    onRequest = request => {
      const apiBase = payoneerApiBase(request.url());
      if (!apiBase) return;
      void request
        .allHeaders()
        .then(headers => {
          const authorization = headers['authorization'];
          const accountId = headers['payo_entity_id'];
          if (authorization && accountId) {
            resolve({
              session: { authorization, accountId, apiBase },
              page: request.frame().page(),
            });
          }
        })
        // A request whose page went away mid-check; the next one will do.
        .catch(() => undefined);
    };
    context.on('request', onRequest);
  });

  try {
    await page.goto(PAYONEER_APP_URL, { waitUntil: 'domcontentloaded' });

    if (credentials) {
      // A browser Payoneer still remembers goes straight to the app, without a sign-in form.
      const form = await Promise.race([
        page
          .waitForSelector(USERNAME_SELECTOR, { state: 'visible', timeout: 60_000 })
          .catch(() => null),
        signedIn.then(() => null),
      ]);
      if (form) {
        await page.locator(USERNAME_SELECTOR).fill(credentials.username);
        await page.locator(PASSWORD_SELECTOR).fill(credentials.password);
        await page.locator('button[type="submit"]', { hasText: 'Sign in' }).click();
      }
    }

    return await signedIn;
  } finally {
    if (timer) clearTimeout(timer);
    if (onRequest) context.off('request', onRequest);
  }
}
