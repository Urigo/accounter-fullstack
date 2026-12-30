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
- A contract invoice's line is taxed by the client's business, as the document is: local VAT for a
  local client, none for a client abroad. The monthly batch used to mark every line exempt. Both
  ways of drafting a contract invoice now make the same draft.
- A credit invoice for an invoice-receipt keeps the name of the document it credits in its remarks
  ("Credit Note for Invoice / Receipt N", not "Invoice / Credit Note N").
