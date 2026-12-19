---
'@accounter/server': patch
---

Reject tag writes that link a charge to a tag owned by another business. `updateCharge`,
`batchUpdateCharges`, and `batchUpdateChargesTags` now validate every supplied tag against the
write-target owner before any write, and the upload path shares the same check.
