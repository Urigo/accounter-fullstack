---
'@accounter/server': patch
---

`yarn db:fetch-prod` now runs `ANALYZE` on a copy right after restoring it, and again after
`migrate`. A restore carries no planner statistics, so on a fresh copy the planner took every table
for nearly empty and some pages, such as charges filtered to financial charges, timed out.
`yarn db:fetch-prod analyze <name>` does the same for an existing copy.
