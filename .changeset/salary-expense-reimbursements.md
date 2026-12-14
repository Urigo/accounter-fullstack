---
'@accounter/server': patch
'@accounter/client': patch
---

Expenses refunded to an employee with a salary (החזר הוצאות): a salary charge can record which
expense charges its transfers refunded, per employee. The salary charge page lists each employee's
expenses still owed by other charges and records one as refunded there. With the link, the payroll
check expects the net salary plus the refund, the salary ledger splits the batch by it and lets the
employee stay open by exactly the refund, and the expense charge lets the employee stay open. A
payroll run's refund lines are linked automatically when the employee's open expenses come to them.
