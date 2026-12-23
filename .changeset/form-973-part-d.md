---
'@accounter/server': minor
---

Form 973 Part D and the nexus ratio. `Report973.partD` computes the R&D expenses of a technological
enterprise (rows 20 to 26) from the R&D lines of the ledger (sort codes 920 to 925, 930 and 931),
pooling every asset active in the year, and the ratio of row 27 (`nexusRatio`, a fraction from 0 to
1, `min(1, 1.3 × qualifying / total)`). Each ledger line is classified into rows 20 to 24 and Israel
or abroad, qualifying or not, from its counterparty; the report returns the classification table
and the profile accepts row 21 acquisitions, the `unrelatedAbroadQualifying` setting and
classification overrides keyed by charge and tax category (`updateReport973Profile`). Businesses
gain `relatedPartyRelation` and `rndRole` (`updateBusiness`; `UNRELATED` and `DEFAULT` clear them).
The Part D profile is cumulative: overrides of every year up to the report year (the latest entry of a key replaces an earlier one; an entry with no member resets it; `overrideYear` on the classification rows), and each input member inherited from the latest year that stores it (`effectivePartDInputs`; a stored empty acquisition list stops the inheritance). Each row 21 acquisition has a year. Part D uses the form's six-column grid for rows 20 to 26 (row 25 in the three qualifying columns). New warnings: `973.partD.notComputed`, `booksMismatch`, `openingYearsDiffer`, `directRelated`, `poolGap`, `openingYearTooLate`, `negativeCell`, `qualifyingRowsDiffer`, `973.partD.unavailable`;
errors and infos are listed in the rule table of `docs/form-973/knowledge.md`. The compliance
report's R&D classification moved to `reports/helpers/rnd-classification.helper.ts` (no change in
behaviour). Regulation 10 (the 2017 to 2021 transitional pooling) is not covered. Migration
`2026-12-18T15-00-00.form-973-part-d-classification` adds the two business columns and the
profile columns.
