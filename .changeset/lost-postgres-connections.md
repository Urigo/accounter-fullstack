---
'@accounter/server': patch
---

The server handles a Postgres connection that drops while it is in use:

- A single write whose commit did not happen fails with `TRANSACTION_NOT_COMMITTED`, as a
  `transaction()` already did. It used to be reported as saved.
- Once a `transaction()` has lost its connection, its next statement through the shared client, or
  its next nested `transaction()`, fails at once with the same error. Such a statement used to wait
  forever, and the request never got an answer.
- The syncs of exchange rates, price indexes and end-of-day prices, and the ingestion of emails, no
  longer stop the whole process when their connection drops. What a sync could not store is left for
  its next run. The work for an email runs again on another connection, as it already did when the
  connection was dead from the start.
- A connection that Postgres ends just as it opens no longer stops the process either. Only the
  request that was to use it fails.
