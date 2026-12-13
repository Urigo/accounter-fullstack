---
'@accounter/server': minor
---

Add the `report973(ownerId, year)` GraphQL query: form 973 (the annual notice for a technological or
preferred enterprise) for Parts A, E and F (rows 36 and 38) and the declaration. It builds the form
from the owner's tax-incentive regimes (fields 2, 3 and 6, the Part E baseline years), the shared
company identity (the same details as forms 1214 and 901א), the salaries (employees and employer
cost in Israel, with the profile baseline taking precedence over the baseline years), the form 973
profile (group figures, field 5 and 7 answers, the declaration and the cell overrides), the form
901א competitiveness test (field 5, "ישיר") and the tax report's taxable income (Part F, reconciled
with the books). Cells come with their stable ID, Hebrew label, footnote, source (computed,
override or input) and computed value, and every finding is an issue with a stable rule ID. The
books are only read for the active business; a skipped or failed read is reported as an issue. A
year the regimes do not require the form for returns `required: false`, with the form still built.
The months of each Part E year that have a salary record are passed to the form, which warns when a
year's figures cover only part of it (`973.partE.partialYear`). Field 3 is left blank, with a
warning, when no regime records the approval status, instead of reading "לא".
