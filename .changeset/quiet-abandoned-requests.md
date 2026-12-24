---
'@accounter/server': patch
---

Leaving a page while it loads no longer fills the server log with "TenantAwareDBClient is already
disposed" errors. The reads still running for it are stopped as before, and logged as one
`db-read-after-caller-left` line per request. A write that is cut off is still logged as an error.
