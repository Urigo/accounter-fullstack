---
'@accounter/server': minor
'@accounter/scraper-app': minor
---

The scraper app links each new and changed transaction to its charge in Accounter. The upload
results' `InsertedTransactionSummary` and `ChangedTransaction` carry a `chargeId`: the charge the
scraped row is in, found through its transaction or, for a securities execution, the execution's
charge link. A row without a charge (a SWIFT message, a security's reference data) has none and is
shown without a link, as is every row when the Accounter address is not set in Settings.
