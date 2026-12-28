---
'@accounter/server': minor
'@accounter/client': minor
---

Step 3 of the annual audit (opening balances) now checks a continuing business by itself. It takes
the previous year's closing balances in the books, compares them account by account with the
figures the accountant signed off, and lists the differences. The signed-off figures are the
previous year's final Balance Sheet baseline (step 9) or, when there is none, the balances frozen
when the ledger lock passed 31 December: moving the lock past a year end now stores that year's
closing balances (`ledger_year_end_balances`). Each difference takes an explanation, and the step
can be marked as done only when there are no differences or each one is explained
(`annualAuditOpeningBalanceCheck`, `setAnnualAuditOpeningBalanceExplanation`). With neither source,
the step is approved by hand against the prior-year trial balance, as before.
