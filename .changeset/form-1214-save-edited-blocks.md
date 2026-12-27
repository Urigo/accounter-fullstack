---
'@accounter/client': patch
'@accounter/server': patch
---

Form 1214 page: a save sends only the profile blocks that were edited, so it no longer writes back a
stale copy of a block someone else changed; a flag stored as an explicit false is kept. A company
detail the books do not have reads "Not reported" instead of "From the books". The annual-audit
setup step links a preparer issue to part ה, a bank-account issue to part ב and a qualifying-company
issue to part א (new target `REPORT_1214_PREPARER`).
