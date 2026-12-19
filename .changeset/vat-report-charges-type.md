---
'@accounter/server': patch
---

Fix the inverted `chargesType` filter in the monthly VAT report: `EXPENSE` now keeps expense
documents and `INCOME` keeps income documents; `ALL`/omitted keep both. The schema description is
updated to match.
