---
'@accounter/server': patch
'@accounter/client': patch
---

The Deel sync no longer asks for a fee invoice of 0 to be booked by hand while Deel has not issued
its receipt yet. Deel issues the receipt of the prepaid credits it used later, and the sync that
records that receipt books those credits itself, so booking them by hand meanwhile booked them
twice. Such an invoice is now reported as a note, and a manual automation step's notes show apart
from its errors, in a neutral box, without marking the step as completed with errors. A fee invoice
of 0 on a receipt an earlier sync recorded is still reported for booking by hand.
