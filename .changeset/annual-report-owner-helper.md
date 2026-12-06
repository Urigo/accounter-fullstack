---
---

Internal refactor, no behaviour change: the owner and role logic of form 1214 (`resolveReport1214Owner`,
`isActiveReport1214Owner` and the role check) moved into a report-agnostic `report-owner.helper` in
the auth module, taking the allowed roles as a parameter, so the annual revenue report and form 901א
can resolve owners and check roles the same way. The 1214 helpers are now thin wrappers over it, with
the same error codes and messages. No release.

`CorporateTaxesProvider` also gains `getCorporateTaxesByOwnerAndDateLoader`, an owner-aware variant of
`getCorporateTaxesByDateLoader` (not yet used by any caller).
