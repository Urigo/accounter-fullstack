---
'@accounter/client': patch
---

The securities executions table, on a charge and on a security's page, has an Event Date column:
the date the ledger and the capital gain price the execution at, with a badge when it is not the
trade date (payment, redemption, value or distribution date, or a date corrected by hand). Its
pencil opens a dialog to correct the date with a note, to confirm a flagged date by saving it
unchanged, or to go back to the bank's date. An execution in the locked period shows a lock instead.
