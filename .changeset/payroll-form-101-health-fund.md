---
'@accounter/israeli-payroll-forms': minor
'@accounter/server': minor
'@accounter/client': minor
---

A worker's profile has their health fund (קופת חולים), and Form 101 prints it. Until it is filled in,
the form leaves the line empty for the employee, where it used to say that they are not a member of
any health fund.

- `Worker.healthFund` is one of the four funds, or `NONE` for somebody who is not a member. It is null
  when it is not known. `updateWorker` takes it.
- In `Form101Data`, `employee.healthFund` is optional.
