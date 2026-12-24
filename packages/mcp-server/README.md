# @accounter/mcp-server

Remote MCP (Model Context Protocol) server that gives AI assistants Accounter's GraphQL API through
four tools: `accounter_search`, `accounter_query`, `accounter_mutate` and `accounter_feedback`. What
an agent may do is decided by the GraphQL server, not here. The design, the reasons for it and what
it costs are in [`docs/agent-api`](../../docs/agent-api/README.md); this file is the reference for
the server itself.

- [`docs/agent-api`](../../docs/agent-api/README.md) — the design
- [Connect Accounter to your AI assistant](../../docs/agent-api/connect-your-ai-assistant.md) — the
  guide for users: every assistant, step by step
- [`docs/connecting-clients.md`](./docs/connecting-clients.md) — the same for operators: how clients
  sign in at Accounter, how to move over from Auth0, and the record of the Auth0 apps
- [`docs/operations-runbook.md`](./docs/operations-runbook.md) — incident handling, metrics, log
  queries, rollback
- [`docs/local-development.md`](./docs/local-development.md) — a local server behind a tunnel, as a
  custom connector

This server started with one tool per capability (`accounter_search_charges` and 43 more). Those
tools are gone: the four above reach everything they did, and what the GraphQL schema gains later,
without a change here. [`docs/spec.md`](./docs/spec.md),
[`docs/implementation-blueprint.md`](./docs/implementation-blueprint.md),
[`docs/todo.md`](./docs/todo.md),
[`docs/connector-gaps-and-decisions.md`](./docs/connector-gaps-and-decisions.md) and
[`docs/owner-scoping-review.md`](./docs/owner-scoping-review.md) were written for them. They are
kept as the record of how the transport, the sign-in and the tenant scoping came to be, and each
says so at its top.

## Tools

| Tool                 | What it does                                                                                             |
| -------------------- | -------------------------------------------------------------------------------------------------------- |
| `accounter_search`   | Finds what the API offers for a task: a slice of the schema as SDL, ready-made operations and notes.     |
| `accounter_query`    | Runs one GraphQL query: written by the agent, or a ready-made operation by name.                         |
| `accounter_mutate`   | Runs one GraphQL mutation, with `dryRun`, `atomic` and `confirm`. Offered with `MCP_ENABLE_WRITE_TOOLS`. |
| `accounter_feedback` | Sends the Accounter team a note about what was missing, misleading or took too many calls.               |

The server's instructions (built per caller, naming the caller's businesses) send a model to them.
The code is in `src/native/`:

- **Nothing about a capability lives here.** There is no tool, input schema or description per query
  or mutation, so a field added to the GraphQL schema is searchable and usable without a change to
  this package. Search is served by the GraphQL server (`/graphql/schema`), and the ready-made
  operations and notes are its catalog.
- **No rule that matters lives here either.** This server forwards the caller's token and the
  business scope, and adds the `X-Agent-Client` header. Which mutations an agent may call
  (`@agent`), dry runs, all-or-nothing batches, the confirmation of destructive changes and the
  operation limits are enforced by the GraphQL server for every agent client.
- **What this server adds** is what a model needs and a browser does not: results as compact text
  (`encode.ts`), `reduce` to count, total and group a list before it is returned (`reduce.ts`),
  `each` to run one operation for up to 200 sets of variables in one call (`document.ts`), files as
  `$file` values (`files.ts`), pictures in a query result as MCP images (`images.ts`), `business` by
  name (`business.ts`), and the server's errors, previews and confirmations in the tools' own terms
  (`render.ts`).

`MCP_ENABLE_WRITE_TOOLS` is **off by default**: without it `accounter_mutate` is neither listed nor
callable, and a call to it is answered like a call to a tool that does not exist.
`MCP_TOOL_ALLOWLIST`, when set, narrows the tools further; it can hide `accounter_mutate` but never
turn it on.

[`bench/agent`](bench/agent/README.md) measures what a set of real tasks costs an agent through
these tools.

## How a call runs

`tools/call` runs the same steps for every tool (`src/tools/execute.ts`):

1. **Input validation.** Unknown fields are refused, not ignored.
2. **The business.** `accounter_query` and `accounter_mutate` take `business`: a name or an id of
   one of the caller's businesses, or `"all"` for a query. A caller with one business can leave it
   out. A caller with several is told which they have when they do.
3. **Policy** (`src/tools/policy.ts`). The businesses asked for must be among the caller's
   memberships, the tools that touch data need at least one, and a mutation needs exactly one.
4. **Rate limit** (`src/rate-limit/`), an in-memory fixed window keyed by **user + tool**, checked
   before anything is sent upstream. Configured with `MCP_RATE_LIMIT_CONFIG`
   (`{"windowMs":60000,"max":60}` by default).
5. **Audit line.** `accounter_mutate` logs an `audit: true` line before it sends anything, so a call
   that then times out still leaves a record that it was attempted.
6. **The handler**, which sends the operation to the GraphQL server.

Every failure goes through one error taxonomy (`src/errors/taxonomy.ts`): `VALIDATION_ERROR`,
`AUTHENTICATION_ERROR`, `AUTHORIZATION_ERROR`, `UPSTREAM_ERROR`, `TIMEOUT_ERROR`,
`RATE_LIMIT_ERROR`, `INTERNAL_ERROR`. Unexpected errors become a sanitized `INTERNAL_ERROR`: stack
traces and internal details are never returned.

**Answers are text.** A result is one text block, written for a model to read: there is no
`structuredContent` and no `outputSchema`, because a client that is given both shows the model one
of them and which one is the client's choice. An error is text too, with `isError: true`: the code
and the message on the first line, one line per refused field, whether the same call can be tried
again, and a reference (`(ref <correlation id>)`) to quote when asking about it. An error of the
GraphQL server itself (a validation error, a refusal, a partial result) is shown in the server's own
words, with the definition of the type it is about where the server sent one.

## Upstream GraphQL server

This server reaches the Accounter GraphQL server in two ways.

**The operations a model runs** go through `src/native/upstream.ts`, which hands the response back
whole (data, errors and extensions), because an agent that wrote the operation needs the server's
own words to fix it. Every request carries the correlation id, the caller's `Authorization` bearer
token, the resolved business scope as `x-business-scope`, and `X-Agent-Client`, which is what makes
the GraphQL server hold the request to its rules for agents.

Both ways also send `X-MCP-Server-Secret` (`src/upstream/fetch.ts`) when `MCP_SERVER_SECRET` is set.
The GraphQL server takes a token of an assistant only together with it, so a token that leaks from
an assistant opens nothing when it is sent to the API directly.

- A **query** is retried (twice at most) on a network failure or a 5xx, never on a 4xx or a
  GraphQL-level error. A **mutation** is never retried.
- An operation gets the long budget, `GRAPHQL_UPSTREAM_LONG_TIMEOUT_MS`: an operation an agent
  composed can be as heavy as a report, and the long budget costs nothing when the answer is quick.
  A query that used it up is not sent again. A mutation that timed out says that it may still be
  running, and to read the data back before sending it again.
- Schema search and the operations catalog get the ordinary budget, `GRAPHQL_UPSTREAM_TIMEOUT_MS`.
  The catalog is kept for five minutes.
- A file goes as a GraphQL multipart request: at most 10 files per call, 256 KB each and 512 KB in
  all once decoded.

**The membership lookup** that precedes every call goes through a small read-only client
(`src/upstream/graphql-client.ts`): the ordinary budget, bounded retries on transient failures, the
same header propagation, sanitized errors, and a refusal to send anything that is not a query.

## Identity & tenant scope

A verified token is mapped to an `McpAuthContext` — `userId`, `roles` (token scopes), business
`memberships`, and a `defaultReadScope` (every business the user belongs to). Memberships are
resolved from the Accounter GraphQL server by forwarding the caller's bearer token to a dedicated
`myMemberships` query (`src/upstream/memberships.ts`) — never derived from token claims — so tenant
membership is always authoritative from the server's database. That lookup is also what ends a
connection at once: when the user has disconnected the assistant, or revoked the access token, the
GraphQL server answers it with a `401`, and the assistant gets a `401` that makes it sign in again.
Someone who belongs to no business yet can connect; the instructions tell the model that there is
nothing to read. The membership source is a pluggable seam (`MembershipSource`) for testing. A
business a call names is resolved against the user's memberships: one outside them is refused, never
silently dropped. These shapes and rules mirror the server package's tenant-isolation model
(`packages/server/src/shared/helpers/auth-scope.ts`).

**RLS upstream is the enforcement point.** The resolved scope is forwarded with every operation as
the `x-business-scope` header, which the Accounter server turns into `app.current_business_scope`
and applies through row-level security. The check here is the _first_ gate, not the only one: it
refuses a business the caller does not act for early, with a message that lists the ones they do,
but the database is what actually constrains the rows.

The context is built once in `execute.ts`, where the resolved scope is known, and handlers receive
it as `context.upstream`. A handler therefore cannot forget to forward the scope.

Two deliberate exceptions:

- **The membership bootstrap is never scoped.** `myMemberships` is the query that _discovers_ the
  scope, so scoping it would be circular, and a stale or unknown id would fail the whole request at
  authentication time rather than returning an empty list.
- **An empty scope sends no header at all.** Upstream reads an absent `x-business-scope` as "all of
  the caller's memberships", so emitting an empty header would widen the scope rather than narrow it
  — the exact opposite of the intent.

## Signing in

This server issues no tokens; it checks them (`src/auth/verifier.ts`). It accepts three kinds:

| Token                                                                       | Accepted when             | Checked                                                                                         |
| --------------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------- |
| Issued by Accounter's own authorization server (part of the GraphQL server) | `AUTH_PUBLIC_URL` is set  | Here: signature, issuer, expiry, and that it is for `<MCP_PUBLIC_BASE_URL>/mcp`. Then upstream. |
| A personal access token (`acct_pat_…`) from the user's account page         | always                    | Upstream only: the membership lookup that starts every request fails for one that is not good.  |
| Issued by Auth0                                                             | `AUTH0_ISSUER_URL` is set | Here: signature, issuer, expiry and `AUTH0_AUDIENCE`. Then upstream.                            |

With both `AUTH_PUBLIC_URL` and `AUTH0_ISSUER_URL` set, new connections sign in at Accounter and
those made with Auth0 keep working. How clients register and what users see is in
[`docs/connecting-clients.md`](./docs/connecting-clients.md); how the authorization server works,
and its threat model, in
[`docs/architecture/authentication.md`](../../docs/architecture/authentication.md).

### OAuth discovery

`GET /.well-known/oauth-protected-resource/mcp` serves an
[RFC 9728](https://www.rfc-editor.org/rfc/rfc9728) protected-resource metadata document so clients
can discover the authorization server. The root path `GET /.well-known/oauth-protected-resource`
serves the same document for clients that probe the origin; the 401 `WWW-Authenticate` pointer uses
the path-suffixed URL.

```json
{
  "resource": "<MCP_PUBLIC_BASE_URL>/mcp",
  "authorization_servers": ["<AUTH_PUBLIC_URL>"],
  "scopes_supported": ["accounter:read", "accounter:write"],
  "bearer_methods_supported": ["header"]
}
```

It names one authorization server: Accounter's when it is configured, otherwise Auth0's
(`AUTH0_ISSUER_URL`, and then without `scopes_supported`).

The document is fully config-driven (no hardcoded URLs). `bearer_methods_supported: ["header"]`
signals that tokens are accepted only via the `Authorization` header, never query params.

## Observability

Every request is assigned a `requestId` and a `correlationId` (the latter inherited from an inbound
`X-Correlation-Id` header when present, otherwise generated). The correlation id is echoed back on
the response and propagated upstream via the `X-Correlation-Id` header on every GraphQL call.
Structured JSON logs are emitted at request start and completion, carrying `requestId`,
`correlationId`, `method`, `route`, and — on completion — `status` and `latencyMs`. Completion logs
also carry `responseCompleted`/`aborted` (a client that hung up mid-response) and `uptimeSeconds`,
and `request started` carries `msSinceLastRequest` (idle gap; absent on a process's first request) —
so idle spin-downs, cold starts, and client-side disconnects are visible from the logs. Secrets and
authorization headers are never logged.

### Metrics

An in-memory metrics registry (`src/observability/metrics.ts`) records operational telemetry per
process (labels never carry PII — only tool names, outcome classes, and error categories):

- **`requestsTotal`** — request counter keyed by `"<tool>|<outcome>"`, where outcome is `success` or
  one of the taxonomy-derived error classes (`validation_error`, `authentication_error`,
  `authorization_error`, `rate_limited`, `upstream_error`, `timeout_error`, `internal_error`).
- **`latencyMs`** — a latency histogram with per-bucket (non-cumulative) counts in ms plus an `+Inf`
  overflow bucket, alongside running `count`/`sum` totals.
- **`authFailuresTotal`** — auth failure counter keyed by reason (`missing_token`, `expired_token`,
  `invalid_token`). `expired_token` (a live token that aged out) is metered separately from
  `invalid_token` (bad signature/issuer/audience) so "clients should refresh" is distinguishable
  from "tokens are misconfigured/abused".
- **`upstreamErrorsTotal`** — upstream failure counter keyed by category.
- **`rateLimitedTotal`** — total rate-limited requests.
- **`labeledTotals`** — tool-contributed usage counters, keyed by counter name then label (see
  [Usage logging](#usage-logging)). Distinct labels per counter are capped, with new labels beyond
  the cap folded into `__other__`, because some labels derive from caller input.

A snapshot is exposed at `GET /metrics`:

```bash
curl http://localhost:3100/metrics
```

### Handshake logging

Every `initialize` emits one structured line tagged `event: "mcp_initialize"`, carrying
`clientName`, `clientVersion`, `requestedProtocolVersion`, `servedProtocolVersion`,
`protocolVersionMismatch`, `clientCapabilities` (names only) and the usual `userId` /
`correlationId`.

This exists because a client's handling of tool results changed underneath this connector once and
the server had no record of it — the change had to be reconstructed from the _client's_ own logs.
`clientInfo` is what dates such a change, and `protocolVersionMismatch` is the one field worth
alerting on.

The line is emitted from `dispatchMcpRequest`, not from the `case 'initialize'` that builds the
response: `handleRpcRequest` is the pure, env-free half and receives neither the caller nor the
correlation id. `describeInitializeParams` does the parsing and is deliberately total — `params` is
`unknown` off the wire, so a malformed handshake still produces a line rather than an exception. A
client sending something the server cannot parse is precisely the event worth seeing. Caller-derived
fields are merged _beneath_ the canonical ones, so a client cannot attribute its call to another
user by putting `userId` in `clientInfo`, and `clientInfo` strings are clipped before they reach the
log.

### Protocol eras (dual-era server)

This server answers both MCP eras on one endpoint, choosing per request exactly as the spec
prescribes: **a request carrying modern per-request `_meta` gets modern semantics; anything else —
an `initialize` handshake included — gets legacy.**

|                  | Legacy                        | Modern                                                                                  |
| ---------------- | ----------------------------- | --------------------------------------------------------------------------------------- |
| Opens with       | `initialize`                  | per-request `_meta` protocol version                                                    |
| Revision served  | `2025-06-18`                  | `2026-07-28`                                                                            |
| Discovery        | `initialize` result           | `server/discover`                                                                       |
| Result shape     | as before                     | `resultType: "complete"`, `_meta.serverInfo`, cache hints on `tools/list`               |
| Framing failures | JSON-RPC error inside a `200` | `400` (`-32020` header mismatch, `-32022` unsupported version) / `404` (unknown method) |

**The legacy path is byte-for-byte unchanged, and that is a hard requirement rather than an
aspiration.** A dual-era client decides which era a server speaks from the shape of its replies, so
a legacy answer that drifted even slightly would stop the fallback every current client depends on.
The two eras share `dispatchToolMethods` so they cannot answer the same tool call differently, and a
test diffs legacy responses against the pre-change output to prove it.

The HTTP status is part of the contract, not decoration: a dual-era client reads _the body of a
`400`_ to decide whether a server is modern. Flattening those to `200` — which is what the legacy
path does with every error — would read as "not a modern server" and send the client back to the
handshake.

`server/discover` advertises only modern revisions. Listing the legacy one would invite a client to
"choose" a version that has no per-request `_meta` to speak it with.

### Modern-era probe detection

The connector implements a handshake-based protocol revision. The current revision removed
`initialize` entirely, so a client that moved there completely would stop handshaking — and
`mcp_initialize` would go _quiet_ rather than change, leaving failing calls as the first symptom.

A dual-era client tries a modern request first and falls back on the response, so that attempt is
the available warning. Any request carrying `MCP-Protocol-Version` that disagrees with what we
serve, a per-request `_meta` protocol version, or the modern-only `server/discover` method emits one
`event: "mcp_modern_probe"` line at `warn`. Silence is the normal state; a line means a client is
moving.

It is **observation only, and that is load-bearing**: era detection keys off what a server returns,
so answering `server/discover` — or anything else that makes us look modern — would stop the
fallback currently keeping every client working. A test asserts responses are byte-identical whether
or not a probe was detected.

### Usage logging

Operational telemetry answers "is it healthy"; usage telemetry answers "what are callers trying to
do". Every completed tool call emits exactly one structured log line tagged `event: "tool_call"` —
including calls rejected by validation, policy, or the rate limiter — carrying `tool`, `outcome`,
`latencyMs`, `userId`, `correlationId` and `businessScopeSize`. The request-level logs cannot carry
this: every MCP call is the same `POST /mcp`.

A tool can enrich its own line through the optional `observe` hook on its `ToolDefinition`
(`src/tools/registry.ts`). The hook is pure, guarded against throwing, and deliberately separate
from what is returned to the caller. Tool-supplied fields are merged _beneath_ the canonical ones,
so a tool cannot misreport its own name, outcome, or caller.

`accounter_search`, `accounter_query` and `accounter_mutate` use it to say what a call was, without
its content: `operation` (the name of a ready-made operation, when one was used), `rootFields`,
`requests` (how many requests the call became), `eachCount`, `reduced`, `windowed`, `resultChars`,
`graphqlErrorCodes`, and for a mutation `dryRun`, `atomic`, `confirmed` and `confirmationRequested`.
Variables, selection sets and results are never logged. The line of `accounter_mutate` is the
complement to the `audit: true` line it emits _before_ anything is sent: the audit line says a
change was attempted, in which business and by whom; this one says how it ended. What a mutation
changed is in the GraphQL server's own request log, which records the agent client and the mutation
fields.

See [`docs/operations-runbook.md`](./docs/operations-runbook.md) §3.1 (handshake), §3.2 (modern-era
probes) and §3.3 (tool calls) for the full field references and the `jq` extraction recipes.

### Tracing (OpenTelemetry → Grafana Tempo)

The MCP server emits OpenTelemetry traces over OTLP/HTTP to the same Grafana Tempo backend as the
main Accounter server, using the same `OTEL_*` configuration conventions (see
[Configuration](#configuration)). Tracing is **off by default** and enabled with `OTEL_ENABLED=1`
plus an `OTEL_EXPORTER_OTLP_ENDPOINT`.

Spans come from two sources:

- **Auto-instrumentation** (`@opentelemetry/auto-instrumentations-node`): the incoming `POST /mcp`
  HTTP server span, and the outbound `fetch` client spans for upstream GraphQL calls (via the
  `undici` instrumentation).
- **Manual spans** (`src/observability/tracing.ts`, `withSpan`): token verification (`auth:verify`),
  tool execution (`tool:<name>`), and each upstream GraphQL call (`upstream:graphql`). Each carries
  the business-level `accounter.correlation_id` attribute. The `withSpan` signature is unchanged, so
  call sites did not move — and when OTEL is disabled it resolves to the API's no-op tracer at
  effectively zero cost.

The SDK is started from a `--import` preload (`src/bootstrap-telemetry.ts`) so instrumentation
patches `node:http`/`fetch` before the app loads, and flushed on graceful shutdown.

#### Linking MCP traces to the backend

Two mechanisms tie an MCP request to the backend work it triggers:

1. **W3C `traceparent` propagation (the distributed-trace join).** The upstream `fetch` is
   auto-instrumented, so `traceparent` is injected on every upstream GraphQL call and the Accounter
   server's HTTP instrumentation continues the **same trace**. A single Grafana trace therefore
   spans `POST /mcp` → `tool:<name>` → `upstream:graphql` → the backend HTTP/GraphQL/Postgres spans.
2. **`X-Correlation-Id` as a shared, searchable attribute.** The correlation id (inherited from the
   inbound header or generated) is set as `accounter.correlation_id` on the MCP spans and forwarded
   upstream as `X-Correlation-Id`; the backend records the same attribute on its spans (via its
   `correlationIdPlugin`). This lets you pivot from an MCP log line to the backend trace and search
   Tempo by the business-level id.

## Running locally

```bash
# with required env vars set (see Configuration below):
yarn workspace @accounter/mcp-server dev
curl http://localhost:3100/health
# → {"status":"ok","service":"@accounter/mcp-server","version":"…","uptimeSeconds":…}
```

The server handles `SIGINT`/`SIGTERM` by closing connections and exiting cleanly (forcing exit after
a grace period).

To connect an assistant to the production server, see
[Connect Accounter to your AI assistant](../../docs/agent-api/connect-your-ai-assistant.md) (users)
and [`docs/connecting-clients.md`](./docs/connecting-clients.md) (operators). To connect a local
server to Claude Desktop as a custom connector — HTTPS tunnel, sign-in, connector fields, and a
troubleshooting table — see [`docs/local-development.md`](./docs/local-development.md). Note that
Claude requires an HTTPS connector URL, so `http://localhost:3100` cannot be used directly.

### Local dev-auth mode (no sign-in)

To drive the tools against a GraphQL server on your own machine without a token, for example from a
local agent, set `MCP_LOCAL_DEV_AUTH_USER_ID` to a `business_users.user_id`. Every `POST /mcp`
request is then served as that user with **no token check**. The membership lookup and every
operation go upstream with `X-Dev-Auth: <user id>` instead of `Authorization`; anything the caller
sends in `Authorization` is ignored and never forwarded.

It is off by default, and the server refuses to start with it unless all of these hold:

- `GRAPHQL_UPSTREAM_URL` is on `localhost`, `127.0.0.0/8` or `::1`, so the header never leaves the
  machine;
- `MCP_PUBLIC_BASE_URL` is on one of those hosts too, so the server is not published as a connector;
- `NODE_ENV` is not `production`.

With it on, the server listens on `127.0.0.1` only and logs a warning plus a banner at startup. The
upstream honours `X-Dev-Auth` only when it runs with `ALLOW_DEV_AUTH=1`. `yarn local:tenant` (repo
root) creates a local tenant and prints a user id and the command to start that server.

```bash
MCP_PUBLIC_BASE_URL=http://localhost:3100 GRAPHQL_UPSTREAM_URL=http://localhost:4000/graphql \
  AUTH_PUBLIC_URL=http://localhost:4000 MCP_SERVER_SECRET=for-local-development-only-change-me \
  MCP_LOCAL_DEV_AUTH_USER_ID=1bb10fc7-90de-5fe9-9e2a-102fb80b9bee \
  yarn workspace @accounter/mcp-server dev
curl -sX POST http://127.0.0.1:3100/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"accounter_query","arguments":{"query":"query { allTags { id name } }"}}}'
```

The configuration still requires one of the two ways to sign in, but this mode uses neither, so any
well-formed values do.

### MCP endpoint

The transport lives at `POST /mcp` and accepts JSON-RPC 2.0. Requests **must** carry a valid bearer
token in the `Authorization` header (see [Signing in](#signing-in)). A request with no token gets a
`401` pointing at the protected-resource metadata document; a request with an invalid, expired or
revoked token gets a `401` with `error="invalid_token"`. Supported methods: `initialize`, `ping`,
`tools/list`, and `tools/call` (the four tools; the internal `accounter_smoke_ping` tool is
dispatchable by name but is not advertised by `tools/list`). Unknown methods return a deterministic
JSON-RPC `-32601` error; notifications receive `202 Accepted` with no body.

```bash
curl -sX POST http://localhost:3100/mcp -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer <token>' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

## Configuration

Environment variables are validated at startup with a strict schema
([`src/config/env.ts`](src/config/env.ts)). Missing required variables or malformed values cause the
process to exit immediately with a clear error. Secrets are supplied via the environment only.

For local development, copy [`.env.template`](.env.template) to `packages/mcp-server/.env` and fill
in the required values. This package reads only its own `.env`, never the repo root one, and only at
startup. The template documents every variable; the table below is the summary.

| Variable                           | Required | Default                  | Description                                                        |
| ---------------------------------- | -------- | ------------------------ | ------------------------------------------------------------------ |
| `MCP_PUBLIC_BASE_URL`              | yes      | —                        | Public HTTPS origin of this MCP server (used in OAuth metadata)    |
| `GRAPHQL_UPSTREAM_URL`             | yes      | —                        | Base URL of the Accounter GraphQL server the tools call            |
| `AUTH_PUBLIC_URL`                  | one pair | —                        | The GraphQL server's public address, to sign in at Accounter       |
| `MCP_SERVER_SECRET`                | one pair | —                        | Secret shared with the GraphQL server, at least 32 characters      |
| `AUTH0_ISSUER_URL`                 | one pair | —                        | Auth0 issuer/tenant URL, to accept tokens of Auth0                 |
| `AUTH0_AUDIENCE`                   | one pair | —                        | Expected `aud` claim of the tokens of Auth0                        |
| `MCP_SERVER_PORT`                  | no       | `3100`                   | TCP port the HTTP transport listens on                             |
| `MCP_ENABLED`                      | no       | `1`                      | Master kill-switch (`1` on / `0` off)                              |
| `MCP_TOOL_ALLOWLIST`               | no       | `''` (all tools)         | Comma-separated tool names to expose; empty exposes every tool     |
| `MCP_ENABLE_WRITE_TOOLS`           | no       | `0`                      | Offer `accounter_mutate`, the tool that changes data (`1` / `0`)   |
| `AUTH0_JWKS_URL`                   | no       | derived from issuer      | JWKS endpoint; defaults to `<issuer>/.well-known/jwks.json`        |
| `MCP_LOCAL_DEV_AUTH_USER_ID`       | no       | — (off)                  | Local only: act as this user, send `X-Dev-Auth` upstream (below)   |
| `GRAPHQL_UPSTREAM_TIMEOUT_MS`      | no       | `10000`                  | Budget (ms) for the membership lookup, schema search, the catalog  |
| `GRAPHQL_UPSTREAM_LONG_TIMEOUT_MS` | no       | `300000`                 | Budget (ms) for an operation a model runs (a query or a mutation)  |
| `MCP_RATE_LIMIT_CONFIG`            | no       | 60 calls / 60 s          | Per-user, per-tool limit as JSON `{"windowMs": …, "max": …}`       |
| `OTEL_ENABLED`                     | no       | `0`                      | Enable OpenTelemetry tracing (`1` on / `0` off)                    |
| `OTEL_SERVICE_NAME`                | no       | `accounter-mcp-server`   | `service.name` resource attribute                                  |
| `OTEL_SERVICE_NAMESPACE`           | no       | `accounter`              | `service.namespace` resource attribute                             |
| `OTEL_DEPLOYMENT_ENV`              | no       | `NODE_ENV`/`development` | `deployment.environment.name` resource attribute                   |
| `OTEL_EXPORTER_OTLP_ENDPOINT`      | if OTEL  | —                        | OTLP/HTTP traces endpoint (e.g. `http://localhost:4318/v1/traces`) |
| `OTEL_EXPORTER_OTLP_HEADERS`       | no       | —                        | OTLP exporter headers as `key=value,key=value`                     |
| `OTEL_TRACES_SAMPLER`              | no       | `always_on`              | Sampler strategy (`always_on`, `parentbased_traceidratio`, …)      |
| `OTEL_TRACES_SAMPLER_ARG`          | if ratio | —                        | Ratio `0`–`1` for the ratio-based samplers                         |
| `OTEL_STARTUP_STRICT`              | no       | —                        | `true` ⇒ abort the process on a telemetry startup failure          |
| `NODE_ENV`                         | no       | —                        | Default for `OTEL_DEPLOYMENT_ENV`; not validated                   |
| `TEST_ENV_FILE`                    | no       | —                        | Load this file instead of `.env` (shell or test harness only)      |

## Scripts

```bash
yarn workspace @accounter/mcp-server build       # tsc → dist/
yarn workspace @accounter/mcp-server dev         # run entrypoint with tsx (watch)
yarn workspace @accounter/mcp-server lint        # oxlint
yarn workspace @accounter/mcp-server test        # vitest (package-scoped)
yarn workspace @accounter/mcp-server typecheck   # tsc --noEmit
yarn workspace @accounter/mcp-server benchmark   # perf/timeout suite → bench/summary.md
yarn workspace @accounter/mcp-server bench:agent # real tasks through the tools (bench/agent/README.md)
```

## Smoke test

With the required env vars set, and this server and the GraphQL server running
(`yarn workspace @accounter/mcp-server dev`):

```bash
# 1. Health (no auth) → 200 {"status":"ok",...}
curl -s http://localhost:3100/health

# 2. OAuth discovery (no auth) → resource (<base>/mcp) + authorization_servers
curl -s http://localhost:3100/.well-known/oauth-protected-resource/mcp

# 3. Unauthenticated MCP call → 401 with a WWW-Authenticate resource_metadata pointer
curl -si -X POST http://localhost:3100/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | grep -i -E 'HTTP/|www-authenticate'

# 4. Authenticated tool list → accounter_search, accounter_query, accounter_feedback
#    (and accounter_mutate with MCP_ENABLE_WRITE_TOOLS=1; accounter_smoke_ping is
#    dispatchable but intentionally not listed)
TOKEN=acct_pat_an-access-token-from-your-account-page
curl -s -X POST http://localhost:3100/mcp -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

# 5. The handshake → the instructions name the businesses you act for
curl -s -X POST http://localhost:3100/mcp -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":2,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"smoke","version":"0"}}}'

# 6. Search the schema → SDL for tags, and the operations and notes that go with it
curl -s -X POST http://localhost:3100/mcp -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"accounter_search","arguments":{"intents":["list tags"]}}}'

# 7. A query, in one of the businesses from step 5 (leave "business" out if you have one)
curl -s -X POST http://localhost:3100/mcp -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"accounter_query","arguments":{"query":"query { allTags { id name } }","business":"Acme Ltd"}}}'

# 8. Negative check: a business outside your memberships must be REFUSED, not ignored.
#    Expect isError: true and a text that starts VALIDATION_ERROR and lists your businesses.
curl -s -X POST http://localhost:3100/mcp -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"accounter_query","arguments":{"query":"query { allTags { id name } }","business":"00000000-0000-4000-8000-000000000000"}}}'

# 9. Negative check: a mutation through the tool that reads must be refused before it is sent.
curl -s -X POST http://localhost:3100/mcp -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"accounter_query","arguments":{"query":"mutation { addTag(name: \"smoke\") }"}}}'
```

The automated equivalent (with the token check and the GraphQL server replaced) lives in
`src/__tests__/mcp-e2e.test.ts` and runs with `yarn workspace @accounter/mcp-server test`. Signing
in from registration to disconnecting, with this server and the GraphQL server as they are, is
tested in `packages/server/src/__tests__/mcp-connector.integration.test.ts`.

## Troubleshooting

| Symptom                                                                         | Likely cause / fix                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Process exits at startup with `[env] Invalid environment …`                     | A required env var is missing/malformed. The printed report lists each offending key; fix and restart. Required: `MCP_PUBLIC_BASE_URL`, `GRAPHQL_UPSTREAM_URL`, and one of the pairs `AUTH_PUBLIC_URL` + `MCP_SERVER_SECRET` and `AUTH0_ISSUER_URL` + `AUTH0_AUDIENCE`.                                                                                                                               |
| `POST /mcp` returns `401` with no `error`                                       | No bearer token. The `WWW-Authenticate` header points at the metadata document.                                                                                                                                                                                                                                                                                                                       |
| `POST /mcp` returns `401` with `error="invalid_token"`                          | The token failed verification (signature, `iss`, `aud`, expiry), or the user disconnected the assistant or revoked the token. If every token fails, compare the settings: `AUTH_PUBLIC_URL` has to be the same here and on the GraphQL server, whose `MCP_RESOURCE_URL` has to be `<MCP_PUBLIC_BASE_URL>/mcp`.                                                                                        |
| `POST /mcp` returns `500`, and the log says `Authentication required`           | The GraphQL server took the token for nobody's: `MCP_SERVER_SECRET` differs between the two servers.                                                                                                                                                                                                                                                                                                  |
| `/mcp` and `/.well-known/...` return `404` (`/health` + `/metrics` still `200`) | The kill-switch is on (`MCP_ENABLED=0`) — only the MCP transport and its OAuth metadata route are disabled; `/health` and `/metrics` stay up. Set `MCP_ENABLED=1`.                                                                                                                                                                                                                                    |
| Tool result `isError: true`, text starts `UPSTREAM_ERROR`/`TIMEOUT_ERROR`       | The Accounter GraphQL server was unreachable/slow. Check `GRAPHQL_UPSTREAM_URL`, `GRAPHQL_UPSTREAM_LONG_TIMEOUT_MS` (an operation) and `GRAPHQL_UPSTREAM_TIMEOUT_MS` (the membership lookup, schema search). A query is retried on a network failure or a 5xx, not on a timeout of the long budget; a timed-out **mutation** is never sent again, and may still be running upstream, so verify first. |
| Tool result text starts `AUTHORIZATION_ERROR`                                   | The caller has no business memberships. Verify the server-side `business_users` rows. (A refusal by the GraphQL server itself, such as a mutation that is not open to agents, comes back under `Errors:` in the server's own words.)                                                                                                                                                                  |
| Tool result text starts `RATE_LIMIT_ERROR`                                      | Per-`{user, tool}` window exceeded. The text says when the same call can be tried again; or tune `MCP_RATE_LIMIT_CONFIG`.                                                                                                                                                                                                                                                                             |
| `Unknown tool: accounter_mutate`                                                | `MCP_ENABLE_WRITE_TOOLS` is off (the default), or `MCP_TOOL_ALLOWLIST` leaves the tool out.                                                                                                                                                                                                                                                                                                           |
| `Unknown tool: accounter_search_charges` (or another `accounter_*` name)        | A caller still uses one of the per-capability tools this server no longer has. It has to move to the four tools: `accounter_search` finds the operation that replaces the tool it called.                                                                                                                                                                                                             |

## Known limitations

- A result is **bounded**: about 40,000 characters per answer. A longer one is cut at a row boundary
  and says which rows it shows and what to pass to get the next ones. Files are bounded too: at most
  10 per call, 256 KB per file and 512 KB per call once decoded. `each` takes up to 200 entries.
- Rate limiting and metrics are **in-process** (per replica); there is no shared/Redis-backed
  limiter or Prometheus exposition yet (the limiter and metrics are behind swappable seams).
- Tracing is exported to OpenTelemetry/Grafana Tempo (opt-in via `OTEL_ENABLED=1`), but metrics
  remain in-process (`GET /metrics`) and are not yet exported over OTLP.
- Mutations carry **no idempotency key**, so a client that sends again a call it never saw the
  result of can apply it twice. This server never sends a mutation twice itself.
- `X-Agent-Client` narrows what a request may do; it is not a credential. See "What this does not
  claim" in [`docs/agent-api`](../../docs/agent-api/README.md).
