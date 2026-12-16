---
'@accounter/green-invoice-graphql': minor
---

Move to `@graphql-mesh/transport-connect` 0.13.5 (the renamed `@graphql-mesh/transport-rest`) and `@omnigraph/json-schema` 0.114, which run on graphql 16 and 17 and Mesh's v2 logger.

What changes for callers:

- Path arguments are URL-encoded, and query strings encode spaces as `%20`.
- A non-JSON error response (a 5xx HTML page) throws `Upstream HTTP Error` instead of returning the page as data.
- `format: date` inputs (`fromDate`, `toDate`) are sent as given, `2026-12-16`, not converted to a timestamp.
- At `debug` and `trace`, the client logs each request's method and URL, and no longer headers or bodies.
