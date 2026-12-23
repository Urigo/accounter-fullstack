---
'@accounter/server': patch
---

Take the `Logger` class from GraphQL Yoga instead of a direct `@graphql-hive/logger` dependency, so
its version is always the one Yoga uses.
