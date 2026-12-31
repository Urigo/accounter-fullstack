---
'@accounter/shaam-uniform-format-generator': patch
'@accounter/server': patch
---

Every uniform format report gets a primary identifier of its own (fields 1004, 1103 and 1153). Until
now all the reports of one process, of every business, carried the same one until it restarted. An
identifier set with `defaultKeyGenerator.setPrimaryIdentifier` holds for the next report only.
