---
'@accounter/server': patch
'@accounter/client': patch
---

A document with neither a date nor a VAT report date override is listed on the VAT report of every
month without blocking any: `VatReportIncompleteDocument.blocksFiling` is false for it, the summary
shows it in a notice of its own, and the PCN874 file, the monthly VAT ledger and the VAT charge
suggestions are no longer refused because of it.
