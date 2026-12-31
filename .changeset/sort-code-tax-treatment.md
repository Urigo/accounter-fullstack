---
'@accounter/server': patch
'@accounter/client': patch
---

The tax computation no longer hard-codes sort codes 931, 990, 991, 945 and 922. Each sort code now
has a **tax treatment** (`sort_codes.tax_treatment`, `SortCode.taxTreatment`): `RESERVES`,
`NONTAXABLE_LINKAGE`, `REGULAR_RATE_INCOME`, `BUSINESS_TRIPS` or `NON_DEDUCTIBLE_RND`. The tax
report, the tax-expense charge and SHAAM 6111 apply each treatment to the tenant's sort codes that
have it, and a treatment no sort code has is not applied.

- The migration gives every existing tenant the treatment the server applied by number (931
  `RESERVES`, 990 `NONTAXABLE_LINKAGE`, 991 `REGULAR_RATE_INCOME`, 945 `BUSINESS_TRIPS`, 922
  `NON_DEDUCTIBLE_RND`), so results do not change.
- A new sort code (`addSortCode`, SHAAM import) gets the treatment of its key in the standard chart
  unless one is given; `addSortCode(taxTreatment: null)` adds it without one.
- `updateSortCode` sets or clears it (`fields.taxTreatment`, null clears).
- The Sort Codes screen shows the treatment, and the Edit Sort Code dialog changes it.
