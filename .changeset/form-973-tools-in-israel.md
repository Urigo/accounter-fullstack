---
'@accounter/server': minor
'@accounter/client': minor
'@accounter-helper/migrations': patch
---

Form 973 Part D: R&D tools that were used in Israel count as R&D in Israel. The profile's Part D
inputs gain `toolsInIsraelTaxCategoryIds`, the tax categories of software, cloud services and other
tools the company's developers in Israel work with. An R&D line on a listed category is the
enterprise's own R&D in Israel (row 20, the Israel columns, qualifying) whatever the country of the
vendor, sort code 924 or the foreign development tax category say, because the place of a tool is
where it is used, not where it is bought. Until now a tool bought from a vendor abroad was reported
as an unrelated subcontractor abroad (row 23). A vendor with an `rndRole` of its own keeps it, and a
classification override of a charge still wins (for tools used abroad). The list is inherited like
the other Part D inputs (`effectivePartDInputs.toolsInIsraelTaxCategoryIds` with its year; an empty
list stops the inheritance). The classification table marks these lines with the new source
`PROFILE`, and the INFO `973.partD.toolsInIsrael` states the amount the list moved. The profile
editor of the form 973 screen has the list, chosen from the R&D tax categories of the books.
Migration `2026-12-28T10-00-00.form-973-tools-in-israel` only updates a column comment.
