---
'@accounter/server': patch
'@accounter/client': patch
---

Agent feedback now has a page: super admins get an "Agent Feedback" link in the sidebar, badged
with the count of new notes, that lists what agents sent through `accounter_feedback` for every
business the viewer belongs to and lets them acknowledge, close, dismiss or reopen each note.
`AgentFeedback` gains `businessId`, the business a note was sent for, so a status change can be
sent to that business.
