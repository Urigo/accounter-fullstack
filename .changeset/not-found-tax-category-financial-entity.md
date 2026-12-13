---
'@accounter/server': patch
---

`taxCategory(id)` and `financialEntity(id)` now report a missing id as a `NOT_FOUND` error, and a failed load as a masked server error, as `business(id)` does.
