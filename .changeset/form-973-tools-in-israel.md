---
'@accounter/server': minor
'@accounter/client': minor
---

Form 973 Part D: R&D tools that were used in Israel count as R&D in Israel. The profile's Part D
inputs gain `toolsInIsraelTaxCategoryIds`, the tax categories of software, cloud services and other
tools the company's developers in Israel work with. An R&D line on a listed category is the
enterprise's own R&D in Israel (row 20, the Israel columns, qualifying) whatever the country of the
vendor, sort code 924 or the foreign development tax category say, because the place of a tool is
where it is used, not where it is bought. Until now a tool bought from a vendor abroad was reported
as an unrelated subcontractor abroad (row 23). The rule does not apply to a vendor with an `rndRole`
or a `relatedPartyRelation` of its own, to salary lines, or to a charge an override moves to another
row; a place override of a charge still wins (for tools used abroad). The list in force for a report
year applies to all the R&D that report counts, the purchases of earlier years included. The list is inherited like
the other Part D inputs (`effectivePartDInputs.toolsInIsraelTaxCategoryIds` with its year; an empty
list stops the inheritance). The classification table marks these lines with the new source
`PROFILE`, and the INFO `973.partD.toolsInIsrael` states the amount the list moved. The WARNING
`973.partD.toolsSubcontractorCategory` is raised when the list overrules a subcontractor category
(sort code 924 or the foreign development tax category), and the INFO
`973.partD.unmatchedToolsCategory` for a listed id that has no R&D line other than salaries. The profile
editor of the form 973 screen has the list, chosen from the R&D tax categories of the books.
Migration `2026-12-28T10-00-00.form-973-tools-in-israel` only updates a column comment.
