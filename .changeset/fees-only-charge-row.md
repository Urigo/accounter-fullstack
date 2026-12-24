---
'@accounter/client': patch
'@accounter/server': patch
---

A charge made only of fee transactions no longer asks for a counterparty in its row. While its fees
have no counterparty, the row suggests the one the fees get (the bank, or Swift) and sets it on
them in one click. After that it offers the booking on the general fees tax category, the same fix
the opened charge offers.
