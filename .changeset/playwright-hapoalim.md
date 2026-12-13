---
'@accounter/modern-poalim-scraper': patch
---

Bank Hapoalim now runs on Playwright instead of Puppeteer, on the shared Playwright browser.
Business login (with the SMS code), personal login and the password-expiry flow wait for an
explicit outcome with finite timeouts, and the securities (mytrade) tab opens in the logged-in
context. After a forced password change the REST context is read again, so the API calls no longer
go to a broken URL. The Poalim fetch helpers take a Playwright `Page`. New `openScraperTab(context)`
opens a tab with the same user-agent override as the first page already applied, so its first
request is not headless.
