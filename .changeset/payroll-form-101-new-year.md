---
'@accounter/israeli-payroll-forms': minor
'@accounter/server': patch
---

The pre-filled Form 101 is ready for a new tax year:

- A year without a tax profile takes the facts of the latest earlier year: marital status, children,
  other income and requests for credit. The form says which year they are of, and asks the employee to
  check them. Reserve days, tax coordination certificates and requests for a credit that has run out
  are not carried over. Payroll itself still needs a tax profile of its own year.
- A worker with another income gets the form, which used to fail. The kind of income is ticked when
  the form has one of the same name, and otherwise left for the employee.
- The start of work in the tax year is 1 January for a worker who started in an earlier year.
- Without a tax profile, "no other income" stays unticked. Where credit points are claimed is ticked
  only for a worker who has another income.

In `Form101Data`, `otherIncome.hasOtherIncome` is optional, `otherIncome.types` is no longer required,
`creditPointsAgainst` has no default, and `factsFromYear` is new.
