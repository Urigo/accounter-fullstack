---
'@accounter/server': minor
---

List and search discussions:

- `discussions(filter, first, after)`: the discussions of the businesses the request reads where
  the caller is an owner or accountant, open issues first, then the latest message first, with no
  date range. `openOnly` keeps open issues, `mentionsMe` the discussions that mention the caller
  (open or resolved), and `text` searches every message, replies included. Removed messages never
  match, and through an assistant neither do messages an assistant wrote. A cursor connection of up
  to 200 discussions per request, with `totalCount`.
- `Discussion.charge` links each result to the charge it shows on now.
- The agent catalog has a `searchDiscussions` operation, a note on how discussions attach to
  charges, documents and transactions, and synonyms for comment, question, note and thread.
