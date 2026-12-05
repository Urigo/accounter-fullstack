# modern-poalim-scraper Package

Scrapers for Israeli banks and card issuers that return the bank's raw responses, each checked
against a zod schema and returned as `{ data, isValid, errors }`. Callers start from `init()` in
`src/index.ts`. `src/test/scrape-*.ts` run one scraper against the live site (see `README.md`).

## Browser automation: Puppeteer → Playwright

The package is moving from Puppeteer to Playwright, one scraper at a time.

- **New scrapers use Playwright.** Follow `src/scrapers/otsar-hahayal/`: it launches its own
  `chromium` browser inside `otsarHahayal()` and does not use the shared Puppeteer browser that
  `init()` creates, but it takes `init()`'s `headless` and `userAgent` (`ScraperBrowserSettings`,
  passed as its third argument). Until `init()` owns a Playwright browser, new Playwright scrapers
  take `init()`'s `ScraperBrowserSettings` the same way.
- **Open Playwright pages with the shared helper.**
  `newScraperPage(browser, settings, extraContextOptions)` in `src/utils/playwright-browser.ts`
  takes an already-launched `Browser` (it never launches or closes one) and returns
  `{ context, page }`; the caller owns the context. It owns the user agent: the context gets
  `settings.userAgent` (in its rewritten form, see `ScraperBrowserSettings`), and every page of the
  context, popups included, gets the user-agent override (`playwrightUserAgentOverride`, the
  Playwright version of `user-agent-override.ts`). Don't create the context or call the override by
  hand, with one exception: attaching to an existing browser's default context (Leumi's
  `connectOverCDP` mode) has no new context to open, so call `playwrightUserAgentOverride` directly
  on its page.
- **Viewport parity.** Puppeteer's `newPage()` in `browser-util.ts` sets a 1024x768 viewport. A
  scraper that migrates passes `extraContextOptions: { viewport: { width: 1024, height: 768 } }` so
  its pages keep that size. It is not the helper's default: Otsar Hahayal keeps Playwright's.
- **Still on Puppeteer:** `hapoalim`, `isracard`, `amex`, `cal`, `discount`, `max` and `leumi/`
  (added in Urigo/accounter-fullstack#5205), plus the helpers they share: the `puppeteer-extra`
  browser with the stealth plugin in `src/index.ts`, and `src/utils/browser-util.ts`, `fetch.ts` and
  `user-agent-override.ts` (its computation lives in the library-free `user-agent-params.ts`, shared
  with the Playwright version).
- Don't add Puppeteer code: no new Puppeteer scraper and no new Puppeteer-only helper in
  `src/utils/`. A helper a Playwright scraper needs gets a Playwright version.
- Migrate one scraper per PR, and don't mix the two libraries inside one scraper.
- A migration keeps the scraper's public surface unchanged: its `init()` entry, options and returned
  `{ data, isValid, errors }` shapes, so `scraper-app` and other callers need no change. Port what
  the scraper got from the shared Puppeteer setup (stealth evasions, user-agent override). Leumi's
  "attach to a signed-in browser" mode maps to Playwright's `chromium.connectOverCDP`.
- Remove `puppeteer`, `puppeteer-extra`, `puppeteer-extra-plugin-stealth` and the Puppeteer helpers
  only after the last scraper has moved.

## Verify

```bash
yarn workspace @accounter/modern-poalim-scraper build
yarn vitest run --project unit packages/modern-poalim-scraper
```

After changing a scraper, also run it against the live site with its `test:<bank>` script (needs
real credentials in this package's `.env`; a person has to run it).
