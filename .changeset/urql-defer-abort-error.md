---
'@accounter/client': patch
---

Stop deferred (`@defer`) urql queries from logging an uncaught
`AbortError: signal is aborted without reason` when they end mid-stream. The client now aborts a
request one task after urql does, so urql's own cleanup closes the response before the abort errors
it.
