---
'@accounter/server': minor
---

Reply to a discussion:

- `replyToDiscussion` (open to assistants) adds a reply to a discussion of the business the request
  writes to, and returns the whole discussion. A discussion outside the request's businesses is not
  found; one of another of the member's businesses is refused.
- `DiscussionPerson.isFormerMember`: a current member is shown under their name as it is now, a
  former member under the name they wrote with.
- `Document.discussions` and `Transaction.discussions`: the discussions on that one item.
