# modern-poalim-scraper Package

Scrapers for Israeli banks and card issuers that return the bank's raw responses, each checked
against a zod schema and returned as `{ data, isValid, errors }`. Callers start from `init()` in
`src/index.ts`. `src/test/scrape-*.ts` run one scraper against the live site (see `README.md`).

## Browser automation: Playwright

Every scraper runs on Playwright's Chromium, through one browser that `init()` owns and shares (see
"Shared browsers in `init()`" below). There is no other browser library in this package.

- **Scrapers take a Playwright `Page`.** `isracard` is the pattern to copy: the scraper function
  takes the page `init()` opened for it, plus credentials and options, and never launches or closes
  a browser. `isracard` and `amex` run on the same platform, so both are thin wrappers over
  `src/scrapers/isracard-platform.ts` (login, endpoints, month getters), each adding its site, error
  label, options and credentials; a platform change goes there, and `isracard.test.ts` covers it
  once. `payoneer` is the exception: it is not an `init()` scraper and launches its own browser
  (headed unless told otherwise, with an optional persistent profile), so calling it does not start
  the shared one.
- **Open pages with the shared helper.** `newScraperPage(browser, settings, extraContextOptions)` in
  `src/utils/playwright-browser.ts` takes an already-launched `Browser` (it never launches or closes
  one) and returns `{ context, page }`; the caller owns the context. It owns the user agent (see
  "User agent and client hints" below), so don't create the context or call
  `playwrightUserAgentOverride` by hand, with one exception: attaching to an existing browser's
  default context (Leumi's `connectOverCDP` mode in `src/test/scrape-leumi.ts`) has no new context
  to open, and applies **no user-agent override at all**. That browser is a person's own Chrome,
  with a session already signed in under its own fingerprint; rewriting its user agent or client
  hints mid-session would create a mismatch that the bank's device check could flag. Release it with
  `browser.close()`, which for a `connectOverCDP` browser only drops the connection (the person's
  browser and tabs stay open).
- **Context options.** `newScraperPage` accepts downloads and always sets the context `userAgent`
  (the configured one or the synthesized default, see "Which user agent"), and nothing else, so
  Playwright's defaults (viewport 1280x720, locale) stay. `init()` passes
  `{ viewport: { width: 1024, height: 768 } }` for every scraper (the size the scrapers have always
  had; `VIEWPORT` in `src/index.ts`), except Otsar Hahayal, which keeps Playwright's default
  viewport and passes only `{ acceptDownloads: true }` (its foreign-transactions export is a
  download); the user agent is added by `newScraperPage` either way.
- **A scraper's public surface is stable.** Its `init()` entry, options and returned
  `{ data, isValid, errors }` shapes are what `scraper-app` and other callers depend on; change them
  only deliberately, with a changeset.

## Shared browsers in `init()`

`init()` launches nothing up front. The one Playwright browser starts on the first scraper call that
needs it (`lazyBrowser` in `src/index.ts`), and every `init()` scraper shares it, Otsar Hahayal
included.

- **Launch bookkeeping.** The launch promise is memoised, so concurrent first calls share one
  launch; a failed launch is dropped, so the next call retries, and so is a launched browser that
  disconnects (crashed or killed), so the next call relaunches. `close()` closes the browser if one
  was launched (waiting for a launch still in flight). After `close()` a scraper call rejects rather
  than launch a browser nobody would close. A `close()` that fails rejects with its error and keeps
  the browser, so calling `close()` again retries it.
- **Adding a scraper = wiring it in `init()`.** Write it to take a Playwright `Page`, then call it
  through `withPlaywrightPage(page => scraper(page, credentials, options))`, as `isracard` does.
  That opens the page with
  `newScraperPage(sharedBrowser, { headless, userAgent }, { viewport: { width: 1024, height: 768 } })`,
  i.e. a fresh context per call. `withPlaywrightPage` takes the context options as an optional
  second argument for a scraper that needs others (Otsar's). The scraper must not launch a browser
  or set the user agent itself.
- **Sibling tabs.** A scraper that needs a second tab opens it with `openScraperTab(page.context())`
  (`playwright-browser.ts`), so it shares the logged-in session (never `page.browser().newPage()`)
  and comes back with its user-agent override already sent. `context.newPage()` alone is not enough:
  the context's `page` listener overrides the tab a few milliseconds after it exists, so a tab
  navigated at once makes its first request with the default client hints (measured). The same
  window exists for popups the site opens itself, which cannot be awaited; that is accepted, and
  only client hints are affected (see "User agent and client hints"). `hapoalim`'s mytrade tab uses
  `openScraperTab`.
- **Context ownership.** Contexts are not tracked. A scraper's page must outlive its function (the
  getters it returns keep using it), so `init().close()` ends them, by closing the browser, which
  closes every context in it. The one exception is a scraper that throws: it returns no getters, so
  `withPlaywrightPage` closes its context at once (a wrong password does not leave a logged-in
  context behind).
- **Otsar Hahayal.** `otsarHahayal(page, credentials, options)` runs on a page of the shared browser
  like the others. What is its own: a 5-minute safety timer that closes **its context** (never the
  shared browser, which other scrapers may be using), and a `close()` on its result that clears the
  timer and closes that context. `init().close()` still closes the browser; `scraper-app` calls both
  and each is safe after the other (and after the timer fired). If login throws, the timer is
  cleared and `withPlaywrightPage` closes the context. The old `headless` option of `otsarHahayal`
  is ignored with a warning: headless belongs to the shared browser, so set it on `init()`.
- **Fetch helper.** For `fetch` calls made inside the page use `fetchGetWithinPage` /
  `fetchPostWithinPage` from `src/utils/fetch.ts`; they take a Playwright `Page` and call
  `page.evaluate`, which is type-checked against the in-page function. A new in-page helper must
  pass `evaluate` exactly one serializable argument (an object for several values), because that is
  all Playwright's `evaluate` accepts.
- **A failed response throws.** An in-page `fetch` returns `{ status, text }` and `readBankJson` (or
  a helper built on it) checks it outside the page: a failed status, a web page (an expired
  session's login page) or anything that is not JSON throws, naming the request and the status. It
  must never come back as data, because callers read a body without rows as "no transactions". Where
  a caller reports the bank's own error body better than the status would, it says which bodies it
  takes with `acceptErrorBody` (Poalim's "unreachable" body, an Isracard login refusal). mytrade
  reports its failures in the body, so its JSON bodies are returned whatever the status.
- **Playwright's Chromium is required.** The shared browser is
  `chromium.launch({ channel: 'chromium', ... })`, Playwright's full Chromium build, not the
  headless shell. Install it with `playwright install chromium`.

### User agent and client hints

`newScraperPage` makes every page look like a regular desktop Chrome, so a scraper never sends
`HeadlessChrome` or a Linux user agent. `buildUserAgentOverride` (`user-agent-params.ts`, pure)
computes the CDP `Network.setUserAgentOverride` parameters from a user agent: `HeadlessChrome`
becomes `Chrome`, a Linux user agent becomes Windows, and the client-hint metadata (`brands`,
`fullVersionList`, `fullVersion`, platform) is derived from the same string so the two never
disagree.

- **Which user agent.** The configured `settings.userAgent` (an empty string counts as not
  configured), else the one this browser sends by default, **synthesized, not probed**:
  `defaultChromeUserAgent(browser.version(), process.platform)` in `user-agent-params.ts` (pure)
  builds
  `Mozilla/5.0 (<platform token>) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/<major>.0.0.0 Safari/537.36`,
  with `Windows NT 10.0; Win64; x64` for `win32`, `Macintosh; Intel Mac OS X 10_15_7` for `darwin`
  and `X11; Linux x86_64` otherwise. Since Chrome's user-agent reduction that is exactly what the
  browser sends (headless only says `HeadlessChrome` in place of `Chrome`, which the rewrite
  replaces anyway; measured equal on Linux, Chromium 158), so nothing is opened to read it: no
  throwaway page, no cache, no failure path, no extra time. Either way the override is built up
  front and its rewritten `userAgent` is also the context's, so no page asks for its own user agent.
  If the version cannot be read the context keeps the browser's default and the override is built
  from the first page instead.
- **Every page, popups included.** The override is a CDP command per page, sent to the first page
  before it is returned and to every later page by the context's `page` listener. It wins over the
  context option for the header, `navigator.userAgent` and `userAgentData`, across navigations and
  in iframes.
- **Full version.** For Chrome's own reduced user agent (`Chrome/158.0.0.0`) of the browser's major,
  the hints carry the browser's real build (`158.0.8127.36`), as real Chrome's do; for a configured
  user agent of another version (`Chrome/100.0.0.0`), brands, `fullVersionList` and `fullVersion`
  all say 100 and nothing mentions the browser's real build.
- **Popups the site opens.** Because the context carries the final user agent string, even a popup's
  first request has it (measured: it used to be `HeadlessChrome` for about 30 ms). Only the client
  hints (`Sec-CH-UA`) of that first request still come from the browser's defaults until the
  override lands. That is accepted: popups only serve downloads and date pickers on the bank's own
  site.

### Anti-bot set and measured gaps

The shared browser deliberately uses a minimal set (`scraperLaunchOptions` in
`playwright-browser.ts`; don't port stealth evasions wholesale):

1. `channel: 'chromium'`: real Chromium in Chrome's new headless mode (also what `headless: false`
   runs, with a window). The default headless shell is easily detected (`window.chrome` missing,
   `pluginsLength` 0, `Notification.permission` `denied` against `permissions.query` `prompt`).
2. `--disable-blink-features=AutomationControlled`: without it `navigator.webdriver` is `true`
   (measured, full Chromium included).
3. `newScraperPage`'s user-agent override, above.

When the scrapers moved over from Puppeteer + `puppeteer-extra-plugin-stealth` (Chrome 158,
headless, default `init()` settings), the two matched on: `navigator.webdriver` (`false`), `plugins`
(5) and `mimeTypes` (2), `languages` (`en-US,en`) and `Accept-Language` (`en-US,en;q=0.9`), the user
agent and `platform` (`Win32`), `userAgentData` and the `Sec-CH-UA` header, `window.chrome`
(`loadTimes`, `csi`, `app`; `runtime` is absent), `hardwareConcurrency`, `deviceMemory`, codec
support and `pdfViewerEnabled`. Playwright is better on the notification check: it is consistent
(`default` / `prompt`), whereas stealth made `permissions.query` say `denied` while
`Notification.permission` said `default`. Residual gaps, accepted:

- **WebGL.** Playwright reports what the machine really has. On a host with a GPU that is a normal
  ANGLE string, on a GPU-less host (containers, CI) it is `SwiftShader`, a known tell.
- **Window geometry in headless.** With a viewport set, Playwright emulates the metrics: `screen`
  equals the viewport (1024x768) and `outerWidth/Height` equal `innerWidth/Height`, which the "outer
  equals inner" headless heuristic checks. Headed runs have a real window (`outer` larger than
  `inner`).
- **Client hints of a popup's first request** (above).

Closed gap, measured with Chromium 158.0.8127.36 and a local server that asks for
`Sec-CH-UA-Full-Version-List` (`Accept-CH`), comparing the header with
`navigator.userAgentData.getHighEntropyValues(['fullVersionList'])`:

- Before, with a configured `Chrome/100.0.0.0` user agent, `Sec-CH-UA` said `Chromium;v="100"` while
  `Sec-CH-UA-Full-Version-List` said `"Not.A/Brand";v="24.0.0.0", "Chromium";v="158.0.8127.36"`.
  With no user agent configured the list also named different brands than `Sec-CH-UA` (no
  `Google Chrome`, another grease brand).
- Now both cases carry `"Chromium";v="<full>", "Google Chrome";v="<full>", "<grease>";v="99.0.0.0"`
  in `brands` order, in the header and in `getHighEntropyValues` alike (`100.0.0.0` for the
  configured case, `158.0.8127.36` for the real browser).

Everything above was measured with scratch scripts against local Chromium only; whether a bank's bot
protection (Isracard's, Akamai) treats the result differently from Puppeteer's has to be checked by
running the live scraper, headed and headless.

## Tests

- Unit tests live next to the code in `__tests__/` folders and use fake pages: no browser, no
  network.
- **Racing waiters.** Code that races several Playwright waits (`Promise.race` / `Promise.all` over
  `waitFor`, `waitForURL`, ...) must leave none of the losers' later rejections unhandled. In vitest
  5.1.1 every promise _returned_ by a `vi.fn()` gets handlers attached by the spy, so a fake waiter
  built on `vi.fn` can never produce an unhandled rejection, and a "losing waiter rejects later"
  test is vacuous. Build such fakes with `untrackedFn` from `src/__tests__/helpers/waiters.ts` (a
  plain function that records its calls in `fn.recorder`, assert on that, and returns the
  implementation's promise untouched), make the losers really reject (after the winner, not never),
  and finish the test with `trackUnhandledRejections()` and `await tracker.expectNone()`. The
  helper's own test pins both behaviours, so a vitest change that alters either fails loudly. Verify
  a new race test by mutation: make the scraper drop one waiter's promise and see the test go red.
- `waitUntil` (`src/helpers/waiting.ts`) clears its timers on every outcome and stops polling after
  a timeout; test code that uses it with fake timers should expect `vi.getTimerCount()` to be 0
  afterwards.

## Verify

```bash
yarn workspace @accounter/modern-poalim-scraper build
yarn vitest run --project unit packages/modern-poalim-scraper
```

After changing a scraper, also run it against the live site with its `test:<bank>` script (needs
real credentials in this package's `.env`; a person has to run it).
