---
'@accounter/server': patch
'@accounter/client': patch
---

The trial balance and the yearly ledger report now pick their business by one shared rule. With no
owner chosen, a user of several businesses got a trial balance of all of them added up, next to a
yearly ledger of the active business alone. Both are now of the active business. Choosing owners on
the trial balance works as before, and several chosen owners still give one combined report. On the
API this applies to `businessTransactionsSumFromLedgerRecords` when it is asked for a trial balance
(`includeOpeningBalances` with `fromDate`, or `afterIncomeTransfer`); plain sums are unchanged.
