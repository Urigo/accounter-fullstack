---
'@accounter/server': patch
'@accounter/client': patch
---

Receipts per payment: an income charge paid in parts (several transfers, on different days) can get
a receipt for each payment as it arrives, so receipts stay numbered in the order the money came in.

- `ChargeMetadata.paymentsAwaitingReceipt` lists the payments of a charge that no receipt covers
  yet. The owner's receipts are matched to them per currency: a receipt of a payment's amount
  (before or after its SWIFT fee) covers that payment, and the rest cover the oldest payments first.
- The new `ChargeFilter.withPaymentsAwaitingReceipt` finds income with such a payment: income with
  no receipt, and income that has a receipt for some of its payments but not all.
- The receipt draft of a charge, and of a document, covers only the payments still waiting, dated
  by them. A charge whose invoice was closed by an earlier receipt gets a receipt, not an
  invoice-receipt.
- The Receipts to Issue queue and its header badge use the new filter, order by the payment still
  waiting, and show what is left of a charge paid in parts. The charge page keeps its issue button
  until every payment has its receipt. All Charges offers the filter under missing data.
