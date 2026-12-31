---
'@accounter/server': patch
---

Deel sync: record each invoice once and completely, keep recorded invoices up to date, and clean up
after itself.

- An invoice's document, its invoice record and, when it needs one, its new charge are written in
  one transaction, after the file is uploaded. A failed write leaves none of them behind. An
  invoice that already has a document is not given a second one: its record links the existing
  document (the oldest, if there are several).
- When a payment moves a recorded invoice's document to the payment's charge, the charge it left is
  deleted if nothing else is on it. Existing charges whose documents changed are re-flagged for
  accountant review.
- A new payment's charge is described as
  `Deel <month> <currency> payroll — <worker first names> · <receipt label>`, with EOR workers
  included and Deel's fee rows left out, or as `Deel <month> <currency> fees · <receipt label>`
  when the payment covers only fees.
- Deel documents, new Deel contracts and the Deel charge check in ledger generation use the
  business set on the tenant's Deel integration. A tenant that has none set keeps the former
  default.
- Recorded invoices whose status, amounts, fee, payment date or overdue flag changed in Deel are
  updated. A refunded invoice's document becomes a credit invoice, and its VAT (and, before the
  invoice is paid, its amount) follows Deel's. Only the document fields Deel changed are written.
- Issue and due dates are stored as the instants Deel sends, no longer shifted by 7 hours, and a
  Deel document is dated on the calendar day of the issue instant in Asia/Jerusalem. Documents
  recorded before still find their invoice records in ledger generation.
