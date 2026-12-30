---
'@accounter/server': patch
---

The server's container image carries its migrations and applies them before it starts when
`MIGRATE_ON_START` is `1`, one server at a time. `/ready` names the version that answers in the
`x-release` header.
