---
'@accounter/server': patch
'@accounter/client': patch
---

An invoice, invoice-receipt or credit invoice of a local business with no VAT stored now gets a VAT
suggestion in the documents table: the VAT included in its amount at the rate of its date (amount /
1.18 × 0.18 today), confirmed with one click. `DocumentSuggestions.vat` carries it; it is null for a
foreign counterparty and for an invoice issued by an exempt dealer.
