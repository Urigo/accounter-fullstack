---
'@accounter/server': patch
---

Simplify the server's SQL. No change in what the API returns.

- Filters on an optional list (ids, owners, types, countries) pass the list as one array parameter,
  so an empty or missing list means no filter without a placeholder value or a separate flag.
- DataLoader batches match their rows to keys in one pass.
- The charge and securities paging totals are numbers.
- Five columns read through a LEFT JOIN are typed as nullable, as they can be NULL.
- A unit test parses every `sql` tag and checks its comments for text pgtyped misreads.
