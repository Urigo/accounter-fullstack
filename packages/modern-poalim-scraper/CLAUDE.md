# modern-poalim-scraper Package

Scrapers for Israeli banks and card issuers that return the bank's raw responses, each checked
against a zod schema and returned as `{ data, isValid, errors }`. Callers start from `init()` in
`src/index.ts`. `src/test/scrape-*.ts` run one scraper against the live site (see `README.md`).

## Browser automation: Puppeteer → Playwright

The package is moving from Puppeteer to Playwright, one scraper at a time.

- **New scrapers use Playwright, through the shared browser.** `init()` owns one Playwright browser
  for every migrated scraper (see "Shared browsers in `init()`" below); `isracard` is the pattern to
  copy. `src/scrapers/otsar-hahayal/` is the exception for now: it still launches its own `chromium`
  inside `otsarHahayal()` and takes `init()`'s `headless` and `userAgent` (`ScraperBrowserSettings`,
  its third argument). The cleanup PR moves it onto the shared browser.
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
- **Migrated:** `isracard`, `amex`, `discount`, `cal`, `max` and `hapoalim` (shared browser),
  `otsar-hahayal` (own browser, see above) and `payoneer` (own browser, not an `init()` scraper).
  `isracard` and `amex` run on the same platform, so both are thin wrappers over
  `src/scrapers/isracard-platform.ts` (login, endpoints, month getters), each adding its site, error
  label, options and credentials; a platform change goes there, and `isracard.test.ts` covers it
  once.
- **Still on Puppeteer:** `leumi/` (added in Urigo/accounter-fullstack#5205), plus the helpers it
  shares: the `puppeteer-extra` browser with the stealth plugin in `src/index.ts`, and
  `src/utils/browser-util.ts`. `user-agent-override.ts` (the Puppeteer `userAgentOverride`) has no
  callers left: Amex and Isracard were its only users, and the other Puppeteer scrapers rely on the
  stealth plugin's own user-agent evasion. It stays until the cleanup PR removes it; its computation
  lives in the library-free `user-agent-params.ts`, shared with the Playwright version. `fetch.ts`
  is shared: its in-page `fetchGetWithinPage` / `fetchPostWithinPage` work with either library
  (below); the rest of it (the Poalim XSRF and mytrade helpers, used only by `hapoalim`) takes a
  Playwright `Page`.
- Don't add Puppeteer code: no new Puppeteer scraper and no new Puppeteer-only helper in
  `src/utils/`. A helper a Playwright scraper needs works with both libraries if it can (as the
  fetch helpers do), otherwise gets a Playwright version.
- Migrate one scraper per PR, and don't mix the two libraries inside one scraper.
- A migration keeps the scraper's public surface unchanged: its `init()` entry, options and returned
  `{ data, isValid, errors }` shapes, so `scraper-app` and other callers need no change. Port what
  the scraper got from the shared Puppeteer setup (stealth evasions, user-agent override). Leumi's
  "attach to a signed-in browser" mode maps to Playwright's `chromium.connectOverCDP`.
- Remove `puppeteer`, `puppeteer-extra`, `puppeteer-extra-plugin-stealth` and the Puppeteer helpers
  only after the last scraper has moved.

## Shared browsers in `init()`

`init()` launches nothing up front. Each browser starts on the first scraper call that needs it
(`lazyBrowser` in `src/index.ts`), so a run that only uses migrated scrapers never starts
Puppeteer's Chrome.

- **Launch bookkeeping.** The launch promise is memoised, so concurrent first calls share one
  launch; a failed launch is dropped, so the next call retries, and so is a launched browser that
  disconnects (crashed or killed), so the next call relaunches. `close()` closes whichever browsers
  were launched (waiting for one still launching), a failing close does not skip the other (one
  error is rethrown as is, two as an `AggregateError`), and after `close()` a scraper call rejects
  rather than launch a browser nobody would close.
- **Migrating a scraper = wiring it in `init()`.** Port it to take a Playwright `Page`, then call it
  through `withPlaywrightPage(page => scraper(page, credentials, options))`, as `isracard` does.
  That opens the page with
  `newScraperPage(sharedBrowser, { headless, userAgent }, { viewport: { width: 1024, height: 768 } })`,
  i.e. a fresh context per call, Puppeteer's viewport (`VIEWPORT`) and the user-agent handling of
  `newScraperPage`. The scraper must not call `userAgentOverride` itself or launch a browser.
- **Sibling tabs.** A scraper that needs a second tab opens it with `openScraperTab(page.context())`
  (`playwright-browser.ts`), so it shares the logged-in session (never `page.browser().newPage()`)
  and comes back with its user-agent override already sent. `context.newPage()` alone is not enough:
  the context's `page` listener overrides the tab a few milliseconds after it exists, so a tab
  navigated at once makes its first request with the headless user agent (measured). The same window
  exists for popups the site opens itself, which cannot be awaited; that is accepted (see
  `newScraperPage`). `hapoalim`'s mytrade tab uses it.
- **Context ownership.** Contexts are not tracked. A scraper's page must outlive its function (the
  getters it returns keep using it), so only `close()` ends them, by closing the browser, which
  closes every context in it. The one exception is a scraper that throws: it returns no getters, so
  `withPlaywrightPage` closes its context at once (a wrong password does not leave a logged-in
  context behind).
- **Fetch helper.** For `fetch` calls made inside the page use `fetchGetWithinPage` /
  `fetchPostWithinPage` from `src/utils/fetch.ts`. They take an `EvaluablePage` (a single-argument
  `evaluate`), which both Puppeteer's and Playwright's `Page` satisfy, so no Playwright copy exists.
  A new in-page helper must pass `evaluate` exactly one serializable argument (an object for several
  values), because that is all Playwright's `evaluate` accepts.
- **Playwright's Chromium is required.** The shared browser is
  `chromium.launch({ channel: 'chromium', ... })`, Playwright's full Chromium build, not the
  headless shell. Install it with `playwright install chromium`; the package's own Puppeteer/Chrome
  is not used for migrated scrapers.

### Anti-bot set and measured gaps

The Puppeteer scrapers rely on `puppeteer-extra-plugin-stealth` (its user-agent evasion included).
The shared Playwright browser deliberately uses a minimal set instead (`scraperLaunchOptions` in
`playwright-browser.ts`; don't port stealth evasions wholesale):

1. `channel: 'chromium'`: real Chromium in Chrome's new headless mode (also what `headless: false`
   runs, with a window). The default headless shell is easily detected (`window.chrome` missing,
   `pluginsLength` 0, `Notification.permission` `denied` against `permissions.query` `prompt`).
2. `--disable-blink-features=AutomationControlled`: without it `navigator.webdriver` is `true`
   (measured, full Chromium included).
3. `newScraperPage`'s user-agent override (`HeadlessChrome` to `Chrome`, Linux to Windows, matching
   `Sec-CH-UA*` and `userAgentData`), applied to every page, popups included.

Measured against Puppeteer + stealth + `userAgentOverride` (when Isracard still used it; Chrome 158,
headless, default `init()` settings), the two matched on: `navigator.webdriver` (`false`), `plugins`
(5) and `mimeTypes` (2), `languages` (`en-US,en`) and `Accept-Language` (`en-US,en;q=0.9`), the user
agent and `platform` (`Win32`), `userAgentData` and all `Sec-CH-UA*` headers, `window.chrome`
(`loadTimes`, `csi`, `app`; `runtime` is absent in both), `hardwareConcurrency`, `deviceMemory`,
codec support and `pdfViewerEnabled`. Playwright is better on the notification check: it is
consistent (`default` / `prompt`), whereas stealth makes `permissions.query` say `denied` while
`Notification.permission` says `default`. Residual gaps, accepted:

- **WebGL.** Stealth reports `Intel Inc.` / `Intel Iris OpenGL Engine`; Playwright reports what the
  machine really has. On a host with a GPU that is a normal ANGLE string, on a GPU-less host
  (containers, CI) it is `SwiftShader`, a known tell.
- **Window geometry in headless.** With a viewport set, Playwright emulates the metrics: `screen`
  equals the viewport (1024x768) and `outerWidth/Height` equal `innerWidth/Height`. Puppeteer's were
  `screen` 800x600 and `outer` 1024x853, also unlike a desktop, but its outer window is larger than
  the viewport, which the "outer equals inner" headless heuristic checks. Headed runs have a real
  window (`outer` larger than `inner`).
- **Client hints with a configured `userAgent`.** The override sets no `fullVersionList`, so the
  `Sec-CH-UA-Full-Version-List` header carries the real build (for example Chromium `158.0.x`) while
  the user agent says another major. The Puppeteer path sent it empty. Does not apply with the
  default settings, where the two agree (`scraper-app` passes no `userAgent`). Fixing it means
  adding `fullVersionList` in `buildUserAgentOverride`, which also changes the Puppeteer scrapers.

Everything above was measured with a throwaway page against local Chrome only; whether a bank's bot
protection (Isracard's, Akamai) treats the two differently has to be checked by running the live
scraper, headed and headless.

## Verify

```bash
yarn workspace @accounter/modern-poalim-scraper build
yarn vitest run --project unit packages/modern-poalim-scraper
```

After changing a scraper, also run it against the live site with its `test:<bank>` script (needs
real credentials in this package's `.env`; a person has to run it).
