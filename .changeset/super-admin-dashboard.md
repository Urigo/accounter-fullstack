---
'@accounter/server': minor
'@accounter/client': minor
---

Super-admin dashboard. The new `adminTenants` query lists every tenant with its country,
registration date, member count, pending invitations and latest invitation; it refuses anyone who is
not a super-admin. It reads across tenants by widening the RLS read scope for one transaction, so the
super-admin is not made a member of any tenant. In the client, a "Super Admin" sidebar link (desktop
and mobile, super-admins only) opens `/admin`, which lists the tenants and creates new ones from a
dialog; the "Create Tenant" user-menu item is gone, and `/admin/create-tenant` redirects to the
dialog. `bootstrapNewClient` now refuses a business name a tenant was already created under: the
tenant id comes from the name, so the second create used to reuse the first tenant and invite the new
owner into it.
