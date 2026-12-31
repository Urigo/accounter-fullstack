---
'@accounter/modern-poalim-scraper': patch
---

The Leumi scraper now runs on Playwright instead of Puppeteer: it moves from the stealth plugin to
the minimal anti-bot set shared by the migrated scrapers, and needs Playwright's Chromium
(`playwright install chromium`). Attaching to a signed-in browser (`LEUMI_BROWSER_URL` in
`scrape-leumi`) uses `connectOverCDP`. With no scraper left on Puppeteer, `init()` no longer
launches or loads it.
