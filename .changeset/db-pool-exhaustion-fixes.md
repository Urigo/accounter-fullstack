---
'@accounter/server': patch
'@accounter/client': patch
---

The server no longer keeps a database connection that arrives after its request has ended. Under a
full connection pool, a request that ended while waiting for a connection kept the one it got later
until the leak watchdog reclaimed it minutes afterwards, and enough of them left the pool full until
then. That connection now goes straight back to the pool.

A batch action on many charges (regenerate ledger, change tags, approving similar charges) refreshes
the affected rows in a few requests of up to 25 charges each, at most two at a time, instead of one
request per charge. On both the charges tables and All Charges, a batch over a full page used to
send dozens of requests at once and fill the server's connection pool.
