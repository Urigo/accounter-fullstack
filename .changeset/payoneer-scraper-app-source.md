---
'@accounter/modern-poalim-scraper': patch
'@accounter/scraper-app': patch
---

Payoneer as a scraper-app source. `modern-poalim-scraper` gets a Playwright `payoneer()` scraper
that signs in to the Payoneer web app in a visible browser (the email and password are filled in;
the person enters the verification code), takes the credential the app's own API calls carry, and
reads the activity list, each item's details and the app's description texts from that API.
scraper-app adds a Payoneer source (Config → Credentials), discovers the Payoneer account for
approval, and uploads completed activity through `uploadPayoneerTransactions`. The root
`yarn payoneer:import` script and its codegen and CI wiring are removed.
