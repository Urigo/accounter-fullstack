---
'@accounter/modern-poalim-scraper': minor
---

Puppeteer is gone: the `puppeteer`, `puppeteer-extra` and `puppeteer-extra-plugin-stealth`
dependencies and the Puppeteer helpers are removed, and every scraper, Otsar Hahayal included, now
runs on `init()`'s shared Playwright browser (`playwright install chromium` is the only browser
install needed). Nothing exported from the package entry point was removed or changed.

- Otsar Hahayal opens its own context on the shared browser instead of launching a browser. The
  result of `init().otsarHahayal()` has the same shape; its `close()` and its 5-minute safety timer
  now close that scraper's context only, and `init().close()` still closes the browser. The
  deprecated `headless` option of `otsarHahayal` is now ignored with a warning: set `headless` on
  `init()`.
  Its browser fingerprint changes with this: it used to run in its own headless-shell launch,
  without `--disable-blink-features=AutomationControlled`; it now runs in the shared
  `channel: 'chromium'` browser (new headless, or headed) with the minimal anti-bot set, so the
  site sees a different fingerprint.
- The client hints sent with an overridden user agent now include a `fullVersionList` that matches
  the brands and version, so `Sec-CH-UA-Full-Version-List` no longer reveals the real browser build
  next to a configured user agent. When no `userAgent` is passed to `init()`, the browser's default
  user agent is synthesized from its version and the platform (nothing is probed), and every page
  of the context, including a popup the site opens itself, sends it from its first request instead
  of `HeadlessChrome`.
- `init().close()` can be retried: when closing the browser fails, a second call closes it again
  instead of doing nothing.
- `waitUntil` clears its timeout timer when it succeeds and stops polling after a timeout or a
  failed poll, and rejects with the poll's own error rather than `undefined`.
