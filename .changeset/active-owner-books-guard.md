---
'@accounter/server': patch
---

Internal refactor, no behaviour change: the three guards that read session-scoped books only for the
active business (the form 1214 amounts, the form 901א cross-check against form 6111, and the 6111
tax-rate check) were first moved to one shared helper. The helper is gone in this release too: the
annual forms now read the books of the business they are for, so none of them needs a guard.
