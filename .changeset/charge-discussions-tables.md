---
'@accounter/server': patch
---

Add the `discussions` and `discussion_messages` tables (with row-level security) and unique `(owner_id, id)` indexes on charges, documents and transactions, for charge discussions.
