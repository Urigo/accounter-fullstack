---
'@accounter/client': patch
---

The tax year select of form 1214 now lists the business's years, from the year it started using
Accounter to the current year. A year form 1214 cannot be generated for is shown disabled, with the
reason (no form 1214 layout for that year yet, or the tax year not over yet). A linked year that
cannot be picked falls back to the latest available year, and the notice now says why.
