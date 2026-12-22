---
'@accounter/server': patch
---

Match the rows of a DataLoader batch to its keys through an index instead of searching the rows for
every key. A batch reaches thousands of keys (the balance report loads one per charge), and the old
search grew with keys times rows; on a large database the balance report now answers about 30%
faster. Batch functions use the new `findByKeys` and `filterByKeys` helpers, which return exactly
what the `find` and `filter` versions did.
