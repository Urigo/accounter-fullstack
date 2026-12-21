---
'@accounter/server': patch
'@accounter/client': patch
---

The yearly ledger report (כרטסת) now opens each account at the right balance. The opening took the
ledger records dated before 31 December of the previous year, so entries dated that day, where
year-end revaluations and accruals are booked, were in neither the opening nor the year; it now
takes everything before 1 January. The opening balances are now limited to the report's business,
where they used to add up every business in the request's read scope. An account with an opening
balance and no movement in the year now has a card of its own, so the openings of all the cards add
up to zero; the screen shows it with a "No movements in the year" row. `LedgerProvider`'s
`getLedgerBalanceToDate(date)` is replaced by `getLedgerBalancesBeforeDate({ beforeDate, ownerId })`.
