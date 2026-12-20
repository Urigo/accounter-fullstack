---
'@accounter-helper/migrations': minor
'@accounter/server': minor
'@accounter/client': patch
---

**Year-end financial charges have a registry: one charge per slot and period.** A new table,
`year_end_financial_charges`, records which charge is a business's year-end charge of each kind
(revaluation, bank deposits revaluation, tax expenses, depreciation, recovery reserve, vacation
reserve, securities fair value) and period, with a unique constraint per slot.
`annualFinancialCharges` reads its slots from it, so a charge's ledger and dates no longer decide
which slot it fills, and the generate mutations register the charge they create in the same
transaction. The migration registers every existing charge that is the only one fitting its slot
(created with the slot's tax category, its description naming the period). A slot with no registered
charge lists its look-alikes in the new `FinancialChargesGenerationResult.unassignedCharges`, the
generate mutations refuse to add another, and the new `assignYearEndFinancialCharge` mutation
registers the one to keep. Annual audit step 4 shows such a slot as "Not assigned", with a View and
an Assign button for each charge.
