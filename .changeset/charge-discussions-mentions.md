---
'@accounter/server': minor
---

Mention members in discussion messages: write `@[Name](user:<userId>)` in `startDiscussion`, `replyToDiscussion` and `editDiscussionMessage`. The server refuses anyone who is not a current owner or accountant of the discussion's business, writes in each member's current name, and stores whom a message mentions. New query `discussionMembers(businessId)` lists the people who can be mentioned.
