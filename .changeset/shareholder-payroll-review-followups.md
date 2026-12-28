---
'@accounter/server': patch
'@accounter/client': patch
---

Form 1214 shareholder salaries from payroll: a worker's salary is reported on one shareholder row
only, workers that share a shareholder's ID number are added up with a warning, placeholder and
all-zero ID numbers match no worker, and a negative payroll total blocks the file with an error
that names the shareholder row and the months. Copying shareholders from the previous year no
longer copies its salaries and other payments. The salary hints in the shareholders table belong to
the saved list and are hidden while its rows, ID numbers or linked businesses are being changed.
