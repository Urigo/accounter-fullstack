---
'@accounter/server': patch
---

Upgrade to graphql-yoga 6 (with `@envelop/core` 6, `@envelop/graphql-modules` 10 and
`@graphql-yoga/plugin-defer-stream` 4):

- Yoga's logger is now a `@graphql-hive/logger` `Logger`, still written as single-line JSON records.
- Yoga's request id is the one the server already logs, and Yoga now sends it back as an
  `x-request-id` response header.
- Yoga 6 logs a `Request processed` summary for every request, which repeats the server's own
  `graphql-operation` line. It is written at `debug`, so the log volume at the default level does
  not change.
