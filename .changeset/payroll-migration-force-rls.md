---
'@accounter/server': patch
---

Fixes the payroll migration `employees-worker-kinds`, which failed on databases where the migrator
is not a superuser: adding the new foreign keys on `employees` checks existing rows through their
row level security policies, which need a tenant session. The migration now lifts FORCE on
`employees` and `deel_workers` while it runs and restores it at its end.
