---
'@accounter/modern-poalim-scraper': patch
'@accounter/scraper-app': patch
---

Scraper fixes for Isracard, Amex, Poalim, Leumi and Max:

- Isracard and Amex: a month the site had nothing for is reported as fetched with 0 transactions
  instead of staying on "Fetching" in the UI, and a month whose response fails validation is
  reported as a month error naming the first failing fields.
- Poalim securities transactions: the new optional `ValidityDate` field on executions is accepted
  (it is validated but not stored), so it no longer fails the whole Poalim scrape.
- Poalim: when the mytrade app does not issue its session request in time, the call is retried once
  in a fresh tab; the final error says where the tab ended up.
- Leumi: the sign-in page's new cookie-consent banner is closed whenever its overlay blocks a click.
- Max: the login menu is opened with `element.click()` again, as before the move to Playwright, so
  a homepage element lying over its links no longer takes the click. When the site's bot protection
  blocks the login (its CAPTCHA, or the site's error page on the way to it), the error says so
  instead of reporting a timeout. With a visible browser, a CAPTCHA on the welcome page is left for
  a person to solve (up to 5 minutes) and the login then carries on. `init()` passes its `headless`
  setting to the Max scraper through a new optional `MaxOptions.headless`.
