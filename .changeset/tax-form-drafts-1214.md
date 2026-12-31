---
'@accounter/server': minor
'@accounter/client': patch
---

Form 1214 can be saved as a draft and finalized, in the API; the screen for it follows.

`saveTaxFormDraft` keeps the form as it is, one draft per business and year. `report1214.cells` then
says of each value whether a person typed it over a computed one, and whether it is computed
differently since the draft.

`finalizeTaxForm` stores the form once and for good, with the file for the tax authority and the
official form filled in from it. After that the year's form 1214 details and shareholders can no longer
be changed, and `report1214(version: FINAL)` returns the stored copy. A locked ledger stops neither.

A file that was transmitted on one day can be made final on a later one: `finalizeTaxForm` takes the
file's day, which `report1214.file.date` returns, with its hash.

The file keeps the date of the last draft while the form does not change, so downloading it again
gives the same file.

The database now holds one final copy of forms 1322 and 1323 per business and year. Its migration
stops, and changes nothing, where a year already has two.
