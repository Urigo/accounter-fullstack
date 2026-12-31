---
'@accounter/server': minor
'@accounter/client': patch
---

The file of form 1214 now has the forms 1322 of the year, a record for each, so the number of capital
gains forms (code 028) fills itself in. The final copy is used when the year has one; otherwise the
forms as computed now, with a warning. A form that the file cannot take is left out, and a warning says
which one and why. The file of a year without securities sales does not change.
