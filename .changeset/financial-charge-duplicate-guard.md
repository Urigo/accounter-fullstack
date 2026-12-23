---
'@accounter/server': minor
'@accounter/client': patch
---

**Year-end financial charges are generated once per period.** The generate mutations
(`generateRevaluationCharge`, `generateBankDepositsRevaluationCharge`, `generateTaxExpensesCharge`,
`generateDepreciationCharge`, `generateRecoveryReserveCharge`, `generateVacationReserveCharge` and
`generateSecuritiesFairValueCharge`) now refuse a charge the business already has for the period,
with `extensions.code` `FINANCIAL_CHARGE_ALREADY_EXISTS` and the existing charge's id, and create
nothing. The period is the year, or the date for an exchange revaluation. The lookup and the insert
run in one transaction under an advisory lock, so two concurrent requests cannot both create it.
`annualFinancialCharges` uses the same lookup, so it now also reports a charge without a ledger.
`generateFinancialCharges`, which had no resolver, now creates only the year's missing charges. In
the annual audit, step 04 explains a refused duplicate, links to the existing charge and refreshes.
