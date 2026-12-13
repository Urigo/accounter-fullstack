---
'@accounter/server': patch
---

Form 973 Part E: rows 31 and 33 count only workers of kind Israeli employee. The salary query joins
the worker record (a salary row without one is still read and counted as an Israeli employee), is
scoped to the owner, and no longer drops a `yyyy-12-dd` month. New rules
`973.partE.workersExcluded` (warning: salary rows of other worker kinds were left out, or workers
with no worker record were counted) and `973.partE.controllingShareholdersIncluded` (information).
The `973.partE.partialYear` remedy now says to check that each month's payroll run is finalized or
that its salary records were imported.
