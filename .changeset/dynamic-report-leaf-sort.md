---
'@accounter/client': patch
---

The dynamic report can sort the leaves of every branch by name (A → Z or Z → A) or by amount
(ascending or descending), from a new sort control in the toolbar. Sub-branches keep their places,
both the Bank and Report panels follow the sort, and so does the CSV export. The choice is kept in
the URL (`?sort=`). Sorting changes only what is shown: the template keeps its saved order.
