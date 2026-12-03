---
'@accounter/israeli-vat-scraper': minor
---

The scraper now drives the VAT site with Playwright instead of Puppeteer. The public API is
unchanged: `vatScraper(credentials?, userConfig?)`, `Config`, `Report` and `UserCredentials` keep
their shapes, and `visibleBrowser` still switches between a headed and a headless browser. The
scraper needs Playwright's Chromium instead of Puppeteer's Chrome, so run
`playwright install chromium` in the environment that runs the scraper. Browsers that a failed
login, navigation or records scrape used to leave running are now closed.
