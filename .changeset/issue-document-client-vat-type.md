---
'@accounter/client': patch
'@accounter/server': patch
---

The Issue Document page sets the document's VAT type from the client you pick, the same way drafts
do: EXEMPT for a client abroad, MIXED for a local client that charges VAT. It used to stay on
DEFAULT, so an invoice to a client abroad got local VAT added. New field
`Client.defaultDocumentVatType`.
