---
'@accounter/server': patch
'@accounter/client': patch
---

The VAT report now lists three kinds of document it used to leave out without notice, under
`incompleteDocuments` and on the summary alert: a document with neither a date nor a VAT report date
override (listed in every month until it has a date), a sale whose VAT amount was never filled in,
and a sale whose total is zero or negative. The PCN874 file of a month that has one is refused until
it is fixed.
