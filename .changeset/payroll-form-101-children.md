---
'@accounter/israeli-payroll-forms': minor
'@accounter/server': patch
'@accounter/client': patch
---

Form 101 lists the employee's children, and says that it is a draft:

- Section ג has the children who have not turned 19 in the tax year, with their birth date, custody
  and child allowance from the tax profile. It used to say that there were none. Accounter does not
  store their names or ID numbers, so the employee writes those: `name` and `id` of a child are now
  optional in `Form101Data`.
- Without a tax profile for the year the form says that nothing is known about children, instead of
  that there are none.
- The requests for tax credits count the same children, so an older child no longer ticks one.
- The form, the "Tax forms" card and the "Forms" menu call it a pre-filled draft. The employee copies
  it to the Tax Authority's official form, which the card links to, and signs that one.
