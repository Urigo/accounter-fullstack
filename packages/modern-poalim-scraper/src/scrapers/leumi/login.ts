import type { Page } from 'playwright';
import { sleep } from '../../utils/sleep.js';
import {
  captureSessionId,
  firstMatch,
  LEUMI_BASE_URL,
  LEUMI_HOME_URL,
  waitForNetworkQuiet,
} from './broker.js';

const LOGIN_URL = `${LEUMI_BASE_URL}/authenticate/logon`;
const USERNAME_SELECTOR = 'input[placeholder="שם משתמש"]';
const PASSWORD_SELECTOR = 'input[placeholder="סיסמה"]';
const SUBMIT_SELECTOR = 'button[type="submit"]';
const CHANGE_PASSWORD_SELECTOR = 'form input[name="newPwd"]';
/**
 * The sign-in page's cookie-consent banner (new in December 2026) lays an overlay over the whole
 * page, which takes every click until the banner is closed. Its close button removes both.
 */
const COOKIES_OVERLAY_SELECTOR = '.app-cookies-overlay';
const CLOSE_COOKIES_SELECTOR = 'button.app-close-cookies-btn';
/** The bank words the rejection more than one way. */
const INVALID_CREDENTIALS_TEXTS = [
  'אחד או יותר מפרטי ההזדהות שמסרת שגויים',
  'אחד או יותר מפרטי ההזדהות שהוקלדו שגויים',
];
const BLOCKED_TEXT = 'המנוי חסום';

/** How long the sign-in form may take to show up. */
const FORM_TIMEOUT_MS = 60_000;
/** How long one step on the form (a click, a key press, reading a field) may take. */
const STEP_TIMEOUT_MS = 30_000;

/** The site this scraper reads: the single-page app at `/eBanking/SO/SPA.aspx`. */
const LEGACY_SITE = /\/eBanking\/SO\/SPA\.aspx/i;
/**
 * Leumi is moving accounts (business ones first) to a separate site with a different API.
 * This scraper does not read it; landing there is reported instead of timing out.
 */
const DIGITALFRONT_SITE = /\/staticcontent\/digitalfront\//i;

export type LeumiCredentials = {
  username: string;
  password: string;
};

export class LeumiLoginError extends Error {
  constructor(
    readonly reason:
      | 'INVALID_CREDENTIALS'
      | 'ACCOUNT_BLOCKED'
      | 'CHANGE_PASSWORD_REQUIRED'
      | 'UNSUPPORTED_SITE'
      | 'FORM_NOT_READY'
      | 'TIMEOUT',
    message: string,
  ) {
    super(message);
    this.name = 'LeumiLoginError';
  }
}

type LoginOutcome = 'signed-in' | 'digitalfront' | 'invalid' | 'blocked' | 'change-password';

/**
 * Signs in and returns the session ID the site's API calls need.
 *
 * Without `credentials` the sign-in page is opened and left for a person to fill in
 * (`manualLoginTimeoutMs`); the scraper carries on once the account home page loads.
 */
export async function login(
  page: Page,
  credentials: LeumiCredentials | undefined,
  { manualLoginTimeoutMs = 5 * 60_000 }: { manualLoginTimeoutMs?: number } = {},
): Promise<string> {
  return captureSessionId(
    page,
    async () => {
      await closeCookieBannerWhenItBlocks(page);
      await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' });
      await firstMatch(page, USERNAME_SELECTOR).waitFor({
        state: 'visible',
        timeout: FORM_TIMEOUT_MS,
      });
      await firstMatch(page, PASSWORD_SELECTOR).waitFor({
        state: 'visible',
        timeout: FORM_TIMEOUT_MS,
      });

      if (credentials) {
        // The inputs are in the DOM before the app has finished loading. Typing then loses
        // keystrokes (a re-render resets the field or takes the focus), and the bank
        // rejects the cut-short username.
        await waitForPageToSettle(page);
        await typeInto(page, USERNAME_SELECTOR, credentials.username, 'username');
        await typeInto(page, PASSWORD_SELECTOR, credentials.password, 'password');
        // A late re-render can still clear a field that was right a moment ago. A failed
        // sign-in counts towards the bank's lock-out, so submit only what was meant.
        if (
          !(await hasValue(page, USERNAME_SELECTOR, credentials.username)) ||
          !(await hasValue(page, PASSWORD_SELECTOR, credentials.password))
        ) {
          throw new LeumiLoginError(
            'FORM_NOT_READY',
            'The Leumi sign-in form changed after it was filled in; nothing was submitted',
          );
        }
        await firstMatch(page, SUBMIT_SELECTOR).click({ timeout: STEP_TIMEOUT_MS });
      }

      const outcome = await waitForOutcome(page, credentials ? 90_000 : manualLoginTimeoutMs);
      switch (outcome) {
        case 'signed-in':
          return;
        case 'invalid':
          throw new LeumiLoginError(
            'INVALID_CREDENTIALS',
            'Leumi rejected the username or password',
          );
        case 'blocked':
          throw new LeumiLoginError('ACCOUNT_BLOCKED', 'Leumi reports this user as blocked');
        case 'change-password':
          throw new LeumiLoginError(
            'CHANGE_PASSWORD_REQUIRED',
            'Leumi requires a new password; set one on the site and try again',
          );
        case 'digitalfront':
          throw new LeumiLoginError(
            'UNSUPPORTED_SITE',
            'This account opens in Leumi\'s new "digitalfront" site, which this scraper does not read yet',
          );
      }
    },
    (credentials ? 90_000 : manualLoginTimeoutMs) + 120_000,
  );
}

/**
 * For a page that is already signed in (a session someone opened by hand): reloads the
 * account home page and reads the session ID off its first API call.
 */
export async function attachToSignedInPage(page: Page): Promise<string> {
  return captureSessionId(page, async () => {
    await page.goto(LEUMI_HOME_URL, { waitUntil: 'domcontentloaded' });
    // A hash-only navigation does not reload; force one so the app boots and calls the API.
    await page.reload({ waitUntil: 'domcontentloaded' });
    if (!LEGACY_SITE.test(page.url())) {
      throw new LeumiLoginError('TIMEOUT', `Not signed in to Leumi (landed on ${page.url()})`);
    }
  });
}

/**
 * Closes the cookie-consent banner whenever its overlay is in the way. Playwright checks for the
 * overlay before each action on the page, runs this handler if it is showing, and waits for it to
 * go before carrying on, so a banner that shows up late is handled too.
 */
async function closeCookieBannerWhenItBlocks(page: Page): Promise<void> {
  await page.addLocatorHandler(page.locator(COOKIES_OVERLAY_SELECTOR), async () => {
    await firstMatch(page, CLOSE_COOKIES_SELECTOR).click({ timeout: STEP_TIMEOUT_MS });
  });
}

/**
 * Gives the sign-in page a moment to finish loading: a short quiet spell on the network,
 * capped at a few seconds. The page keeps background requests going (its device check,
 * analytics), so the cap is usually what ends the wait; `typeInto` catches what is left.
 */
async function waitForPageToSettle(page: Page): Promise<void> {
  await waitForNetworkQuiet(page, 3000);
}

async function hasValue(page: Page, selector: string, value: string): Promise<boolean> {
  const current = await firstMatch(page, selector).evaluate(
    el => (el as HTMLInputElement).value,
    undefined,
    { timeout: STEP_TIMEOUT_MS },
  );
  return current === value;
}

/**
 * Types `value` into the field and reads it back, retrying when keystrokes were lost.
 * The form is a React app: it only registers real key events, so the field is typed into
 * rather than assigned, and cleared with a key press too.
 */
async function typeInto(
  page: Page,
  selector: string,
  value: string,
  field: 'username' | 'password',
): Promise<void> {
  const attempts = 3;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const input = firstMatch(page, selector);
    await input.click({ timeout: STEP_TIMEOUT_MS });
    await input.evaluate(el => (el as HTMLInputElement).select(), undefined, {
      timeout: STEP_TIMEOUT_MS,
    });
    await input.press('Backspace', { timeout: STEP_TIMEOUT_MS });
    // Real key events, one per character, 40 ms apart (`fill` would only set the value).
    await input.pressSequentially(value, { delay: 40, timeout: STEP_TIMEOUT_MS });
    // Let a re-render that the typing set off land before reading the field back.
    await sleep(150);
    if (await hasValue(page, selector, value)) return;
    await sleep(500);
  }
  // The values themselves are never put in the message.
  throw new LeumiLoginError(
    'FORM_NOT_READY',
    `The Leumi sign-in form did not keep the ${field} after ${attempts} tries; nothing was submitted`,
  );
}

async function waitForOutcome(page: Page, timeoutMs: number): Promise<LoginOutcome> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const url = page.url();
    if (LEGACY_SITE.test(url)) return 'signed-in';
    if (DIGITALFRONT_SITE.test(url)) return 'digitalfront';

    const seen = await page
      .evaluate(
        ({
          changePasswordSelector,
          invalidTexts,
          blockedText,
        }): 'change-password' | 'invalid' | 'blocked' | null => {
          if (document.querySelector(changePasswordSelector)) return 'change-password';
          const text = document.body?.innerText ?? '';
          if (invalidTexts.some(invalidText => text.includes(invalidText))) return 'invalid';
          if (text.includes(blockedText)) return 'blocked';
          return null;
        },
        {
          changePasswordSelector: CHANGE_PASSWORD_SELECTOR,
          invalidTexts: INVALID_CREDENTIALS_TEXTS,
          blockedText: BLOCKED_TEXT,
        },
      )
      .catch((error: unknown) => {
        // A closed page never answers again: fail now rather than poll until the timeout.
        if (page.isClosed()) throw error;
        // The page navigates mid-check while signing in; look again on the next round.
        return null;
      });
    if (seen) return seen;

    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new LeumiLoginError('TIMEOUT', 'Timed out waiting for the Leumi sign-in to finish');
}
