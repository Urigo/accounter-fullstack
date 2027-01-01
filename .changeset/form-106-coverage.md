---
'@accounter/server': patch
'@accounter/client': patch
---

A Form 106 says what it leaves out. When it is downloaded, on an employee's own payroll page or from
the "Forms" menu of a worker's page, the page names the months that are over and have no recorded
pay, such as December before its payroll is finalized. Months outside the worker's employment are
not named. A year with no recorded pay is refused in one plain sentence. The API gives the same
months in the `warnings` of `payrollForm`.
