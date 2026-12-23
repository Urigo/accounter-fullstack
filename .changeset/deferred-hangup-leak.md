---
'@accounter/server': patch
---

Release the database connection of a deferred (`@defer`) request whose caller leaves before the
response starts. The connection used to stay open for minutes, and enough of them made later
requests fail with "timeout exceeded when trying to connect". Such a request now also gets its line
in the request log.
