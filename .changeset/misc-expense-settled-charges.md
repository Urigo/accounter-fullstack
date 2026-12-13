---
'@accounter/server': patch
---

A charge settled by its misc expenses, such as invoices paid from a prepaid balance, is no longer
reported as missing transactions. A charge with no transactions now needs none when it has a misc
expense and its counterparty nets to zero in the charge's ledger. An unpaid or partly paid invoice
still leaves the charge missing its transaction.
