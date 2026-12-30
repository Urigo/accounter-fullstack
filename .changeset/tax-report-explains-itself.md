---
'@accounter/server': minor
'@accounter/client': minor
---

Every row of the tax report now opens to explain itself: what it means, how it is computed, and the
amounts that add up to it, for the reported year and the years beside it. The amounts come from the
tax computation itself, in the new field `TaxReportYear.explanations`. No figure of the report
changes.
