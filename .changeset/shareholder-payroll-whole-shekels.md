---
'@accounter/server': patch
---

Form 1214, shareholders: a salary taken from payroll is now in whole shekels. A payroll total with
agorot (travel of 250.55, say) made the report fail validation on a salary cell the user had left
blank, and no file was produced. Each of the two sums is rounded once, after adding up.
