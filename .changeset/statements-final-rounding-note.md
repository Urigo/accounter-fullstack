---
'@accounter/server': minor
'@accounter/client': patch
---

- **Annual financial statements**: when the final copy of a year differs from the draft only by
  rounding, the page says so in a plain line. Before, it said nothing. It is not a warning or a
  failed check, and the year need not be finalized again. In the API:
  `FinancialStatements.differsFromFinalByRounding`.
