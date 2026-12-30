---
'@accounter/server': patch
'@accounter/client': patch
---

Read the ledger of a charge correctly while several businesses are in scope: its stored records are
returned whichever business owns it, its status is the new `NOT_CHECKED` instead of a false `INVALID`
when the request works in another business, and regenerating it is refused there instead of using the
wrong business's settings
