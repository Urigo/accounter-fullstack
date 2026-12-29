---
'@accounter/server': minor
'@accounter/client': patch
---

The depreciation categories now hold the statutory rate list: the items in force of the second
schedule of the Income Tax (Depreciation) Regulations 1941, and purchased goodwill. Each official
row carries its legal reference, a Hebrew name, notes and an asset class; `DepreciationCategory`
exposes them, with `isSystem`, `inUse` and the Form 6111 lines of the class (`form6111CostCode`,
`form6111AccumulatedDepreciationCode`). Rates are held with four decimals. Existing categories keep
their id, name and rate. The category picker lists the categories in use first, then by asset class,
and its search also reads the Hebrew name. The category mutations are blocked: `insertDepreciationCategory`
and `updateDepreciationCategory` return a `CommonError` and `deleteDepreciationCategory` fails. The
list is shared by all businesses and changes only through a migration.
