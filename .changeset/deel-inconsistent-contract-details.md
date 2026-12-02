---
'@accounter/server': patch
'@accounter/client': patch
---

Deel sync: the "Inconsistent contract info" error now shows both versions of the contract, field by
field, marks the fields that differ, and names the invoice each version came from. Manual
automation step errors now keep their line breaks, so multi-line errors stay readable.
