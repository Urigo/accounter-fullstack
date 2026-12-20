---
'@accounter/server': minor
'@accounter/client': patch
---

**Annual audit step 4 shows the charge generated for each slot and year.** `annualFinancialCharges`
and the generate mutations now find a year-end charge by the tax category it was created with and
the period its description names (the year, or the date for an exchange revaluation), not by its
ledger. A manual charge with ledger lines on December 31 of a year no longer fills that year's slot,
and a revaluation that also revalues the bank deposits no longer fills the bank deposits slot. A
slot that more than one charge fits is left empty and listed in the new
`FinancialChargesGenerationResult.ambiguousCharges`; step 4 marks it "More than one", links each
charge, and does not complete the step until one is kept.
