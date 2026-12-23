---
'@accounter/server': patch
'@accounter/client': patch
---

Yearly ledger report (כרטסת): profit and loss accounts (sort codes 800 to 999) now open the year at
zero, as on the year-end trial balance. Their result from the earlier years is one line, "Retained
earnings (prior years)" (`YearlyLedgerReport.priorYearsResult`), shown after the last card on screen
and in the CSV, so the opening balances still add up to zero. Until now every income and expense
card opened with its balance from all the earlier years. Balance-sheet accounts are unchanged: they
open where they closed the year before. An account with no sort code is carried forward as a
balance-sheet account and the screen lists such accounts, as the trial balance does.
