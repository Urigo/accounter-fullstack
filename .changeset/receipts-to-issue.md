---
'@accounter/client': minor
'@accounter/server': patch
---

Receipts to Issue: income with no receipt yet, oldest payment first, on a page of its own under
Documents and as a "to issue" badge in the header. The badge opens the oldest payment's receipt
preview directly, and each business's next payment is marked, since receipts are numbered in the
order they are issued. The date sort of charges now goes by the debit date of their main
transactions, not of a fee line: a SWIFT fee is booked on the day the transfer started, which put
some payments ahead of earlier ones. A receipt drafted from a charge is dated by its overridden
debit date where there is one, the date the list sorts by.
