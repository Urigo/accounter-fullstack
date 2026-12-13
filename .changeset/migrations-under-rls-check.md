---
---

Server Tests now apply the newest migrations the way a deploy does: as an owner role that is
neither superuser nor BYPASSRLS, with FORCE row level security in effect, over a database that has
a row in every tenant table. A migration that reads existing rows of a FORCE table without lifting
FORCE fails there, instead of failing the production deploy.
