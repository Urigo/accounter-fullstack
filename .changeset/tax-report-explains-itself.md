---
'@accounter/server': minor
'@accounter/client': minor
---

Every row of the tax report now opens to explain itself: what it means and how it is computed. A
computed row also lists the amounts that add up to it, for the reported year and the years beside
it. A row made of ledger records opens to its sort codes, for the reported year, and the tax rates
and the salary excess expenses, which are single amounts, have words only. The amounts come from the
tax computation itself, in the new field `TaxReportYear.explanations`. No figure of the report
changes.
