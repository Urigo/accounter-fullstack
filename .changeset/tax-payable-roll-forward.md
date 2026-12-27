---
'@accounter/server': minor
'@accounter/client': minor
---

Annual audit step 13: a tax payable roll-forward for the audited year, from the ledger of the tax
payable accounts (every account on the tax authority's sort code, or a `taxPayableAccounts` admin
context override), with checks against the computed tax and the ledger balance, and notes on
movements to resolve.
