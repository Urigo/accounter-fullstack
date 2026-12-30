---
'@accounter/server': patch
---

Make the types pgtyped generates match what the queries return.

- Postgres `bit` columns are typed `'0' | '1'`, which is what node-pg reads and what the column
  accepts, instead of pgtyped's default `boolean`. The scraper validators no longer cast to hide it.
- 25 result columns that can never be NULL (counts, `EXISTS`, `IS NULL` tests, `COALESCE` with a
  literal, `ARRAY(subquery)`, `xmax = 0`) and three `extended_tags` columns are typed non-null.
