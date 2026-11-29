---
'@accounter/server': minor
---

New `depreciationReportXlsx(filters)` query: the depreciation report as Tax Authority form 1342
(יא) in an Excel workbook, returned as `{ id, fileName, mimeType, encodedContent }` (base64, named
`1342_depreciation_<year>.xlsx`). It builds the same `form1342` model as the
`depreciationReport.form1342` field, through the same code path (the header names the admin context
owner), and renders it on one right-to-left, landscape sheet laid out like the accountant's working
paper:

- title block, header fields, group headings, column numbers and labels (repeated at the top of
  every printed page), category heading, asset and total rows, the total depreciation box and the
  footer;
- amounts in the template's accounting format (zero shows as "-"), rates as percentages, real dates
  `dd/mm/yyyy`, notes one per line;
- text right-aligned and read right to left; printed one page wide.

Totals are plain values from the model, not SUM formulas: `write-excel-file` cannot write a
formula's cached result, so viewers that do not recalculate on open would show blank or zero totals.
Adds the `write-excel-file` dependency.
