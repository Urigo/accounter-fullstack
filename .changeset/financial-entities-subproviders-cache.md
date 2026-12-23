---
'@accounter/server': patch
---

Continue #4868 for the remaining financial-entities sub-providers:

- `BusinessesProvider`: `updateBusiness`, `insertBusiness`, `batchInsertBusinesses` and
  `replaceBusiness` invalidate the business loader/caches only after the write resolves (and the
  admin-context await for inserts).
- `TaxCategoriesProvider`: `updateTaxCategory`, `updateBusinessTaxCategory`, `insertTaxCategory`,
  `insertBusinessTaxCategory`, `deleteBusinessTaxCategory`, `deleteTaxCategoryById` and
  `replaceTaxCategory` clear their loaders only after the write resolves; `deleteTaxCategoryById`
  now awaits its delete before invalidating.
- `BusinessesOperationProvider.deleteBusinessById` clears the business cache after all deletions
  complete instead of before the validation reads.
