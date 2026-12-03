---
'@accounter/client': patch
---

On the All Charges screen, the details of a charge are fetched as the pointer heads for its row (or
rests on it, or the keyboard reaches it), so they are usually there when the row is opened. Opening
a row whose details were fetched in the last 30 seconds sends no request.
