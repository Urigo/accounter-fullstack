---
'@accounter/client': patch
---

Issue Monthly Documents is redesigned and reads through Relay. It shows one month at a time: which
clients with a contract are still to be billed, which were billed and with which documents, and which
are not billed that month and why. A month billed twice is pointed out, a contract that cannot be
billed no longer fails the whole list, and yearly contracts are listed in the month their term
starts. The header's next deadline now includes the documents to issue, due on the 1st of the month,
and keeps it until they are all issued.

Every document is now reviewed before it is issued, wherever that starts: each one as it will be
sent, who it is emailed to and what the server found about it. What was issued already is left out,
warnings have to be ticked off, and the button works only after the review was on the screen for a
second, so a double click cannot send anything. When no answer comes back, the app says that it is
not known yet whether the document was issued, and "Look in Green Invoice" finds out.

Issuing a single document emails the client when that is ticked. Before, no email was sent.

A section that reads through Relay now waits for its own answer. When another request brought the
same object first, with fewer fields, the section could open on those alone and fail.
