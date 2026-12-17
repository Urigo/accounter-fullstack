---
'@accounter/server': minor
---

Resolve, reopen and change a discussion's kind:

- `resolveDiscussion` resolves an open issue and records who resolved it and when
  (`Discussion.resolvedAt`, `Discussion.resolvedBy`, shown under the resolver's stored name once
  they are no longer a member). `reopenDiscussion` opens a resolved issue again. Any owner or
  accountant may do either; a note, or an issue already in that state, is refused.
- `setDiscussionKind` changes a discussion between note and issue, for the member who started it
  only (`Discussion.canChangeKind`). A note turned into an issue is open; an issue turned into a note
  loses its resolution.
- None of the three is open to assistants, and none changes the charge or its accountant approval.
