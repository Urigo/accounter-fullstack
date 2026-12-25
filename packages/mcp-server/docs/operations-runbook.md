# MCP Server — Operations Runbook

Operational reference for the `@accounter/mcp-server` remote connector. Scope is limited to behavior
actually implemented in `packages/mcp-server`. The tools are `accounter_search`, `accounter_query`,
`accounter_mutate` (only with `MCP_ENABLE_WRITE_TOOLS=1`) and `accounter_feedback`; what a query or
mutation may do is decided by the GraphQL server, whose own request log records the agent client and
the mutation fields of every operation.

## 1. Service overview

- **Process**: a single Node HTTP server (`packages/mcp-server/src/server.ts`), started via
  `src/index.ts`. Stateless — no database of its own; all data comes from the Accounter GraphQL
  server over HTTP.
- **Endpoints**:
  - `GET /health` — liveness/readiness (no auth).
  - `GET /metrics` — in-process telemetry snapshot (JSON, no auth).
  - `GET /.well-known/oauth-protected-resource/mcp` — RFC 9728 discovery (no auth); the root
    `/.well-known/oauth-protected-resource` serves the same document as an alias.
  - `GET|POST /mcp` — MCP transport (JSON-RPC 2.0), bearer-authenticated.
- **Kill-switch**: `MCP_ENABLED=0` disables only the MCP transport (`/mcp`) and its OAuth metadata
  routes (all return `404`); `/health` and `/metrics` stay available.
- **Shutdown**: `SIGINT`/`SIGTERM` drains connections, then exits (forced after a grace period).

## 2. Key metrics (`GET /metrics`)

Labels never carry PII — only tool names, outcome classes, and error categories.

| Metric                | Shape                                                                 | Watch for                                                                                                                                                                                                     |
| --------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `requestsTotal`       | counter keyed `"<tool>\|<outcome>"`                                   | Rising `*_error` outcomes; ratio of `success` to errors per tool.                                                                                                                                             |
| `latencyMs`           | histogram (per-bucket counts + count/sum)                             | p95/p99 drift; `sum/count` mean latency creeping up.                                                                                                                                                          |
| `authFailuresTotal`   | counter by reason (`missing_token`, `expired_token`, `invalid_token`) | `expired_token` = live tokens aging out (clients should refresh); `invalid_token` = bad signature/issuer/audience → misconfig or abuse; a burst of `missing_token` = clients reconnecting (tokenless probes). |
| `upstreamErrorsTotal` | counter by category                                                   | Sustained `TIMEOUT_ERROR`/`UPSTREAM_ERROR` → upstream health issue.                                                                                                                                           |
| `rateLimitedTotal`    | counter                                                               | Sustained growth → limits too tight or a hot client.                                                                                                                                                          |
| `labeledTotals`       | counter keyed `<counter> -> <label>`                                  | Tool-contributed usage counters (see below). `__other__` growing means a counter hit its label cap.                                                                                                           |

Baseline latency targets and the load profile are captured by
`packages/mcp-server/src/__tests__/perf.test.ts` (`yarn workspace @accounter/mcp-server benchmark`).

### 2.1 Usage counters (`labeledTotals`)

Tools contribute low-cardinality label counters through their `observe` hook. These answer product
questions about how the connector is actually being used, not operational ones:

| Counter          | Label                                                                     | Answers                            |
| ---------------- | ------------------------------------------------------------------------- | ---------------------------------- |
| `agent_feedback` | `BUG`, `MISSING_CAPABILITY`, `CONFUSING`, `INEFFICIENT`, `IDEA`, `PRAISE` | What agents report, and how often. |

```bash
curl -s "$MCP_BASE_URL/metrics" | jq '.labeledTotals'
```

The feedback itself is stored by the GraphQL server (`submitAgentFeedback`), per business; this
counter only says how much of each kind arrived through this process.

Two caveats before you read anything into these numbers:

- **Per process, and reset on restart.** These are in-memory counters, so a redeploy or a spin-down
  zeroes them and a multi-instance deployment splits them. Treat them as a live sample; the log
  stream is the durable record.
- **`/metrics` is unauthenticated, while calling a tool requires a valid token.** The labels above
  are a fixed set, so nothing a caller wrote is readable there. Keep it that way: a counter whose
  label derives from caller input publishes that input. Distinct labels per counter are capped at
  `MAX_COUNTER_LABELS` (further new labels land in `__other__`).

## 3. Logs

Structured JSON, one object per line. Every request carries `requestId` and `correlationId` (the
latter inherited from an inbound `X-Correlation-Id` header when present, and echoed on the
response + propagated upstream). Secrets and `Authorization` headers are never logged.

Request logs carry extra fields that make idle/cold-start/disconnect symptoms diagnosable:

- **`msSinceLastRequest`** (on `request started`) — gap since this process last saw a request.
  Absent on the first request of a process, which — paired with a fresh `mcp server started` line
  (now tagged with `pid`) — is the cold-start signal.
- **`aborted` / `responseCompleted`** (on `request completed`) — `aborted: true` means the client
  hung up before the response finished, the server-side fingerprint of a client-side timeout (e.g. a
  request abandoned while the instance was cold starting).
- **`uptimeSeconds`** (on `request completed`) — process uptime; values that keep resetting to
  near-zero across requests reveal an instance that is restarting/spinning down rather than staying
  warm.
- **`category`** (on `access token verification failed`) — `missing_token` / `expired_token` /
  `invalid_token`, matching the metric buckets.

Useful queries (adapt to your log backend):

- **Trace one request across hops**: filter by `correlationId == "<id>"` (spans MCP → GraphQL).
- **Auth failures**: `message == "access token verification failed"` (carries `reason` + `category`,
  never the token). Tokenless probes (`category == "missing_token"`) are now logged too — previously
  they were silent.
- **Cold starts / spin-downs**: `message == "mcp server started"` (one per process start), or
  `request completed` where `uptimeSeconds` is small, or `request started` with a large
  `msSinceLastRequest`.
- **Client-side disconnects**: `request completed` where `aborted == true`.
- **Upstream failures**: `message` starting `span end` with `name == "upstream:graphql"` and a
  non-zero error, or tool results logged with `code` in (`UPSTREAM_ERROR`, `TIMEOUT_ERROR`).
- **Slow requests**: completion logs where `latencyMs` exceeds your target.
- **Unexpected tool errors**: `message == "unexpected error during tool execution"` (carries `tool`,
  `correlationId`, and the sanitized error) — these map to `INTERNAL_ERROR` for callers.

### 3.1 Handshake logs (`event: "mcp_initialize"`)

Every `initialize` emits one line. This is the only record of _which client_ is talking to the
connector — a remote client's handling of tool results can change without anything in this repo
changing, and when that happened once, dating it required the client's own local logs.

| Field                      | Meaning                                                                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `clientName`               | `clientInfo.name` as the client reported it, clipped. `null` if it sent none.                                                              |
| `clientVersion`            | `clientInfo.version`, clipped. **The field that dates a client-side behavior change.**                                                     |
| `requestedProtocolVersion` | The MCP revision the client asked for. `null` if absent.                                                                                   |
| `servedProtocolVersion`    | What this server answered — currently unconditional.                                                                                       |
| `protocolVersionMismatch`  | Client asked for a revision this server does not implement. The one field worth alerting on. `false` when nothing was requested.           |
| `clientCapabilities`       | Capability _names_ only, sorted, clipped and capped at 20 with a trailing `+N more`. Values are never read: caller-supplied and unbounded. |
| `userId` / `correlationId` | Same meaning as on `tool_call`, so a session can be joined across both events.                                                             |

Caller-derived fields are merged beneath the canonical ones, so `clientName` and friends can never
overwrite `userId`, `correlationId`, or `event`. A handshake the server cannot parse still logs a
line, with the unparseable fields `null`.

### 3.2 Modern-era probes (`event: "mcp_modern_probe"`, level `warn`)

**This is a trigger, not a diagnostic.** Silence is the normal state; a line here means a client is
speaking a protocol revision this server does not implement.

The connector implements a handshake-based revision. The current revision removed `initialize`
entirely — version, identity and capabilities travel per-request in `_meta`. A client that moved
there completely would simply stop handshaking, so `mcp_initialize` would go quiet rather than
change, and the first real symptom would be failing calls. What makes it visible in advance is that
a dual-era client tries a modern request **first** and falls back on the response; this event
records that attempt.

| Field                                  | Meaning                                                                                                                                                                               |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `method`                               | What was attempted. `server/discover` is modern-only                                                                                                                                  |
| `protocolVersionHeader`                | The `MCP-Protocol-Version` value — recorded **only when it disagrees** with what we serve, since the header is also required by our own revision and would otherwise be on every call |
| `metaProtocolVersion`                  | Version from per-request `_meta`; the defining marker of a modern request                                                                                                             |
| `metaClientName` / `metaClientVersion` | Modern per-request identity, where handshake-era clients send it once                                                                                                                 |
| `metaClientCapabilities`               | Capability names only, sorted, each clipped and the set capped at 20 with a trailing `+N more` — it is caller-supplied and otherwise unbounded                                        |
| `modernMethod`                         | The method itself exists only in the modern protocol                                                                                                                                  |
| `servedProtocolVersion`                | The revision this server implements, so served-versus-requested reads off the line itself                                                                                             |
| `servedEra`                            | Always `legacy` — what we actually answered, which this event never changes                                                                                                           |

**What to do when it fires.** Nothing breaks at first: the client falls back and keeps working. It
means the dual-era migration has stopped being hypothetical, and the analysis for it is in
[`connector-gaps-and-decisions.md`](./connector-gaps-and-decisions.md). The hazard to avoid is a
partial response: era detection keys off what we return, so answering `server/discover` — or
anything else that makes us look modern — stops the fallback that is currently keeping clients
working. Either the modern path is complete or it is absent.

```bash
# Has any client tried the modern protocol?
jq -r 'select(.event=="mcp_modern_probe")
  | [.timestamp, .method, .metaClientName, .metaProtocolVersion // .protocolVersionHeader] | @tsv' logs.jsonl

# Which revisions are being asked for, and by whom
jq -r 'select(.event=="mcp_modern_probe")
  | [.metaClientName, .metaClientVersion, .metaProtocolVersion // .protocolVersionHeader] | @tsv' logs.jsonl | sort -u
```

### 3.2b Modern-era calls (`event: "mcp_modern_call"`)

Emitted once per request actually **served** in the modern era — the successor to
`mcp_modern_probe`, which fired when we could only refuse. A steady stream here means clients have
moved and are staying moved; `mcp_initialize` lines thinning out alongside is the same story from
the other side.

Carries `method`, `protocolVersion`, `clientName`, `clientVersion`, `userId`, `correlationId`.

**HTTP statuses are era-specific, which matters when reading `request completed` lines beside
these:**

| Status | Meaning                                                                                      |
| ------ | -------------------------------------------------------------------------------------------- |
| `200`  | Served — either era. A legacy JSON-RPC error also rides inside a `200`                       |
| `400`  | Modern framing failure: `-32020` header/body mismatch, `-32022` unsupported protocol version |
| `404`  | Modern request for a method this server does not implement                                   |
| `405`  | `GET`/`DELETE` on `/mcp` — neither is part of this server's transport                        |
| `202`  | Notification accepted                                                                        |

A `400` here is **not** an incident on its own: a client probing a revision we do not implement gets
`-32022` with the list we do, and retries. Watch instead for a _client that never succeeds after
one_.

```bash
# Have clients moved to the modern era, and which ones?
jq -r 'select(.event=="mcp_modern_call")
  | [.timestamp, .clientName, .clientVersion, .protocolVersion, .method] | @tsv' logs.jsonl

# Modern framing rejections, by client — a client stuck here is a real problem
jq -r 'select(.event=="mcp_modern_call")' logs.jsonl | ... # pair with `status` on request-completed
```

### 3.3 Tool-call usage logs (`event: "tool_call"`)

Every completed tool call emits exactly one line with `event: "tool_call"` — including calls
rejected by validation, policy, or the rate limiter, which never reach a handler. This is the only
per-tool record: every MCP call is the same `POST /mcp`, so the
`request started`/`request completed` pair cannot tell one tool from another.

`event` is the stable discriminator to select on; prefer it over matching the free-text `message`.

Common fields:

| Field               | Meaning                                                                                                                                                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tool`              | Registered tool name.                                                                                                                                                                                                    |
| `outcome`           | Same label set as the `requestsTotal` metric (`success`, `validation_error`, …).                                                                                                                                         |
| `latencyMs`         | End-to-end time inside the executor.                                                                                                                                                                                     |
| `userId`            | Who called: their account id when they signed in at Accounter, their Auth0 subject (it has a `\|` in it) when they signed in there, or `access-token:…` for an access token, whose owner only the GraphQL server knows.  |
| `correlationId`     | Ties the call to its request and to the upstream GraphQL hop.                                                                                                                                                            |
| `businessScopeSize` | Businesses in the resolved read scope. Present once the policy resolved a scope, **including a rate-limited call** (scope is resolved before the limiter runs); absent only for a validation or authorization rejection. |

What a call was, without its content. Variables, selection sets and results are never logged:

| Field                   | Tool                    | Meaning                                                                                          |
| ----------------------- | ----------------------- | ------------------------------------------------------------------------------------------------ |
| `operation`             | query, mutate           | The name of the ready-made operation that was run, or `null` for one the agent wrote.            |
| `rootFields`            | query, mutate           | The root fields of the operation, e.g. `["allCharges"]`.                                         |
| `requests`              | search, query, mutate   | Requests the call became upstream. More than one: an `each` call that did not fit one operation. |
| `eachCount`             | query, mutate           | Entries in `each`.                                                                               |
| `reduced` / `windowed`  | query, mutate           | `reduce` was applied; the result did not fit and a window of rows was returned.                  |
| `resultChars`           | all                     | Size of the text returned: what the call cost the model's context.                               |
| `graphqlErrorCodes`     | query, mutate, feedback | `extensions.code` of the GraphQL errors, e.g. `AGENT_FORBIDDEN`, `GRAPHQL_VALIDATION_FAILED`.    |
| `dryRun` / `atomic`     | mutate                  | The mutation ran as a dry run; it ran all or nothing.                                            |
| `confirmationRequested` | mutate                  | The server held a destructive mutation back and answered with a preview and a token.             |
| `confirmed`             | mutate                  | The call carried a `confirm` token.                                                              |
| `feedbackKind`          | feedback                | The kind of note that was sent.                                                                  |

`accounter_mutate` also emits a **separate** `mutating tool invoked` audit line (`audit: true`)
_before_ anything is sent, carrying `userId`, `correlationId`, `writeTargetBusinessId` and
`eachCount`. The fields above are the complement to it, recorded _after_ the call. What the mutation
changed is in the GraphQL server's request log: join on `correlationId`.

Extraction recipes (pipe your platform's log stream in; `jq -c` on a file works the same):

```bash
# Tool popularity and error rate
jq -r 'select(.event=="tool_call") | "\(.tool)\t\(.outcome)"' logs.jsonl \
  | sort | uniq -c | sort -rn

# What agents read and change most, by root field
jq -r 'select(.event=="tool_call") | .rootFields // [] | .[]' logs.jsonl \
  | sort | uniq -c | sort -rn

# Ready-made operations in use (and the share of calls an agent wrote itself: "null")
jq -r 'select(.event=="tool_call" and (.tool=="accounter_query" or .tool=="accounter_mutate"))
  | .operation // "null"' logs.jsonl | sort | uniq -c | sort -rn

# The largest answers: where a model's context goes
jq -r 'select(.event=="tool_call") | [.resultChars, .tool, (.rootFields // [] | join(","))] | @tsv' \
  logs.jsonl | sort -rn | head -20

# What the GraphQL server refused, by code
jq -r 'select(.event=="tool_call") | .graphqlErrorCodes // [] | .[]' logs.jsonl \
  | sort | uniq -c | sort -rn

# Destructive changes: previews asked for, and how many were then confirmed
jq -r 'select(.event=="tool_call" and .tool=="accounter_mutate")
  | [(.confirmationRequested // false), (.confirmed // false)] | @tsv' logs.jsonl | sort | uniq -c

# Client versions seen, in order — the query that dates a client-side change
jq -r 'select(.event=="mcp_initialize")
  | [.timestamp, .clientName, .clientVersion] | @tsv' logs.jsonl

# Distinct client + protocol revision pairs: what is connecting, and with what
jq -r 'select(.event=="mcp_initialize")
  | [.clientName, .clientVersion, .requestedProtocolVersion] | @tsv' logs.jsonl | sort -u

# Clients asking for a protocol revision this server does not serve
jq -r 'select(.event=="mcp_initialize" and .protocolVersionMismatch)
  | [.timestamp, .clientName, .requestedProtocolVersion, .servedProtocolVersion] | @tsv' logs.jsonl
```

## 4. Incident playbooks

### A. Elevated `401`s / all calls failing auth

1. Check `authFailuresTotal` split: `missing_token` vs `expired_token` vs `invalid_token`.
2. `invalid_token` spike → read the `reason` in the log lines:
   - A wrong `iss` or `aud`: compare the settings with the
     [table of where they go](./connecting-clients.md#settings), or `AUTH0_ISSUER_URL` and
     `AUTH0_AUDIENCE` for tokens of Auth0.
   - `Upstream responded with status 401`: the token is genuine, and the GraphQL server no longer
     takes it. Someone disconnected the assistant or revoked their access token. That is not an
     incident unless it hits everyone.
   - An outage of the JWKS endpoint surfaces as a `5xx`, not as a `401`.
3. `expired_token` spike → tokens are aging out faster than clients refresh; the transport still
   answers `401 invalid_token` (RFC 6750), but the metric is bucketed as `expired_token`. Tokens of
   Accounter last an hour. Check that clients refresh them: `POST /oauth/token` in the log of the
   GraphQL server, and `oauth-request-refused` lines when it refuses.
4. Every call fails with `500` right after a deploy, and the log says `Authentication required` →
   `MCP_SERVER_SECRET` is not the same on this server and on the GraphQL server.
5. A `missing_token` spike with prompt recovery (a `401` immediately followed by a
   `/.well-known/oauth-protected-resource/mcp` fetch and a `200`) is the normal reconnect handshake,
   not an incident.

### B. Elevated `UPSTREAM_ERROR` / `TIMEOUT_ERROR`

1. Check the Accounter GraphQL server health and network path (`GRAPHQL_UPSTREAM_URL`).
2. An operation a model runs (a query or a mutation) gets `GRAPHQL_UPSTREAM_LONG_TIMEOUT_MS`
   (default 5 min): an operation an agent composed can be as heavy as a report. A query is retried
   on a network failure or a 5xx, but not when it used up that budget, since a retry would multiply
   the wait; a slow query points at the upstream, not the connector. The membership lookup, schema
   search and the operations catalog get `GRAPHQL_UPSTREAM_TIMEOUT_MS`; raise it only if the
   upstream is legitimately slow. A timed-out **mutation** is reported as non-retryable on purpose:
   giving up says nothing about what upstream did with it, so it must be verified before being sent
   again rather than duplicated.
3. 4xx/GraphQL-level errors are **not** retried — investigate the upstream, not the connector.

### C. Elevated `RATE_LIMIT_ERROR`

1. Inspect `rateLimitedTotal` and the offending `{user, tool}` pattern in logs.
2. Adjust `MCP_RATE_LIMIT_CONFIG` (`{"windowMs":60000,"max":60}` default) if limits are too tight.

### D. Suspected data-exposure / tenant-isolation concern

1. Treat as high severity. **Flip the kill-switch**: set `MCP_ENABLED=0` and restart — `/mcp` and
   its metadata route return `404` (`/health` and `/metrics` stay up).
2. To end access without stopping everyone:
   - **One person's assistant or token:** they disconnect it, or revoke it, on their account page.
     It works at once. For someone who cannot, see "Ending someone's access" in the
     [sign-in runbook](../../../docs/operations/sign-in-runbook.md).
   - **Every assistant that signed in at Accounter:** change `MCP_SERVER_SECRET` on the GraphQL
     server. It then refuses all of them until this server has the new value as well.
3. Memberships are resolved server-side from `business_users` via `myMemberships`; a call that names
   a business outside them is refused before anything is sent. Verify the server-side rows and the
   caller's token.

### E. Client connection "dies" / requires manual re-auth after idle

Symptom: a connected Claude client (Desktop/claude.ai) that was working goes dead after a period of
inactivity (e.g. overnight) and only recovers when the user manually reconnects.

**First conclusion to reach for: hosting, not auth.** The connector is stateless and does not hold a
session — an idle timeout or redeploy cannot evict server-side session state, because there is none.
The observed cause of this symptom (investigated Aug 2026) was an **idle-spin-down host**: the
instance slept after 15 minutes with no requests and cold-started (~15s) on the next one. Because
MCP Streamable HTTP is request/response, the client sends nothing between prompts, so **the client
cannot keep the instance warm** — any gap in user activity guarantees a spin-down, and the first
request after the gap hits a cold boot. If that request exceeds the client's timeout it fails
client-side (a `499`/abort at the edge, not a `5xx` the app logs), and the client marks the
connector disconnected.

Diagnosis checklist:

1. **App logs** — is there a `SIGTERM` / `shutdown` roughly 15 min after the _last_ request, then a
   later `mcp server started` (new `pid`)? That cadence is idle spin-down. `POST /mcp` requests that
   land after a gap show a large `msSinceLastRequest`; a restarting instance shows small
   `uptimeSeconds`.
2. **Platform edge logs** (e.g. Render → Logs, `type: request`) — `502`/`503` during boot windows,
   or `499`/timeouts on `POST /mcp` when the user returned, confirm requests failing at the edge
   while the instance was unavailable. The app cannot log a request it never received.
3. **Auth is a red herring here unless** `authFailuresTotal.expired_token` / `invalid_token` is
   actually rising, or refreshing fails (`oauth-request-refused` in the GraphQL server's log; in
   Auth0 logs, `type: fer`/`fert`). A lone `missing_token` 401 that immediately recovers via
   `/.well-known/oauth-protected-resource/mcp` → `200` is the _normal_ reconnect handshake, not a
   failure. A reconnect after 30 days without use is expected (with Auth0, after 15 days, and after
   30 days in any case).

**Fix: keep the instance always-on.** Run the connector on a hosting tier that does not spin down on
idle (preferred), or keep it warm with an external pinger hitting `GET /health` more often than the
idle window (`/health` needs no auth). Ensure health-check-gated / zero-downtime deploys so
redeploys don't drop in-flight requests. Token refresh, `401` handling, and statelessness are all
functioning; the hosting tier is the lever.

## 5. Rollback

- **Fastest mitigation**: `MCP_ENABLED=0` (kill-switch) — disables the connector while keeping the
  process/health up. No redeploy needed if env can be changed and the process restarted.
- **Version rollback**: redeploy the previous image/build of `@accounter/mcp-server`. The service is
  stateless, so rollback is safe and requires no data migration.

> **Note:** `MCP_TOOL_ALLOWLIST` is enforced (#4104) and can be used to disable a single misbehaving
> tool without taking the connector down: set it to the tools you want to keep. **An empty value
> means no restriction**, not "no tools" — to disable everything, use the kill-switch. Changing it
> requires a process restart. To stop changes only, set `MCP_ENABLE_WRITE_TOOLS=0`:
> `accounter_mutate` is then neither listed nor callable, and the tools that read keep working.

## 6. Configuration reference

See [`packages/mcp-server/README.md`](../README.md#configuration) for the full env-var table.
Required: `MCP_PUBLIC_BASE_URL`, `GRAPHQL_UPSTREAM_URL`, and at least one of the pairs
`AUTH_PUBLIC_URL` + `MCP_SERVER_SECRET` and `AUTH0_ISSUER_URL` + `AUTH0_AUDIENCE`. The process fails
fast at startup on any missing/malformed value.
