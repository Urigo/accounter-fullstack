---
'@accounter/server': patch
'@accounter/client': patch
---

Invitations show their link to copy and send, since nothing emails them. Inviting a payroll worker
whose email already signs in to the business links the worker to that login instead of creating an
invitation it could not accept.
