---
'@accounter/server': patch
---

The scripts that set up SQL code generation (`set-db-url` and `generate-local-pgconfig`) are ES
modules now and use the server's own `.env` loader. The integration tests import `graphql` normally.
