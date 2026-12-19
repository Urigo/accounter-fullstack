---
'@accounter/server': patch
'@accounter/client': patch
---

Allow clearing optional admin-business fields from the UI. A blank/`null` `withholdingTaxCompanyId`
now stores `NULL` instead of being rejected or kept, and `null`/`[]` for the annual-id and
tax-advance-rate lists clears the stored list; an omitted field still keeps its value.
`registration_date` stays required (AdminBusiness.registrationDate is non-null).
