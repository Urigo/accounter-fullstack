---
'@accounter/server': patch
'@accounter/client': patch
---

The trial balance shows opening and closing balances when its from date is 1 January, so annual
audit step 10 exports a real year-end trial balance. Balance-sheet accounts open at their balance from the
records before the from date, and get a row even with no movement in the period. Profit and loss
accounts (sort codes 800 to 999) open at zero, and their earlier result is a "Retained earnings
(prior years)" line, so the closing balances total zero. `businessTransactionsSumFromLedgerRecords`
takes `includeOpeningBalances`, and returns `openingBalance`, `closingBalance` and
`priorYearsResult`. The CSV adds account IDs and the opening and closing columns, says its balances
are credit positive, writes empty cells instead of `undefined`, and keeps accounts that had movement
but close at zero. The on-screen totals count accounts that opened with a balance and closed at
zero, and the report warns about accounts that carry an opening balance without a sort code.
