---
'@accounter/server': patch
'@accounter/client': patch
---

The suggested name of a new deposit created from a charge now dates the deposit from the earliest
money put into a deposit (a negative amount) on the same account and currency whose charge is not
assigned to any deposit yet, when that is earlier than the charge itself. A deposit is often opened
before the charge it is created from, e.g. when that charge is a top-up or the withdrawal.
`RelevantDepositsResult` gains `suggestedOpenDate`.
