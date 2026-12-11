---
'@accounter/server': patch
---

Local copies of production (`yarn db:fetch-prod`) now enforce tenant isolation, as production does.
A copy used to be owned by, and served as, `postgres`, a superuser that row-level security does not
apply to, so the server showed every business whatever business was in scope. The script now hands
every object in the copy to a new local role, `accounter_local_app`, checks that the policies hold
for it, and prints a run command that connects as it. `yarn db:fetch-prod lockdown <name>` does the
same for an existing copy, and `yarn db:fetch-prod migrate <name>` applies new migrations to a copy
(as `postgres`, since RLS stops the app role from changing tenant rows) and then locks it down again.

The server logs `db-role-bypasses-rls` at startup when it connects as a superuser or `BYPASSRLS`
role.
