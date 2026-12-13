---
'@accounter/modern-poalim-scraper': patch
'@accounter/scraper-app': patch
---

A mytrade tab or browser that closes while the trading app is booting now fails the Poalim scrape,
as a closed browser does everywhere else in it, instead of ending the securities steps with a "NOT
uploaded" warning and the task "done". The session capture rejects with the new exported
`MytradePageClosedError`, whose message carries Playwright's wording for a closed target ("Target
page, context or browser has been closed"), so scraper-app treats it as a gone browser. A boot that
times out with the browser still open is still an ordinary `MytradeSessionTimeoutError`, reported
and skipped.
