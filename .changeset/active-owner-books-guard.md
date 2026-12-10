---
'@accounter/server': patch
---

Internal refactor, no behaviour change: the three guards that read session-scoped books only for the
active business (the form 1214 amounts, the form 901א cross-check against form 6111, and the 6111
tax-rate check) now share one helper, `withActiveOwnerBooks`. It returns a neutral outcome (loaded,
skipped because the owner is not the active business or there is none, or failed) and each report
keeps its own issues and messages.
