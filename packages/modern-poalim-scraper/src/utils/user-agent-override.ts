import type { Page } from 'puppeteer';
import { buildUserAgentOverride } from './user-agent-params.js';

/**
 * Makes a Puppeteer page look like a regular desktop Chrome (see `buildUserAgentOverride`).
 * Playwright pages use `playwrightUserAgentOverride` in `playwright-browser.ts`.
 *
 * No scraper calls this any more (the stealth plugin covers the Puppeteer ones); it is removed in
 * the cleanup PR.
 *
 * Never throws: on failure it warns and the page keeps the browser's own user agent.
 */
export async function userAgentOverride(page: Page) {
  try {
    const browser = page.browser();
    const [userAgent, version] = await Promise.all([browser.userAgent(), browser.version()]);
    // Public API, unlike the `page._client` this used to read. The session must stay attached: the
    // override is tied to it and is dropped on detach. It goes away with the page.
    const client = await page.createCDPSession();
    await client.send('Network.setUserAgentOverride', buildUserAgentOverride(userAgent, version));
  } catch (error) {
    console.warn('Failed to set user agent override:', error);
  }
}
