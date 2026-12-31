---
'@accounter/server': patch
'@accounter/client': patch
---

Employees can report on My payroll that they had no days off in a month, or confirm the days that
their employer entered. The payroll month shows who has not reported yet, and the owner approves all
the reports that are waiting from there. The page no longer says that days count only once they are
approved: the calculation counts them as soon as they are submitted. The API lists who has not
reported in `unreportedWorkers` of `payrollPreview`.
