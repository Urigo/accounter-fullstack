---
'@accounter/modern-poalim-scraper': patch
'@accounter/scraper-app': patch
---

Scraper fixes for Isracard, Amex, Poalim and Leumi:

- Isracard and Amex: a month the site had nothing for is reported as fetched with 0 transactions
  instead of staying on "Fetching" in the UI, and a month whose response fails validation is
  reported as a month error naming the first failing fields.
- Poalim securities transactions: the new optional `ValidityDate` field on executions is accepted
  (it is validated but not stored), so it no longer fails the whole Poalim scrape.
- Poalim: when the mytrade app does not issue its session request in time, the call is retried once
  in a fresh tab; the final error says where the tab ended up.
- Leumi: the sign-in page's new cookie-consent banner is closed whenever its overlay blocks a click.
