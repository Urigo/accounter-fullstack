---
'@accounter/server': patch
'@accounter/client': patch
---

Financial statements settings: a save is now refused when a row moves the balances of the other sign
to a row of the same side, when a subtotal or total adds the same row up twice, or when a key is not
made of letters, digits, dots, hyphens and underscores. Lists and texts have size limits.
