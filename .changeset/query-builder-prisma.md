---
'@accounter/server': patch
---

`ChargesProvider` runs on the Prisma Client (7.x) through a driver adapter over `TenantAwareDBClient`, so every query keeps the tenant's RLS context. Single-table reads and writes use the Client API; the filtered list and similar-charges queries are composed from `Prisma.sql` fragments, adding filter clauses and the missing-info CTEs only when they apply.
