---
'@accounter/client': minor
'@accounter/server': minor
---

Balance report: the server sums the periods (new `balanceReport` and `balanceReportTransactions` queries), so the page loads a small answer instead of every transaction. The page reads through Relay, its address holds readable filters, and it has totals, one chart with an axis, and a table whose periods open to their transactions.
