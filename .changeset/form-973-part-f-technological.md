---
'@accounter/server': minor
---

Form 973 Part F for a technological enterprise (PTE / SPTE): rows 35 to 37 replace the stage 1
withholding. Base = the taxable income outside sort code 991 less the production attribution P (row
36) and the marketing attribution M (row 37, corporate column), both inputs of the year's profile
(`partFInputs`, the existing fields; per year, not inherited, never derived from the cost of sales).
Row 35 = base × Part D's final nexus ratio (after an override of its row 27), at 6% for a special
enterprise, 7.5% in Area A and 12% elsewhere for a plain one, split by the Area A share for a
distributed enterprise. The non-nexus part, base × (1 − ratio), goes to row 38 with the sort code 991
income. P goes to the preferred rate column when a preferred regime is active too, else to מס
חברות. Without a nexus ratio there is no row 35 default (`973.partF.noNexusRatio`); a loss year or
attributions above the income place nothing in rows 35 to 37; the Part F total still reconciles with
the books. Rows 35 and 37 are `AVAILABLE` for a technological enterprise. New rules:
`973.partF.noNexusRatio`, `technologyDefaultPlaced`, `attributionExceedsIncome`,
`attributionIgnored`, `mixedPreferredAndTechnology`, `attributionOverridden`; `973.partF.technologyRowsPending` is removed.
