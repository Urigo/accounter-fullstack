---
'@accounter/client': patch
---

Setting a missing tax category from a charge's ledger errors (a securities tax category or an admin
context one) no longer regenerates the charge's ledger. The dialog saves the setting and refetches
the charge; its ledger section shows what the setting changes, and the user regenerates the ledger
from there.
