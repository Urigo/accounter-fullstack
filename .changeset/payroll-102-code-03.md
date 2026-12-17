---
'@accounter/israeli-payroll': minor
'@accounter/israeli-payroll-forms': minor
'@accounter/server': patch
---

Form 102 reports additional payments (convalescence pay, bonuses, wage differences) on their own,
under report code 03, as payroll software files them: the regular report (code 01) has the month's
pay without them. `buildForm102` returns them as `additionalPayments`, `renderForm102Reports`
prints a month's reports in one PDF, and a code 03 report has no income-tax section.

The Bituach Leumi reduced band now applies in full in a partial month (a joiner or a leaver), as
payroll software reports it. `prorateReducedBandInPartialMonth: true` keeps prorating it by
calendar days.
