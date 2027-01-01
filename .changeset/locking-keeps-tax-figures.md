---
'@accounter/server': patch
'@accounter/client': patch
---

Locking the ledger of a year no longer changes its tax computation. The foreign tax credit went back
to counting Israeli tax and tax on bond redemptions, and the excess expenses dropped the business
trips that cross the year end, in any locked year. Now only years up to 2024, which were reported
that way, go back to it when they are locked. The tax report also warns when an earlier year's
Israeli tax is moved by hand to the tax authority, when withheld tax is added by hand, and when a
withholding line is not the one kind of tax the bank reports. A charge that paid expenses of a trip
crossing the year end can no longer be marked as belonging to an earlier year, or unmarked, when that
would change a locked year after 2024.
