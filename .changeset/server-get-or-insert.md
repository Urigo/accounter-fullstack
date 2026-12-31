---
'@accounter/server': patch
---

Use `Map.prototype.getOrInsertComputed` (ES2026, in Node.js 26) for the get-or-create caches and
groupings that read a key, create its value when missing and store it. No change in behaviour.
