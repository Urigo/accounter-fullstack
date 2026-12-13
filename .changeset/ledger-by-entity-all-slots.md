---
'@accounter/server': patch
---

Ledger records looked up by financial entity now match the entity in all four account slots (`credit_entity2` was never checked) and are limited to the owner in every slot, not only the last one. This feeds the recovery-reserve, vacation-reserve and foreign-securities ledger generation and the deprecated `ledgerRecordsByFinancialEntity` query. The reserve amounts are unchanged, since they only weigh the first slots, but a regenerated foreign-securities ledger can now see revaluation records that hold the securities account in `credit_entity2`.
