---
'@accounter/client': patch
'@accounter/server': patch
---

A saved business scope the server refuses no longer locks the user out of the app. The client keeps
its scope in `localStorage`, so a membership removed elsewhere (or another user signing in on the
same browser) left it naming a business the caller can no longer read; the server then rejected every
request, the boot read of the user context included, and nothing the user did (clearing the cache,
signing out and in) cleared it. The server now tags that rejection with
`extensions.reason: 'BUSINESS_SCOPE_REJECTED'`, and the client drops the saved scope, reads the user
context again across every business the user still belongs to, and says so in a toast.
