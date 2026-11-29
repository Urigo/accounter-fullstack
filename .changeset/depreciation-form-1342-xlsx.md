---
'@accounter/server': minor
---

New `depreciationReportXlsx(filters)` query: the depreciation report as Tax Authority form 1342
(יא) in an Excel workbook, returned as `{ id, fileName, mimeType, encodedContent }` (base64, named
`1342_depreciation_<year>.xlsx`). It renders the `form1342` model on one right-to-left, landscape
sheet laid out like the accountant's working paper: title block, header fields, group headings,
column numbers and labels (frozen), category heading, asset and total rows (amounts `#,##0`, rates
as percentages, real dates `dd/mm/yyyy`, notes per line), the total depreciation box and the
footer. Totals are plain values from the model. Adds the `write-excel-file` dependency.
