---
'@accounter/server': patch
---

Move the shared request-auth primitives out of the report owner helper into the auth providers
(#5204):

- `AuthContextProvider.requireAuthContext()` returns the resolved auth context or throws
  `UNAUTHENTICATED`; `ScopeProvider` and the report-owner helper use it instead of private copies.
- `ScopeProvider` gains `getActiveBusinessId()`, `isActiveBusiness(businessId)` and
  `assertRoleInBusiness(businessId, allowedRoles, subject?)`, built on the shared
  `resolveWriteTargetBusinessId` derivation (same as `TenantAwareDBClient`).
- Business ids are compared case-insensitively in `ScopeProvider.resolveWriteTarget`,
  `getBusinessPreference`, `getActiveBusinessId`, `isActiveBusiness`, `assertRoleInBusiness`, and
  the shared `isBusinessInScope`, `narrowReadScope` and `resolveWriteTargetBusinessId` helpers;
  `resolveWriteTarget` returns the canonical lowercase id.
- `auth/helpers/report-owner.helper.ts` is reduced to the annual-report policy: allowed roles,
  read-scope/write-target checks, and writes having to target the active business.
