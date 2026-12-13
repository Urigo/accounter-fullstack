---
'@accounter/client': patch
---

Removed the urql version of the All Charges screen, its route loader and the normalized cache that
only it used, now that the screen reads through Relay. No screen changes.
