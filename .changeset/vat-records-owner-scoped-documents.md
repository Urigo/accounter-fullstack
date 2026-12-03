---
'@accounter/server': patch
---

VAT report and monthly VAT ledger: read only the report issuer's documents. A user who belongs to
several businesses failed with "no charge found for document" whenever another business they can
read had a VAT document in the same month. A document whose charge involves a VAT-excluded business
is now left out of the report instead of failing it the same way.
