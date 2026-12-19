---
'@accounter/server': patch
---

Deprecate `ChargeMetadata.optionalBusinesses` in the GraphQL schema; it has no active consumer and
foreign-securities charges expose their counterparties as `ForeignSecuritiesCharge.counterparties`.
Scheduled for removal once GraphQL Hive confirms no operations use it (#4822).
