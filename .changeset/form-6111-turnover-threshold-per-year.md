---
'@accounter/server': patch
'@accounter/client': patch
---

Form 1214: the turnover above which form 6111 is due (the amount printed next to 834) is now kept
per tax year in the 1214 profile, instead of being fixed in the code. A year that stores none uses
the latest earlier year that has one, stored or printed on its form, and the report says so. The
declarations editor shows the amount in use and lets the user set the year's own. New fields:
`Report1214Declarations.form6111TurnoverThreshold`, its input, and
`Report1214Profile.form6111TurnoverThreshold` (the amount in use, the year it comes from and its
source).
