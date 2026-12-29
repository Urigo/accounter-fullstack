# Super-Admin Runbook

## What Is a Super-Admin

A super-admin is a person whose account is listed in the `accounter_schema.super_admins` table.
Super-admins are platform operators — they are not tied to any tenant business and cannot be created
or managed through the app itself. They are super-admins only when they are signed in themselves:
not through an access token, and not through an AI assistant.

Super-admin status gates the `bootstrapNewClient` mutation, which provisions a fully new tenant from
scratch, the `adminTenants` query, which lists every tenant, and the workspace requests: the
`adminWorkspaceRequests` query and the `declineWorkspaceRequest` mutation. In the app, a super-admin
gets a **Super Admin** link in the sidebar: it opens `/admin`, which lists the tenants, creates new
ones, and shows the [workspace requests](#workspace-requests) waiting for an answer.

---

## Registering a Super-Admin

Super-admin rows must be inserted directly by a DBA (the app DB user has no INSERT privilege on
`super_admins` due to RLS). Use the provided seed script:

```bash
SUPER_ADMIN_EMAIL='ops@example.com' yarn workspace @accounter/server seed:super-admin
```

They must have signed in once with that address. `NOTE='<why>'` is kept with the row. Running the
script again changes nothing.

If several accounts have the address, the script lists them and adds nobody. The one they use is the
one they last signed in to:

```sql
SELECT user_id, MAX(created_at) AS last_sign_in
FROM accounter_schema.audit_logs
WHERE action = 'USER_LOGIN' AND user_id IN ('<user id>', '<other user id>')
GROUP BY user_id;
```

Register that one directly:

```sql
INSERT INTO accounter_schema.super_admins (user_id, note)
VALUES ('<user id>', '<why>');
```

---

## Revoking a Super-Admin

Delete the row via a direct DBA connection:

```sql
DELETE FROM accounter_schema.super_admins sa
USING accounter_schema.user_accounts ua
WHERE ua.email = 'ops@example.com'
  AND (sa.user_id = ua.id OR sa.auth0_user_id = ua.auth0_user_id);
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
    invitationEmailSent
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
7. The super-admin's own membership, and an invitation for the owner

Then the server emails the invitation to the owner. `invitationEmailSent` is false when no email
provider is set up or sending failed: pass on the link yourself,
`https://<frontend>/accept-invitation/<invitationToken>`. The owner signs in with the invited
address and accepts.

---

## Workspace Requests

Someone who signs in and has no workspace lands on `/welcome`. With an address that is known to be
theirs and no invitation waiting, that screen has a form that asks for a workspace: the company's
name and number, the banks and cards it uses, and optionally its accountant and a note. Submitting
it calls `requestWorkspace`, which stores the request in `accounter_schema.workspace_requests`.

- **Who asked is never typed.** The request is stored under the account of the caller and its
  address. An account without one, as when only a passkey is left on it, is refused, with a message
  that says to sign in with an address first.
- **One open request per person.** Sending the form again replaces the details of the open request.
  The requester sees "Request received" with what they sent, and can edit it until it is answered.
- **Nobody is emailed about a new request.** It shows as a count on the **Requests** tab of
  `/admin`; look there. An approval emails the requester their invitation, if email is set up. A
  decline they see on `/welcome` only.

Each request in the **Requests** tab has two answers:

- **Approve** opens the create-tenant form filled from the request: the company name, the company
  number and, read-only, the requester's address as the owner. Fill in the registration date (and
  correct the rest against the registry), then create the tenant. That is the approval:
  `bootstrapNewClient` is called with `workspaceRequestId`, and in its one transaction it locks the
  request, creates the tenant, writes the invitation for the requester's address and marks the
  request `APPROVED`, linked to the new business. If anything fails, the request stays open. The
  owner email must be the requester's: the server refuses another address. The requester then finds
  the invitation in their email, and under "You've been invited" on `/welcome`. If the page says
  that it was not emailed, tell them that it is ready.
- **Decline** asks for an optional reason and calls `declineWorkspaceRequest`. The request becomes
  `DECLINED`, the requester reads the reason on `/welcome`, and the form is offered to them again,
  filled with what they sent. A declined request is kept, and a new one is a new row.

An approved request whose invitation expired unaccepted (seven days) leaves the requester with a
message to write to us. There is no re-send yet: switch to the tenant (whoever created it is a
member) and invite them again under **Access Management → Invitations**.

What a request says is written by someone who is not a user yet. `adminWorkspaceRequests` is
therefore closed to AI agents (`QUERIES_CLOSED_TO_AGENTS`), and neither mutation is marked `@agent`.
The table has no tenant and no row-level security, like `invitations`: the requester side reads and
writes only rows of the caller's own account, and the super-admin side starts every method with
`requireSuperAdmin()`.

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

| File                                                                                    | Purpose                                            |
| --------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `packages/server/scripts/seed-super-admin.ts`                                           | Seed script to register a super-admin              |
| `packages/server/src/modules/auth/providers/super-admin.provider.ts`                    | Runtime authorization check (`requireSuperAdmin`)  |
| `packages/server/src/modules/onboarding/providers/admin-onboarding.provider.ts`         | `bootstrapNewClient` orchestration                 |
| `packages/server/src/modules/onboarding/providers/admin-tenants.provider.ts`            | `adminTenants`: the cross-tenant tenant list       |
| `packages/server/src/modules/onboarding/providers/workspace-requests.provider.ts`       | `requestWorkspace` and the requester's own request |
| `packages/server/src/modules/onboarding/providers/admin-workspace-requests.provider.ts` | Listing, declining and approving requests          |
| `packages/client/src/components/screens/admin/admin-dashboard.tsx`                      | The `/admin` dashboard                             |
| `packages/client/src/components/screens/admin/workspace-requests.tsx`                   | The **Requests** tab                               |
| `packages/client/src/components/screens/workspace-request.tsx`                          | The request form on `/welcome`                     |
| `packages/migrations/src/actions/2026-12-24T12-00-00.workspace-requests.ts`             | Migration: `workspace_requests` table              |
| `packages/migrations/src/actions/2026-05-12T14-00-00.create-super-admins-table.ts`      | Migration: `super_admins` table                    |
| `packages/migrations/src/actions/2026-05-12T17-30-00.rls-super-admins-read-only.ts`     | Migration: RLS on `super_admins`                   |
| `packages/migrations/src/actions/2026-12-24T15-30-00.people-by-account.ts`              | Migration: super-admins and requests by account    |

---

## Future Work

Not built yet: switching into a tenant the super-admin is not a member of, revoking or re-sending a
tenant's invitation from the dashboard, telling a requester by email that their workspace request
was declined (or a super-admin that one arrived), and an audit log of super-admin actions.
