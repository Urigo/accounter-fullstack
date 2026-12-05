---
'@accounter/server': patch
---

Experiment: the charges provider builds its queries with Knex (as a compiler only; they still run
through `TenantAwareDBClient`) instead of pgtyped `sql` tags. `getChargesByFilters` adds a predicate,
CTE or join only when its filter is set. Same rows, order, columns and types.
