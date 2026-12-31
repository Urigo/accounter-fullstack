---
'@accounter/server': minor
'@accounter/client': minor
---

Securities holdings can be narrowed to one account. The securities screen and a security's business
tab gain an account picker: "All accounts" keeps the combined view, and picking one recomputes the
positions (and, on the business tab, the execution history) from that account's executions only.
`securityHoldings` and `securityBusinessHistory` take an optional `financialAccountId`, and the new
`securityAccounts` query and `SecurityBusinessHistory.accounts` list the accounts securities were
traded in.
