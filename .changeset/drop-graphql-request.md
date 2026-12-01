---
'@accounter/email-ingestion-gateway': patch
'@accounter/scraper-app': patch
---

Replace `graphql-request` with a small built-in GraphQL-over-HTTP client

`graphql-request` has had no release since 2025-12 and caps its `graphql` peer range at v16, which
makes it the last dependency blocking the graphql v17 upgrade. It also carries a real v17 defect: it
builds errors with `new GraphQLError(message, error)`, the positional constructor v17 removed, so
server-returned errors would be silently mis-constructed.

Both packages used it only as a thin "POST a query, read `data`/`errors`" wrapper, so each now has a
local `GraphQLHttpClient`. Behaviour is unchanged: a non-2xx status and an HTTP 200 carrying a
GraphQL `errors[]` array both still throw (now `GraphQLHttpError`, exposing `status` and `errors`),
while transport failures and timeouts still propagate untouched so the gateway's retry and timeout
classification works exactly as before.

Codegen for these two packages drops the `typescript-graphql-request` plugin and emits operation
types only, matching how `mcp-server` is already generated — neither package used the generated SDK.
