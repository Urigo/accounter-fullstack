---
'@accounter/server': patch
---

A database transaction on the server now ends together with the transactions still open in it: they
are saved with it or undone with it. A request's connection goes back to the pool once nothing is
running on it any more, also when the cleanup of the request had to wait for that.
