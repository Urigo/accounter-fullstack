---
'@accounter/server': patch
---

Align the by-id and SQL (`getChargesByFilters`) counterparty candidate rules in
`getChargeBusinesses`: the owner is no longer taken from a transaction as a candidate, and a single
candidate only becomes `mainBusinessId` when it joins a `businesses` row (a taxonomy/category id
never does).
