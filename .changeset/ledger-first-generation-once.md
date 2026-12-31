---
'@accounter/server': minor
'@accounter/client': patch
---

A charge's first ledger is stored once, and shows the first time the charge is opened. Before, the
two fields of the charge view that ask for `Ledger.validate` each stored the generated ledger (and a
prefetch, a click or a second tab could add more copies), and the records and the count of that same
response were read before the store, so the ledger section stayed hidden until the charge was opened
again.

- `Charge.ledger` takes `generateIfMissing: Boolean = false`. With `true`, a charge with no stored
  records has its ledger generated and stored before its records are answered, once per request.
- `Ledger.validate` no longer stores anything: it is a pure read.
- Storing a first ledger and regenerating a ledger check the stored records and write them in one
  transaction under a lock on the charge row, so concurrent requests cannot both write.
- The charge view decides whether to show its ledger section by the records it receives, not by the
  count read before they were stored.
