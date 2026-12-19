---
'@accounter/server': patch
---

Mask unexpected errors in `@defer` and `@stream` incremental payloads. Yoga only masks top-level
`errors`, so raw internal messages in `incremental[].errors` could reach clients; the new plugin
runs them through Yoga's `maskError` while deliberate `GraphQLError`s pass through unchanged.
