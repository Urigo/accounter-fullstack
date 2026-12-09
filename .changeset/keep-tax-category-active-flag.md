---
'@accounter/server': patch
---

`updateTaxCategory` no longer reactivates an inactive tax category when the update omits `isActive`; the stored flag is kept.
