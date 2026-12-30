---
'@accounter/server': patch
---

A request that reads several businesses can no longer move another business's row into the one it
writes to. On 45 older tenant tables, row-level security pinned inserts and deletes to the
write-target business but not updates, so `UPDATE ... SET owner_id = <write target>` reached any
row in the read scope. A migration adds the restrictive `tenant_isolation_update` policy that
newer tables already have. `financial_entities` gets its own version, which still lets a new
tenant take ownership of its root entity and stops a tenant from handing that entity to another
business (#4379).
