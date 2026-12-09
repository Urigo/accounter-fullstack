---
'@accounter/modern-poalim-scraper': patch
---

The Cal scraper now runs on Playwright instead of Puppeteer: it moves from the stealth plugin to the
minimal anti-bot set shared by the migrated scrapers, and needs Playwright's Chromium
(`playwright install chromium`).
