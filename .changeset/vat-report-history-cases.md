---
'@accounter/server': patch
---

The PCN874 file and the VAT report list a day's documents in a fixed order, so the same documents
always give the same file; a saved PCN874 file that differs only in line order no longer reads as
changed. `pcnFile` saves the month's first file again (its validation check was inverted). New
database tests cover each kind of VAT report record.
