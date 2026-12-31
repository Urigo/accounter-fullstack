---
---

Server Tests: the delete-charges integration test no longer creates a table with a foreign key to
`charges` to make a delete fail. It raises the refusal inside the deletion's own transaction
instead, so it no longer locks `charges` and deadlocks other suites that delete charges on the
shared test database at the same time.
