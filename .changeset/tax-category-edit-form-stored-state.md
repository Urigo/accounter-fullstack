---
'@accounter/client': patch
---

The tax category edit form now opens with the category's stored "Tax excluded" and "Active" state
instead of always showing "Tax excluded" off, and the edit modal gains an Active switch. The form is
extracted as `TaxCategoryForm`, and the modal shows an error instead of crashing when the category
cannot be loaded.
