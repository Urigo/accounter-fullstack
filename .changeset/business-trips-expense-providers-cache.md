---
'@accounter/server': patch
---

Continue #4868 for the five business-trips expense providers (`accommodations`, `car-rental`,
`flights`, `other`, `travel-and-subsistence`): clear their DataLoader caches **after** the update,
delete and insert writes resolve.

- `update*` reads the pre-write expense first to learn its id and business-trip id, runs the
  update, then clears both the pre-write and returned rows' by-id/by-trip loader keys.
- `delete*` reads the pre-write expense before the delete, then clears its by-id and by-trip keys
  after the write resolves.
- `insert*` clears the returned row's by-id/by-trip cache keys after the insert resolves.
- `invalidateById` now shares the same `clearExpenseCacheKeys` helper.
