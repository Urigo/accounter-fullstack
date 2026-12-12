---
'@accounter/server': patch
---

Fixes the payroll migration `employees-worker-kinds`, which failed on databases where the migrator
is not a superuser: adding the new foreign keys on `employees` checks existing rows through their
row level security policies, which need a tenant session. A new migration runs it first with FORCE
lifted from `employees` and `deel_workers`, restores FORCE in the same transaction, and records the
original as applied.
