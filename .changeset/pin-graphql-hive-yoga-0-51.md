---
'@accounter/server': patch
---

Pin `@graphql-hive/yoga` back to 0.51.0. 0.52.0 requires Yoga 6 and logs through `yoga.log`, which
Yoga 5 lacks, so any Hive log that passes its level crashes the server with an unhandled rejection.
