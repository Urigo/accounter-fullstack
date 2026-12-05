---
'@accounter/server': patch
---

The charges provider builds its queries with Kysely instead of pgtyped. `getChargesByFilters` is
composed from named pieces, and only the filters that are set, and the missing-info work only when
asked for, reach the SQL. Results are unchanged.
