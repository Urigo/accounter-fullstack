---
'@accounter/server': minor
---

Edit and remove discussion messages:

- `editDiscussionMessage` replaces a message's text and marks it as edited
  (`DiscussionMessage.editedAt`). `removeDiscussionMessage` erases its text from the database and
  leaves a removed marker in its place (`DiscussionMessage.removedAt`), so the replies around it keep
  their place; removing the first message keeps the discussion. Removing a removed message changes
  nothing; editing one is refused.
- Only the message's author may do either (`DiscussionMessage.isMine`). A message an assistant wrote
  counts as its member's own, and keeps its assistant mark. Neither mutation is open to assistants.
