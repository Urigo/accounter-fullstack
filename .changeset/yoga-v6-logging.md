---
"@accounter/server": patch
---

Adapt the server to graphql-yoga 6: Yoga's logger is now a `@graphql-hive/logger` `Logger` (still
written as single-line JSON records), and Yoga's request id is the one the server already logs. Yoga
now also sends it back as an `x-request-id` response header.
