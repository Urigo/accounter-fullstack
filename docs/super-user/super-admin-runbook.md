# Super-Admin Runbook

## What Is a Super-Admin

A super-admin is an Auth0 user whose `auth0_user_id` appears in the `accounter_schema.super_admins`
table. Super-admins are platform operators — they are not tied to any tenant business and cannot be
created or managed through the app itself.

Super-admin status gates the `bootstrapNewClient` mutation, which provisions a fully new tenant from
scratch, and the `adminTenants` query, which lists every tenant. In the app, a super-admin gets a
**Super Admin** link in the sidebar: it opens `/admin`, which lists the tenants and creates new
ones.

---

## Registering a Super-Admin

Super-admin rows must be inserted directly by a DBA (the app DB user has no INSERT privilege on
`super_admins` due to RLS). Use the provided seed script:

```bash
AUTH0_USER_ID='auth0|<id>' yarn workspace @accounter/server seed:super-admin
```

The script is idempotent (`ON CONFLICT DO NOTHING`). To find an Auth0 user ID, look it up in the
Auth0 dashboard under **User Management → Users**.

---

## Revoking a Super-Admin

Delete the row via a direct DBA connection:

```sql
DELETE FROM accounter_schema.super_admins WHERE auth0_user_id = 'auth0|<id>';
```

There is currently no revocation via the app or the seed script.

---

## Bootstrapping a New Client Tenant

Once a user has super-admin status, call the `bootstrapNewClient` mutation as that user:

```graphql
mutation {
  bootstrapNewClient(
    input: {
      businessName: "Acme Ltd"
      governmentId: "515555555"
      registrationDate: "2024-03-01"
      countryCode: "ISR"
      ownerEmail: "owner@acme.com"
      ownerRole: "business_owner"
    }
  ) {
    business {
      id
      name
    }
    invitationToken
    adminContext {
      id
    }
  }
}
```

What this creates in a single transaction:

1. Admin business entity (self-owned `financial_entities` + `businesses`), with its government ID
   (stored as the VAT number) and registration date. Both are required: the admin record exposes
   them as non-null, so a business without them cannot load its Admin and Accounts tabs. The
   registration date is the business's one start date, which the admin context also exposes as
   `dateEstablished`. The deprecated `dateEstablished` input is accepted only when it equals
   `registrationDate`.
2. Authority businesses: VAT, Tax, Social Security
3. Authority tax categories: Input Vat, Output Vat, Property Output Vat, Tax Expenses
4. General tax categories (12): exchange rates, fees, fines, balance cancellation, etc.
5. Cross-year tax categories (4): expenses/income to pay/advance
6. The admin context wiring all of the above together, stored on the admin business's
   `businesses_admin` row
7. A blocked Auth0 user for the new owner's email
8. An invitation row — the returned `invitationToken` is sent to the new owner out-of-band

The new owner accepts the invitation via the existing `acceptInvitation` mutation, which unblocks
their Auth0 account and activates their tenant.

---

## Listing Tenants

`adminTenants` returns every tenant (an admin-managed business): name, country, registration date,
the number of members who have signed in, pending invitations, the latest invitation and its status,
and whether the calling super-admin is a member (and can therefore switch to it).

Tenant tables are protected by row-level security, which limits a request to the caller's own
memberships. The query gets past that on purpose and nowhere else: after `requireSuperAdmin()`, it
widens `app.current_business_scope` to every tenant (every business with a membership or an
invitation, from `business_users` and `invitations`, which have no RLS) for one transaction, reads,
and puts the scope back. `app.current_business_id` is left alone, so writes stay pinned to the
caller's own business, and the super-admin is not made a member of anything. See
`packages/server/src/modules/onboarding/providers/admin-tenants.provider.ts`.

A tenant id is derived from its name, so `bootstrapNewClient` refuses a name a tenant was already
created under, instead of reusing that tenant and inviting the new owner into it. The bootstrapping
super-admin is still added as a member of every tenant they create.

---

## Database Security Model

The `super_admins` table has Row-Level Security enabled with a read-only policy:

- **SELECT**: allowed for the app DB user (needed to verify super-admin status at request time)
- **INSERT / UPDATE / DELETE**: blocked for the app DB user — only a direct DBA connection can
  modify the table

This prevents a compromised app process from self-promoting to super-admin status.

---

## Related Files

| File                                                                                | Purpose                                           |
| ----------------------------------------------------------------------------------- | ------------------------------------------------- |
| `packages/server/scripts/seed-super-admin.ts`                                       | Seed script to register a super-admin             |
| `packages/server/src/modules/auth/providers/super-admin.provider.ts`                | Runtime authorization check (`requireSuperAdmin`) |
| `packages/server/src/modules/onboarding/providers/admin-onboarding.provider.ts`     | `bootstrapNewClient` orchestration                |
| `packages/server/src/modules/onboarding/providers/admin-tenants.provider.ts`        | `adminTenants`: the cross-tenant tenant list      |
| `packages/client/src/components/screens/admin/admin-dashboard.tsx`                  | The `/admin` dashboard                            |
| `packages/migrations/src/actions/2026-05-12T14-00-00.create-super-admins-table.ts`  | Migration: `super_admins` table                   |
| `packages/migrations/src/actions/2026-05-12T17-30-00.rls-super-admins-read-only.ts` | Migration: RLS on `super_admins`                  |

---

## Future Work

Not built yet: switching into a tenant the super-admin is not a member of, revoking or re-sending a
tenant's invitation from the dashboard, and an audit log of super-admin actions.
