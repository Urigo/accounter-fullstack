---
'@accounter/server': patch
'@accounter/client': patch
---

The VAT report no longer fails or silently drops a document it cannot compute. A document with no
VAT rate for its date, no exchange rate, no counterparty, no charge, or on a property charge without
depreciation records is set aside with its reason, for the whole month under any filter, and is
returned as `VatReportResult.incompleteDocuments`. The summary shows an alert listing them, the
PCN874 file is refused with the reason, and the agent catalog operations return
the list.
