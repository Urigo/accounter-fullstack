---
'@accounter/server': patch
---

Keep the monthly VAT report rendering when a single document cannot be tax-adjusted because its
date has no VAT rate or its property charge has no depreciation records. The document is listed in
`incompleteDocuments` with a reason and its charge under `missingInfo`; callers that need the whole
month (PCN874, monthly VAT ledger, suggestions) still refuse or flag the month.
