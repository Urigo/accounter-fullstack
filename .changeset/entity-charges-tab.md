---
'@accounter/client': minor
'@accounter/server': patch
---

Add a Charges tab to the tax category page, listing the charges whose ledger references the
category, with an "Open in All Charges" link. The business page's Charges tab shares the same
section. The `byBusinesses` charge filter description now says it matches any financial entity on
the charge (description only, no schema change).
