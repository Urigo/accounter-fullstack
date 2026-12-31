---
'@accounter/server': patch
---

Deel sync: stop failing on valid data and stop dropping receipts and invoices.

- Payment receipts are read to the last page. Only the first page of `GET /payments` was read
  before.
- Invoices are read until Deel's `total_rows` is reached. Reading stopped after 10 pages of 50
  before, so invoices past the first 500 of the year were never synced. Paging that does not end
  within 1000 pages now fails the sync instead of returning a partial list.
- A receipt paid with a payment method the schema did not list (such as `early_invoice_credits` or
  `wallet_balance`), or a receipt still processing, no longer fails the sync. Only paid receipts are
  synced; the invoices of one still processing stay unmatched until a later sync finds it paid.
- Invoice and payment breakdown fields that only accepted one account's values now take the
  documented types: the Deel fee, the VAT total, the recipient legal entity, and the breakdown's
  adjustment, bonus, commissions, deductions, overtime, contract and avatar fields. A missing fee is
  stored as 0.00. The recipient legal entity was pinned to a single UUID, which also kept out
  invoices billed to any other legal entity of the Deel account; those are now synced too.
- Every request to the payments and invoices endpoints sends an `X-Version` header pinning the
  newest stable Deel API version of that endpoint (2026-07-06 for payment receipts, 2026-01-01 for
  the rest). Payment receipts no longer list their invoices and workers in that version, so a new
  receipt's charge is described by the workers of the invoices it paid.
- New fields Deel adds to invoices, receipts and breakdowns are ignored instead of failing the sync.
  An account with no invoices in the period no longer fails it either.
