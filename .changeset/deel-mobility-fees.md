---
'@accounter/server': patch
---

Book Deel's fee invoices to Deel instead of a worker. Deel bills some of its fees (mobility and
immigration services, such as a worker's visa) on the worker's contract, so the ledger used to route
them through that worker to the worker's tax category. An invoice whose Deel billing type is `FEE`,
`RESERVE` or `PREPAID_BILLING` is no longer routed to a worker. The sync now stores the billing type
of invoices recorded before it was stored, and a new `backfillDeelBillingTypes(issuedFrom)` mutation
stores it for older invoices and returns the charges whose ledger needs regenerating.
