---
'@accounter/server': patch
---

Test only: the 6111 report test no longer deletes sort codes that other tests use at the same time,
and the statement-budget tests try again before failing on a read that was split by timing.
