---
'@accounter/server': patch
---

Deel sync: book the credits of a receipt paid from prepaid credits alone. Deel reports such a
receipt's amount due as its full total, and its invoices as fee invoices of 0, so the sync reported
those credits, and each fee invoice of 0, to be booked by hand. Their invoices are now recognised
as net of the credits (they total the receipt's total less the credits used), the credits are booked
from the credits account to the fees account, and the fee invoices of 0 on such a receipt are no
longer reported.
