---
'@accounter/server': patch
'@accounter/client': patch
---

Forms 1322 and form 1323 cannot be finalized while the file of form 1214 cannot take them, for example
when form 1323 does not say whether foreign tax was refunded. A final copy can no longer be changed, so
the form would be missing from the file for good. The message says what to fix, and giving a reason does
not help. Checks that fail can still be passed with a reason.
