---
'@accounter/server': patch
---

Book Deel's mobility invoices (immigration and relocation services, such as a worker's visa) to Deel
platform fees instead of the worker's expense account. Deel bills them on the worker's contract, so
the ledger used to route them through the worker. Breakdown contract types starting with `mobility`
or `immigration` are now treated like Deel's other fees, at sync and in ledger generation.
