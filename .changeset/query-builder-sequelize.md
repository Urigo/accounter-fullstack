---
'@accounter/server': patch
---

Experiment: the charges provider builds its SQL with Sequelize v7 (`@sequelize/core`) used as a
query compiler, instead of pgtyped. Queries still run through `TenantAwareDBClient`, so row-level
security and the request's session are unchanged. The charges list query is composed from named
pieces and adds a filter's predicate, the free-text search and the missing-info computation only
when they are asked for.
