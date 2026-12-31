---
'@accounter/server': minor
'@accounter/client': minor
---

A new manual automation step, `MERGE_TRANSFER_ORDER_DOCUMENTS`, merges the charges of the invoices a
bank transfer names into the charge of the transfer. It reads the invoice numbers in the transfer
order's reference and payment details, and matches documents the business received that are not
paid yet. It merges only when the documents add up to the amount sent in the same currency, were
issued by the transaction's counterparty (when it has one), and no other transfer names them.
