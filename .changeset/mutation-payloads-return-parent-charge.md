---
'@accounter/server': patch
---

Mutation results around charges now carry fresh state. Degrading or setting a charge's accountant
approval no longer leaves the pre-update approval cached for the rest of the request.
`regenerateLedgerRecords` responds with the charge's full stored ledger instead of only the changed
records (whose new ones carried a placeholder id). Assigning a charge to a deposit and updating a
misc expense clear the loaders they made stale. New additive fields let a mutation result reach the
changed record's charge: `Transaction.charge`, `DeleteDocumentResult.charge` and `Ledger.charge`.
