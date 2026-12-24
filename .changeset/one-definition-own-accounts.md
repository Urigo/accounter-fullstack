---
'@accounter/client': patch
'@accounter/server': minor
---

The monthly income and expense chart counts what the balance report counts: transfers between the
business's own accounts are left out, except for their fees, and every transaction is dated the same
way in both. `Query.transactionsForBalanceReport`, `Query.balanceReportTransactions` and
`BalanceTransactions` are removed; use `balanceReport { transactions }`.
