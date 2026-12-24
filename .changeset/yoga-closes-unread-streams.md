---
'@accounter/server': patch
---

Update GraphQL Yoga to 6.2.1. It closes a deferred result when the caller leaves before the response
starts, so the server no longer does that itself.
