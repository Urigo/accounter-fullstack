---
'@accounter/server': patch
'@accounter/client': patch
---

Book Deel's fee invoices to Deel instead of a worker. Deel bills some of its fees (mobility and
immigration services, such as a worker's visa) on the worker's contract, so the ledger used to route
them through that worker to the worker's tax category. An invoice whose Deel billing type is `FEE`
or `PREPAID_BILLING` is no longer routed to a worker; a deposit (`RESERVE`) still is. The sync now
stores the billing type of invoices recorded before it was stored, and a new
`backfillDeelBillingTypes(issuedFrom)` mutation stores it for older invoices and returns the charges
whose ledger needs regenerating.

Deel sync: book prepaid credits as fees paid in advance.

- A prepaid credits purchase is a tax invoice, recorded as an `INVOICE` document that books its
  total as a Deel fee. It is no longer recorded as an `OTHER` document. When it is paid, its entry
  moves the total from the fees category to the prepaid credits category. It is told apart by its
  billing type (`PREPAID_BILLING`) as well as its payment row, and needs both categories set.
- The credits a new payment receipt used come out of the prepaid credits category, Deel-granted
  credits included (they were booked to the fees category). The account they are debited to depends
  on what the receipt's payment rows total:
  - its total before credits: the invoices carry the fees, so the credits pay Deel;
  - its total after credits: the invoices are net, so the credits used are booked back to fees;
  - neither: the credits are reported instead.
- A new fee invoice of 0, which Deel issues when it pays fees from prepaid credits without
  reporting the credits taken, is reported, to be booked by hand from the PDF.
