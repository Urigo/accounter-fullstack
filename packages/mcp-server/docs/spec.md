# Accounter MCP Connector Specification

> **History.** Written for this server's first design, one MCP tool per capability
> (`accounter_search_charges` and 41 more). Those tools were removed: the server now offers four
> tools over the GraphQL schema, described in [`README.md`](../README.md) and
> [`docs/agent-api`](../../../docs/agent-api/README.md). This document is kept as the record of how
> the transport, the sign-in and the tenant scoping came to be; do not follow it for new work.

Status: Proposed Owner: Platform / Server Team Last Updated: 2026-07-15

## 1) Purpose

Expose a safe, production-grade subset of Accounter server capabilities through a remote MCP server
so Claude clients can interact with business data using approved tools.

This document is implementation-ready and defines:

- Scope and rollout phases
- Authentication and authorization architecture
- Tool exposure strategy and data handling rules
- Error handling and observability requirements
- Testing and release criteria

## 2) Confirmed Decisions

These decisions were explicitly selected and are treated as baseline requirements:

- Client surface for phase 1: Claude hosted surfaces (Claude.ai/Desktop)
- Authentication baseline: Auth0-based OAuth using existing identity model
- OAuth connector variant: CIMD preferred
- Initial capability scope: read-only tools only (write tools added later behind
  `MCP_ENABLE_WRITE_TOOLS`, default off — see §12.3b)
- Deployment model: new monorepo package for MCP server
- Connector goal: directory-ready in near term
- Metadata hosting: same domain as MCP server with well-known routes
- Identity mapping: reuse existing Auth0 users and business memberships

## 3) Goals and Non-Goals

### 3.1 Goals

- Deliver a secure MCP endpoint with OAuth-based user consent.
- Reuse existing multi-tenant authorization model from server.
- Expose high-value read-only capabilities first.
- Provide strict tenant isolation and robust auditability.
- Be compatible with connector directory requirements.

### 3.2 Non-Goals (Phase 1)

- No destructive or financial write operations.
- No bypass of existing role/business membership checks.
- No parallel REST API creation.
- No broad GraphQL passthrough tool.

## 4) Existing Platform Facts to Reuse

- GraphQL server is the canonical business API surface.
- Multi-tenant scoping exists via business memberships and read/write scope helpers.
- API key and auth providers already exist, but OAuth user auth is preferred for hosted connector
  UX.
- Server architecture already uses operation-scoped providers and DI.
- Existing gateway package pattern can be reused for isolated protocol adapters.

## 5) High-Level Architecture

## 5.1 Package and Runtime Layout

Create a new package:

- packages/mcp-server

Primary components:

- HTTP transport layer implementing remote MCP server (Streamable HTTP)
- OAuth discovery/auth metadata endpoints
- Auth middleware (bearer token validation and identity extraction)
- Tool registry and input validation layer
- GraphQL orchestration client (calls existing server APIs)
- Output shaping/sanitization and truncation guard
- Structured logging, metrics, tracing hooks

## 5.2 Control Flow

1. Claude connects to MCP endpoint.
2. If unauthenticated, MCP returns 401 with WWW-Authenticate and resource metadata pointer.
3. Claude completes OAuth flow against Auth0 (CIMD path).
4. MCP validates access token.
5. Tool invocation arrives at MCP server.
6. MCP validates tool name + input schema + scope constraints.
7. MCP calls existing GraphQL operation(s).
8. MCP sanitizes/normalizes output, applies output size constraints.
9. MCP returns tool result with deterministic error mapping.

## 5.3 Dependency Direction

- mcp-server depends on server API contracts and shared auth utilities.
- mcp-server does not become a second source of business logic.
- Business rules remain in existing server modules/providers.

## 6) Authentication and Metadata Hosting

## 6.1 OAuth Mode

Use OAuth with Auth0 and CIMD.

Why:

- Avoid DCR client explosion at scale.
- Better operational stability for directory traffic.
- Preserves user-consent model and per-user access control.

## 6.2 Metadata Hosting Decision

Primary mode: same domain as MCP server for well-known routes.

Serve on MCP origin:

- /.well-known/oauth-protected-resource
- (If needed by deployment) path-specific protected resource document

Additionally, always return 401 with explicit:

- WWW-Authenticate: Bearer
  resource_metadata="https://<mcp-host>/.well-known/oauth-protected-resource"

This explicit pointer is required for reliability and prevents discovery failures in edge routing
scenarios.

## 6.3 Callback and Discovery Requirements

Auth server must support:

- Standard OAuth discovery metadata endpoints
- PKCE S256
- Form-url-encoded token endpoint requests
- Refresh-token flows compatible with public clients

Hosted Claude redirect URI to allow:

- https://claude.ai/api/mcp/auth_callback

Other MCP hosts each get their own pre-registered Auth0 app with exact callback URLs (Auth0 does not
accept wildcard ports). Cursor's are `http://localhost:8787/callback`,
`http://127.0.0.1:8787/callback`, `http://127.0.0.1:5602/oauth/callback` and
`cursor://anysphere.cursor-mcp/oauth/callback`. The per-client setup, including what is known about
clients not yet configured, is in [`connecting-clients.md`](./connecting-clients.md).

## 6.4 Token and Scope Model

The Auth0 access token conveys **identity only** — the `sub` (stable user id), plus `email` and
`email_verified` when present (the `email` claim is optional and may be absent). It does **not**
carry the user's Accounter business memberships or roles: those live in the Accounter server's
database and are resolved at request time (see §7.1).

The access token is used to:

- authenticate the caller (identity: `sub`, plus optional `email`/`email_verified`)
- carry coarse OAuth transport scopes (not fine-grained business capability)

Tenant/business memberships and roles are **not** read from token claims — they are resolved from
the Accounter server by forwarding the caller's bearer token.

Scope strategy:

- Keep OAuth scopes coarse for transport access.
- Enforce fine-grained capability authorization in MCP tool authorization layer.

## 6.5 Security Constraints

- Never accept credentials in URL query params.
- Enforce HTTPS only.
- Reject missing/invalid token with 401 and standards-compliant headers.
- Keep auth endpoint latency comfortably under published connector limits.

## 7) Authorization and Tenant Isolation

## 7.1 Source of Truth

Authorization source of truth remains existing server logic:

- role checks
- business membership checks
- read/write scope resolution helpers

The connector never derives memberships from token claims. It resolves the caller's businesses by
**forwarding the user's bearer token** to the Accounter GraphQL server and reading them back from a
dedicated `myMemberships` query (the server maps the Auth0 `sub`/verified email to `business_users`
at request time). Because the connector holds a real end-user token, "authenticating to the server"
is just token pass-through — no Auth0 custom claim and no shared service secret. (Contrast the
unattended `email-ingestion-gateway`, which has no user identity and therefore authenticates to the
server with an `X-Gateway-CP-Token` control-plane credential.)

## 7.2 Tool-Level Access Policy

Each tool must define:

- required role set
- allowed business scope behavior
- data-classification level
- redaction policy

Phase 1 policy:

- Read-only tools
- Must require authenticated user context
- Must restrict data to authorized business scope

## 7.3 Scope Narrowing

Support explicit scope narrowing input (when needed), but only as a subset of the authorized
memberships resolved from the server (§7.1).

Rules:

- Requested scope outside memberships => forbidden
- Empty requested scope => default authorized read scope

### 7.3.1 Forwarding rule

The resolved read scope MUST be forwarded to the Accounter GraphQL server on every tool call as the
`x-business-scope` header (comma-joined business ids). The server maps it to
`app.current_business_scope`, and **row-level security is the enforcement point**. MCP-side
narrowing is the first gate — it rejects out-of-scope ids early with a legible `AUTHORIZATION_ERROR`
— but it is not the only one.

This is mandatory rather than best-effort because the argument-less upstream queries (`allTags`,
`taxCategories`) have no filter arguments capable of expressing a scope; the header is their only
narrowing mechanism.

Two rules constrain how the header is emitted:

- **An empty or absent scope MUST NOT send the header.** The server reads an absent
  `x-business-scope` as "all of the caller's memberships", so an empty header would _widen_ the
  scope rather than narrow it.
- **Business ids MUST NOT be silently dropped.** An id outside the caller's memberships is a
  **rejected request** (`AUTHORIZATION_ERROR` at the policy gate), never a quietly smaller scope —
  silently narrowing is precisely the failure mode scope validation exists to prevent.

  This constrains _meaningful_ ids. Blank entries are removed before joining, because an empty
  string denotes no business and would otherwise emit a trailing or doubled comma, which upstream
  rejects outright with `FORBIDDEN`. Dropping them therefore changes no caller's access.

  These two rules interact in one edge case: if every entry were blank, the filter would empty the
  scope and the rule above would then omit the header — which upstream reads as "all memberships", a
  widening. That case is unreachable by construction rather than by guard: membership coercion
  rejects an empty `businessId` (§7.1), and both the default and narrowed read scopes are built only
  from accepted memberships, so a blank id cannot reach the client. A future change that relaxes
  membership coercion MUST also make this case fail closed.

The scope-discovery query (`myMemberships`, §7.1) is the one call that MUST NOT carry the header:
scoping the query that resolves the scope is circular, and a stale or not-yet-known id would fail
the whole request at authentication time instead of returning an empty membership list.

To make omission structurally impossible, the upstream request context is built once where the
resolved scope is known and handed to handlers, rather than assembled per handler.

### 7.3.2 Self-describing response contract

Scope handling MUST be visible in the response, not inferred by the caller:

- Every business-scoped tool echoes the effective scope as `scope.memberBusinessIds`.
- Every returned row carries its owning business (`ownerId`; charges also carry `ownerName`), so
  results spanning several businesses can be grouped rather than silently merged.
- Text summaries surface a multi-business result, since the text content is what a model reads
  first.

The discovery tool (`accounter_list_businesses`) is exempt from both: it takes no scope input and
echoes no scope, because it _is_ the scope. A single-business tool reports its one owner once
(alongside the echoed scope) instead of tagging every row.

## 8) Tool Exposure Strategy

## 8.1 Selection Framework

Expose only capabilities that pass all checks:

- Read-only
- High utility for assistant workflows
- Deterministic and bounded response shape
- Low compliance/destructive risk
- Strong existing authorization path

## 8.2 Initial Tool Groups (Phase 1)

Recommended initial groups:

- Charges browse/search (read-only)
- Charge / transaction / document detail by id (read-only): `accounter_get_charges` (charges with
  their transactions and documents nested inline), `accounter_get_transactions`,
  `accounter_get_documents`. These narrow to the caller's businesses via RLS (`x-business-scope`),
  with an owner-scope filter as defense-in-depth where an owner is resolvable.
- Tags, tax-category and sort-code lookups
- Counterparty/business entity lookups
- Selected report generation queries (read-only)
- Ledger/query inspection (read-only)

Excluded in phase 1:

- Any merge/delete/batch destructive operation
- Ledger regeneration/locking
- Salary and payroll writes
- Provider credential operations
- Scraper or ingestion mutation surfaces

## 8.3 Tool Contract Design

For each tool define:

- name
- plain-language description
- strict JSON input schema
- deterministic output schema
- authorization policy
- pagination and filtering behavior
- max result size and truncation behavior

Avoid a generic runGraphQL tool because it bypasses curated safety controls.

## 9) Data Handling Specification

## 9.1 Input Validation

- Validate all tool inputs against strict schemas.
- Reject unknown fields by default.
- Apply server-side bounds on page size, date range, and query breadth.

## 9.2 Output Shaping

- Return only fields needed for tool use.
- Redact or omit secrets and internal-only metadata.
- Normalize timestamps, currency formatting, and nullable fields.

## 9.3 Size Limits and Truncation

Respect client constraints by design:

- Limit output payload length proactively.
- If data exceeds limits, return structured partial result with continuation hints.

## 9.4 PII and Sensitive Data

Define data classes:

- Public operational metadata
- Business-sensitive financial data
- High-sensitivity identity/credential data

Phase 1 tools must avoid high-sensitivity credential domains.

## 9.5 Caching

- Allow short-lived in-process cache (with strict TTL and maximum size limits, for example LRU
  eviction, to prevent memory exhaustion) only for non-sensitive metadata and schema descriptors.
- No cross-user cache key collisions.
- Cache keys must include user and business scope dimensions where relevant.

## 10) Error Handling Strategy

## 10.1 Transport/Auth Errors

- 401 Unauthorized for missing/invalid token
- Include WWW-Authenticate header and resource_metadata pointer
- 403 Forbidden for authenticated but unauthorized scope/capability

## 10.2 Tool Execution Errors

Error taxonomy:

- VALIDATION_ERROR: invalid input
- AUTHENTICATION_ERROR: token/session problem
- AUTHORIZATION_ERROR: scope/role violation
- UPSTREAM_ERROR: GraphQL/server downstream failure
- TIMEOUT_ERROR: upstream timeout
- RATE_LIMIT_ERROR: request throttled
- INTERNAL_ERROR: uncategorized failure

Each error response must include:

- stable machine code
- human-readable message safe for end users
- correlation id
- retryability hint

## 10.3 Upstream GraphQL Error Mapping

- Map GraphQL auth errors to auth categories above.
- Preserve business-safe details only.
- Remove stack traces and internal SQL details.

## 10.4 Timeouts and Retries

- Enforce strict upstream request timeout budget.
- Retry only idempotent read operations with bounded attempts.
- Never retry on authorization or validation failures.

## 11) Observability and Operations

## 11.1 Logging

Structured logs for every request:

- timestamp
- correlation_id
- request_id
- user_id (or pseudonymous id)
- business_scope
- tool_name
- outcome code
- latency_ms

Never log:

- access tokens
- refresh tokens
- raw secrets

## 11.2 Metrics

Required metrics:

- mcp_requests_total by tool and outcome
- mcp_request_latency_ms histogram
- auth_failures_total by reason
- upstream_graphql_errors_total by category
- rate_limited_total

## 11.3 Tracing

- Propagate correlation id to upstream GraphQL calls.
- Attach trace spans around auth validation and tool execution.

## 11.4 Rate Limiting

Apply per:

- user
- business
- tool

Start conservative for phase 1; tune after observed production behavior.

## 12) Implementation Plan (Developer-Ready)

## 12.1 Phase 0: Foundations

1. Scaffold packages/mcp-server with TS build, lint, test setup.
2. Implement Streamable HTTP MCP transport endpoint.
3. Implement health endpoint and graceful shutdown.
4. Add env schema and configuration loader.

Deliverable:

- running MCP server skeleton with no tools.

## 12.2 Phase 1: OAuth + Discovery

1. Implement well-known protected resource metadata route.
2. Implement 401 challenge behavior with resource_metadata pointer.
3. Wire Auth0 token validation with PKCE-compatible expectations.
4. Validate token-identity-to-user mapping and server-resolved memberships against the existing
   auth/user model.

Deliverable:

- end-to-end authenticated connection from Claude hosted surface.

## 12.3 Phase 2: Read-Only Tool Registry

1. Build curated tool registry abstraction.
2. Add first read-only tools from approved list.
3. Add strict input/output schemas and pagination bounds.
4. Add authorization policies per tool.

Deliverable:

- usable phase 1 feature set with read-only operations.

## 12.3b Phase 2b: First Write Tools — implemented

Writes are opt-in per deployment via `MCP_ENABLE_WRITE_TOOLS` (default `0`), evaluated together with
`MCP_TOOL_ALLOWLIST` at the transport boundary. A tool excluded by either control is reported as
`Unknown tool`, so neither leaks the capability it hides.

Delivered:

1. A guarded write path on the upstream client — `mutate()` and `mutateMultipart()` (GraphQL
   multipart request spec), each refusing anything that is not a single top-level mutation, just as
   `query()` refuses anything that is not a read. **No retries on writes**: a mutation is not
   idempotent, so re-sending one that may already have applied could double-apply it.
2. `ToolAuthPolicy.mutating`, which gates exposure, forces a **single write-target business** (an
   ambiguous scope is refused, never resolved by picking one), and triggers an audit log line
   emitted _before_ the handler runs, carrying only identifiers and counts.
3. Two tools: `accounter_update_charges_tags` and `accounter_upload_documents`.

Deferred to a later phase: idempotency keys for writes (a client retrying an upload it never saw the
result of can still duplicate it), and modelling the server's accountant-approval degradation, which
today runs upstream inside `batchUploadDocuments` and is not reflected in the tool response.

## 12.4 Phase 3: Hardening

1. Error taxonomy implementation and mapping.
2. Rate limiting and request budget controls.
3. Structured logs, metrics, trace propagation.
4. Payload truncation and partial-result pattern.

Deliverable:

- production-hardened connector behavior.

## 12.5 Phase 4: Directory Readiness

1. Complete security and reliability checklist.
2. Finalize connector metadata and documentation.
3. Perform submission dry-run and integration checks.

Deliverable:

- directory-ready connector package.

## 13) Testing Strategy

## 13.1 Unit Tests

- Auth header parsing and token validation helpers
- Scope narrowing and role checks
- Tool input validation
- Error mapper behavior
- Output truncation behavior

## 13.2 Integration Tests

- OAuth discovery and 401 challenge flow
- Token exchange and authenticated tool calls
- GraphQL upstream success/error translation
- Cross-tenant access denial
- Pagination and filtering correctness

## 13.3 Contract Tests

- MCP protocol compliance for tool listing/invocation
- Well-known metadata document shape
- WWW-Authenticate header conformance

## 13.4 Security Tests

- Token misuse/replay scenarios
- Invalid audience/issuer claims
- Scope escalation attempts
- Injection and malformed input fuzzing
- Secret leakage checks in logs

## 13.5 Performance and Reliability Tests

- Tool latency under expected concurrent load
- Timeout and retry behavior under upstream slowness
- Auth endpoint response-time compliance

## 13.6 End-to-End Acceptance Tests

Must pass before production:

- Claude hosted surface can connect and invoke tools
- Unauthorized business data is never returned
- All major failure modes return correct error classes
- Observability dashboards show complete request traces

## 14) Environment and Configuration

Define and validate env vars in package config, including:

- MCP_SERVER_PORT
- MCP_PUBLIC_BASE_URL
- MCP_ENABLED
- MCP_TOOL_ALLOWLIST
- AUTH0_DOMAIN
- AUTH0_AUDIENCE
- AUTH0_ISSUER_URL (optional override; default derived from AUTH0_DOMAIN)
- AUTH0_JWKS_URL (optional override; default derived from AUTH0_DOMAIN)
- GRAPHQL_UPSTREAM_URL
- GRAPHQL_UPSTREAM_TIMEOUT_MS
- MCP_RATE_LIMIT_CONFIG

Auth0 naming/mapping guidance for monorepo consistency:

- Prefer the existing server-style auth0 shape: AUTH0_DOMAIN + AUTH0_AUDIENCE.
- Derive issuer as https://<AUTH0_DOMAIN>/ when AUTH0_ISSUER_URL is not set.
- Derive JWKS URL as https://<AUTH0_DOMAIN>/.well-known/jwks.json when AUTH0_JWKS_URL is not set.
- If explicit AUTH0_ISSUER_URL or AUTH0_JWKS_URL are provided, treat them as overrides.

Defaults:

- secure by default
- least privilege
- explicit allowlist for tools in production

## 15) Risks and Mitigations

Risk: accidental overexposure of capabilities

- Mitigation: explicit tool allowlist + no generic GraphQL execution tool

Risk: auth discovery fragility

- Mitigation: same-domain well-known routes + explicit 401 resource_metadata pointer

Risk: tenant leakage

- Mitigation: mandatory scope checks + integration tests for cross-business denial

Risk: oversized output

- Mitigation: strict pagination, output caps, structured partial responses

Risk: operational blind spots

- Mitigation: mandatory logs/metrics/traces before launch

## 16) Open Questions (Resolve Before Coding Freeze)

- Which exact read-only report operations are included in MVP? — resolved: two, each for exactly one
  member business — the balance report (`accounter_balance_report`) and the monthly VAT report
  (`accounter_vat_report`).
- Should business scope selection be explicit tool input or inferred default only in phase 1?
- Do we need connector-level feature flags per tenant for staged rollout?
- What is the exact SLO target for tool latency?

## 17) Done Criteria

Implementation is considered complete when:

- All phase 1 tools are implemented and tested
- OAuth connection works reliably on hosted Claude surfaces
- Security tests and tenant-isolation tests pass
- Observability and runbook documentation are complete
- Directory submission checklist is satisfied

## 18) Developer Kickoff Checklist

1. Create package skeleton in packages/mcp-server.
2. Implement OAuth discovery and 401 challenge flow.
3. Implement token validation and identity mapping.
4. Build curated read-only tool registry with strict schemas.
5. Add integration tests for auth, scope, and tool execution.
6. Add observability instrumentation.
7. Run full validation and prepare connector submission assets.
