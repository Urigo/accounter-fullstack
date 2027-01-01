---
'@accounter/client': patch
---

Issue Monthly Documents is redesigned and reads through Relay. It shows one month at a time: which
clients with a contract are still to be billed, which were billed and with which documents, and which
are not billed that month and why. A month billed twice is pointed out, a contract that cannot be
billed no longer fails the whole list, and yearly contracts are listed in the month their term
starts. The header's next deadline now includes the documents to issue, due on the 1st of the month,
and keeps it until they are all issued.

A section that reads through Relay now waits for its own answer. When another request brought the
same object first, with fewer fields, the section could open on those alone and fail.
