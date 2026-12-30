---
'@accounter/israeli-payroll': patch
'@accounter/server': patch
'@accounter/client': patch
---

Form 126 covers the whole year: months that were not paid through a payroll run are taken from their
salary records, in the file and in the summary PDF, and a worker who has only salary records is
included. The fields that salary records do not hold are named, with the workers and months to
check, under the download buttons.

Form 126 also follows the Tax Authority's layout more closely: the taxed part of a severance deposit
is in its own field (40א), only the use of a car is in the car field (27), pay above the Bituach
Leumi ceiling is reported apart from the pay below it (126 and 127), the job type is taken from the
tax profile, and the monthly records count the employer's share of Bituach Leumi. `buildForm126`
includes that share in `months[].nationalInsuranceAndHealth`.
