---
'@accounter/server': patch
---

Expanding a conversion charge whose transactions are not a valid base and quote pair (for example,
fewer than two) no longer fails with a "Conversion charges must have at least two ledger records"
pop-up. Its official and event rates come back empty, and the problem is listed among the charge's
ledger errors, as before.
