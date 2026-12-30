---
'@accounter/israeli-payroll-forms': minor
'@accounter/israeli-payroll': minor
'@accounter/server': minor
'@accounter/client': minor
---

Form 126 can be sent to the Tax Authority and Bituach Leumi as downloaded. The file follows one that
payroll software wrote and both authorities accepted: visual Hebrew in code page 862
(`encodeReportFile`), yes/no answers as 1 and 2, the children by their section of Form 101, and
fields that were left empty before: the marginal tax rate, the number of pension funds, all the
imputed income, extra pay, the address in its parts, what the credit points are given for, and both
income tax and Bituach Leumi file numbers. The credit points are weighted over the year instead of
added up, and the monthly wages count the imputed income, so they agree with the employees' totals.

The audit screen chooses the report: the final one of the year, or the earlier ones to Bituach Leumi
for the whole year or for January to June, and whether it corrects a report that was already sent.
`payrollForm126File` takes `report` and `correction`.

The income tax part of Form 102 states the wages with the imputed income too, and its Bituach Leumi
part the 11-digit file number.
