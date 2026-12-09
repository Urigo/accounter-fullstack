---
'@accounter/server': patch
---

The rule for when an invoice needs an allocation number now lives in one place, the database
function `accounter_schema.documents_allocation_status`. Ledger generation and the document
`validation` field read it through `DocumentsProvider.getAllocationStatusByDocumentIdLoader`, and
`charges_missing_info` calls it instead of holding its own copy, so a change to the thresholds is
made once.

Ledger generation and document validation change in three edge cases:

- An invoice dated before 2025, or one that already has an allocation number, no longer needs an
  exchange rate to pass.
- A crypto-currency invoice with VAT from 2025 on, without an allocation number, now fails with a
  "no exchange rate" error instead of being converted at the crypto rate, as the charges' missing
  info already treated it.
- A missing exchange rate now reports which currency and date it lacked.
