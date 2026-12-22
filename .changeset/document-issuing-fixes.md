---
'@accounter/server': patch
'@accounter/client': patch
---

Fixes in issuing documents:

- A receipt's payment line is dated by the transaction's overridden debit date, as the receipt is.
- The draft of a charge no longer fails when Green Invoice does not return one of the charge's open
  documents: it is skipped (and still linked), and the draft falls back to the payments.
- Issuing from a client's contract on the business page no longer adds local VAT for a client
  abroad: the VAT type is deduced against the owner's locality, as in the monthly batch.
- A credit invoice for an invoice-receipt keeps the name of the document it credits in its remarks
  ("Credit Note for Invoice / Receipt N", not "Invoice / Credit Note N").
