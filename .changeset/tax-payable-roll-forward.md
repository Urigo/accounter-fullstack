---
'@accounter/server': minor
'@accounter/client': minor
'@accounter/mcp-server': patch
---

Annual audit step 13: a tax payable roll-forward for the audited year, from the ledger of the tax
payable accounts (a new `taxPayableAccounts` admin context setting, the tax authority by default),
with checks against the computed tax and the ledger balance and notes on movements to resolve.
`accounter_update_admin_context` leaves the new list setting to `accounter_mutate`.
