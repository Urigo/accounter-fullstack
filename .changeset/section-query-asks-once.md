---
'@accounter/client': patch
---

A page no longer asks for its data twice when the answer its route already sent for arrives while
the page is opening. A section that is opened again within 30 seconds, with nothing saved in
between, shows what it has instead of asking again.
