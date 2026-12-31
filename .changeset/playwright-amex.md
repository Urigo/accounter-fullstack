---
'@accounter/modern-poalim-scraper': patch
---

Amex now runs on Playwright, on the shared browser `init()` already uses for Isracard, so it no
longer starts Puppeteer's Chrome. It moves from the stealth plugin to the minimal anti-bot set (see
the Isracard changeset) and needs Playwright's Chromium (`playwright install chromium`). Isracard
and Amex share one module for their common login and month-fetching logic.
