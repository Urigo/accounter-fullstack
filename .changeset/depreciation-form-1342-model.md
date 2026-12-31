---
'@accounter/server': minor
---

The depreciation report gains a `form1342` field: the report laid out as Tax Authority form 1342
(יא), with the form's Hebrew texts, its 11 columns, the header (tax file number, name, tax year,
assessing office), category heading, asset and total rows, column 11 remarks (sale, write-off, cost
refund and the reason for a claimed rate that differs from the statutory one) and the footer
(column instructions, notes key, representative line, generation stamp in Asia/Jerusalem). It is
the single model the upcoming print view and XLSX export render from.
