---
'@accounter/scraper-app': minor
---

A Leumi run checks its accounts and cards as soon as Leumi lists them, before reading any
transactions: approval in the Accounts tab, and set-up in Accounter (through the server's new
`scraperAccountsSetUp` query, which checks them as the upload will). When one needs the user, the
task pauses there, still signed in to the bank, and the same session carries on after "Check
again". Leumi no longer reads accounts or cards the user ignores. A server without the query
only loses the early warning: the upload still refuses, and lists, what isn't set up.
