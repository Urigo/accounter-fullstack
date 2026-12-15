---
'@accounter/client': minor
---

Discussion counters. The "more info" cell of every charge row shows a speech-bubble counter: filled,
with the number of open issues, when the charge or any document or transaction it holds has some;
outlined, with no number, when there are only notes and resolved issues; nothing when there are no
discussions. In All Charges the counter arrives as a deferred part of its own, so the rows and their
slower fields do not wait for it. Inside a charge's details, each document and transaction row has
the same counter; pressing it opens the Discussions section on that item, with the composer set to
it. After any change to a discussion the row's counter is read again.
