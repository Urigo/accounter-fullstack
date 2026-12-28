---
'@accounter/server': patch
---

`updateDepreciationCategory` now updates the category. It passed the input's `id` to a query that
filters on another parameter name, so it matched no row and always answered "Error updating
depreciation category".
