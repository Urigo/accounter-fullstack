---
'@accounter/server': patch
'@accounter/client': patch
---

What generating a charge's ledger again would change now comes as `LedgerValidation.proposedRecords`,
a list of `ProposedLedgerRecord`. A proposed record has no `id`; `replacesRecordId` names the stored
record it would take the place of, and is null for a record that would be added.
`LedgerValidation.differences` still works and is deprecated: its records carry the ids of the
stored records, not ids of their own. The ledger table reads the new field.
