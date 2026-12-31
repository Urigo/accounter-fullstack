---
'@accounter/server': patch
---

Payroll: salary records are read with an explicit owner filter on top of RLS, and the payroll audit
no longer reports a month as checked when none of its payslips or salary records belonged to the
business's workers. The audit result lists those months in the new `uncheckedMonths` field.
