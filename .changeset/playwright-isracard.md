---
'@accounter/modern-poalim-scraper': minor
---

Isracard now runs on Playwright instead of Puppeteer. `init()` launches its browsers lazily, on the
first scraper call that needs them, and all migrated scrapers share one Playwright browser, so a run
that only uses migrated scrapers no longer starts Puppeteer's Chrome. A browser that fails to launch
now surfaces its error from the first scraper call instead of from `init()`, and scraper calls made
after `close()` reject. Playwright's Chromium is required (`playwright install chromium`), and the
anti-bot approach changed from the stealth plugin to a minimal set: Playwright's full Chromium in
new headless mode, `--disable-blink-features=AutomationControlled` and the user-agent override.
