---
'@accounter/server': patch
---

Type the style-only cells of the Form 1342 depreciation workbook as a cell's formatting without its
value, so the helper compiles with `write-excel-file` 4.1.21 as well as 4.1.1. No change in the
generated file.
