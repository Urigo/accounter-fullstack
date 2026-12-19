---
'@accounter/server': patch
'@accounter/client': patch
---

Expose `VatReportResult.incompleteDocuments` (document id, charge id, missing fields or reason) and
mark the VAT report summary as incomplete when documents were left out, listing each document with
a link to its charge. A non-empty list means the summary totals are partial and the PCN874 file
will refuse to build until the documents are fixed.
