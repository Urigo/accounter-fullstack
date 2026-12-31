---
'@accounter/israeli-payroll-forms': minor
'@accounter/server': patch
'@accounter/client': patch
---

The credit points after a discharge from the army depend on the length of the service. A tax profile
without the months of service gives none, and until now nothing said so:

- The payslip warns about it, in the months in which the discharge could still give points or make up
  for earlier months of the tax year. No amount changes.
- The tax profile form says that the months are needed, once a discharge date is entered.
- The Form 101 draft leaves the start of service for the employee to write. It used to print the
  discharge date there. In `Form101Data`, `dischargedSoldier.serviceStart` is optional.
