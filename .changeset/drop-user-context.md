---
'@accounter/server': patch
---

`user_context` is dropped. The admin context has lived on `businesses_admin` since the previous
migration, and nothing reads or writes the old table. The migration first checks that every
`user_context` row has its context on `businesses_admin`, and fails instead of losing one that does
not.
