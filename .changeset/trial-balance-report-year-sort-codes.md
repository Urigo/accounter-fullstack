---
'@accounter/server': patch
'@accounter/client': patch
---

The trial balance classifies its accounts by the sort codes of the report year, as the yearly ledger
does. An account that has since moved to another sort code is grouped under the one it had in that
year, and that one decides whether it is a profit and loss account, which opens at zero. The account
card opens by the same rule. On the API, each row of `businessTransactionsSumFromLedgerRecords` has
a new `sortCode` field with the sort code of the report year; `business.sortCode` is still today's.
