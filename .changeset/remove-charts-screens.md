---
'@accounter/client': patch
'@accounter/server': patch
---

Remove the two chart screens (`/charts` and `/charts/monthly-income-expense`): the balance report
shows the same figures. Old links open the balance report on their dates. The `incomeExpenseChart`
query is removed with them.
