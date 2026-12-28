---
'@accounter/server': patch
---

The server no longer keeps a database connection that arrives after its request has ended. That
connection now goes straight back to the pool.
