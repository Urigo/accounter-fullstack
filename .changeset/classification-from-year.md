---
'@accounter/server': patch
'@accounter/client': patch
---

A classification can now change from a tax year on. `updateBusiness`, `batchUpdateBusinesses`,
`updateTaxCategory` and `updateSortCode` take `classificationFromYear`: the sort code, IRS code,
tax-excluded flag, tax treatment or default IRS code then holds from that year, and the reports of
the earlier years keep the value they were made with. The ledger lock refuses such a change only
when a locked record is in the years it reaches, and a refusal names the first year a change can
start from. The Classification screen offers that year on a refused move.
