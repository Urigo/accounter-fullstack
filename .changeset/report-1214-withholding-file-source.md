---
'@accounter/server': patch
'@accounter/client': patch
---

Form 1214 takes the withholding (deductions) file number from the admin business's withholding tax
company ID, as form 6111 does. It no longer prefers the year's withholding tax annual ID, which is a
payment reference and not the file number. A withholding file number saved in the 1214 profile
still wins.
