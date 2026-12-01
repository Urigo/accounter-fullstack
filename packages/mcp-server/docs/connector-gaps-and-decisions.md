# MCP Connector — Known Gaps & Open Decisions

Findings from the first end-to-end Claude Desktop ↔ `@accounter/mcp-server` connection
(2026-07-30/31). The connector works locally; this records what stands between that and a
production/published connector, and what still needs a decision.

Complements [`submission-checklist.md`](./submission-checklist.md) — none of the gaps below appear
there, and its "Authentication & OAuth discovery" section is marked fully complete while gap 1 is
outstanding.

Setup instructions live in [`connecting-clients.md`](./connecting-clients.md) (production clients)
and [`local-development.md`](./local-development.md). The completed owner-scoping effort is reviewed
in [`owner-scoping-review.md`](./owner-scoping-review.md), which also records findings not tracked
as gaps here.

**For the actionable list, see [`todo.md`](./todo.md)** — it consolidates the open items from this
document and the review into one place. This document keeps the analysis behind each item.

## Known gaps

**Still open: 1, 3, 4, 6. Closed: 2, 5, 7, 8** — kept below in condensed form, with the resolution,
so they are not re-discovered as bugs. Gap numbers are stable; other docs reference them.

### 1. Auth0 DCR is rejected by Claude — **critical, blocks production**

`POST /oidc/register` returns `201 Created`, but Claude reports "Couldn't register with Accounter's
sign-in service" and never proceeds to `/authorize`.

The logged response body contains only `client_id`, `client_secret`, `client_name`, `redirect_uris`,
`token_endpoint_auth_method` — no `grant_types` or `response_types`. RFC 7591 expects registered
metadata echoed back; that is the likely rejection cause, though Claude's side is not observable.

Registration originates from Anthropic's backend (`160.79.106.x`, `python-httpx`), not the desktop
app, so nothing can be patched locally.

**Impact.** A published connector _must_ use DCR — arbitrary users cannot be handed a confidential
client secret. The pre-registered-client workaround is viable only for developers and small trusted
groups. **This is the critical path to production, and it is not ours to fix.** Options: report the
interop bug to Anthropic and/or Auth0, or front Auth0 with an authorization server that implements
RFC 7591 the way Claude expects.

Reproduction data is in the Auth0 tenant logs (type `sapi`, "Dynamic client registration").

> Update (2026-10): Current behaviour.
>
> - Registration still succeeds on Auth0's side (201), as described above. The two self-registered
>   'Claude' clients created 2026-08-02 were those registrations; neither showed any login activity,
>   and both were deleted on 2026-10-18. There's no evidence Claude proceeds to /authorize.
> - Even if it did, self-registered clients now get no API access: the Accounter API uses per-app
>   authorization, so they fail with 'not authorized'.
> - The 'confidential client secret' argument no longer holds: the Claude and Cursor connector apps
>   are public clients (PKCE, no secret), and pre-registered public client IDs can be published (see
>   the Cursor setup in [`connecting-clients.md`](./connecting-clients.md)). Whether a
>   directory-published Claude connector can use a pre-registered client ID instead of DCR is an
>   open question, tracked in #4616.

> Update (2026-12-01): Root cause and a way forward, re-evaluated for #4616.
>
> - **Why DCR is attempted at all.** Claude identifies itself in one of three ways: Anthropic's
>   hosted Client ID Metadata Document (CIMD), Dynamic Client Registration, or a client ID the user
>   enters. It uses CIMD only when the authorization server metadata advertises
>   `client_id_metadata_document_supported: true` **and** `none` in
>   `token_endpoint_auth_methods_supported`; otherwise it falls back to DCR. Our Auth0 tenant's
>   `/.well-known/oauth-authorization-server` (checked 2026-12-01) has `registration_endpoint` and
>   `none` but **no** `client_id_metadata_document_supported`, so Claude always falls back to DCR.
>   The custom-connector dialog now labels the choices **Use Claude's published identity** (CIMD,
>   the recommended one), **Register automatically** (DCR) and **Use your own OAuth client**.
> - **Auth0 supports CIMD now.** A tenant toggle (Settings → Advanced → _Client ID Metadata Document
>   Registration_; `PATCH /api/v2/tenants/settings` with
>   `client_id_metadata_document_supported: true`) advertises it. _Manual_ registration imports a
>   named CIMD URL as an application; _dynamic_ registration (any client, user consent only) is
>   Early Access. CIMD clients are always **third-party, strict mode**: they need an explicit client
>   grant (or a default third-party grant), domain-level connections, and no active Rules. Auth0
>   recommends CIMD over DCR for production MCP. (Auth0's manual-registration page returned 404 when
>   checked, so its details are unverified.)
> - **Claude's CIMD for claude.ai / Desktop** is `https://claude.ai/oauth/mcp-oauth-client-metadata`
>   (`redirect_uris`: `https://claude.ai/api/mcp/auth_callback`,
>   `token_endpoint_auth_method: none`). Anthropic's docs name only Claude Code's
>   (`…/claude-code-client-metadata`, loopback redirects).
> - **Publishing does not require DCR.** Directory listings can use CIMD (default), DCR, an
>   Anthropic-held client (needs a _confidential_ client and secret, tied to exact server URLs), or
>   a custom connection where the user enters the client ID (today's setup). Anthropic's own
>   published listings go through CIMD (anthropics/claude-ai-mcp#841, closed 2026-11-29).
> - **Not found:** any Auth0 change to the DCR response shape. The `grant_types`/`response_types`
>   explanation above was never confirmed. Treat Auth0-native DCR as a dead end for Claude.
> - **Next step** (Auth0 experiment, see `todo.md` B1): enable the CIMD toggle, manually import
>   Claude's CIMD URL, grant it API access, and connect with _Use Claude's published identity_.

### 3. No resource binding: MCP and GraphQL share one audience — **medium**

Auth0 ignores the RFC 8707 `resource` parameter Claude sends (observed: `resource=<tunnel URL>`
discarded) and substitutes the tenant Default Audience, `https://api.accounter.com`.

**Impact.** The MCP server and the GraphQL API validate the same audience, so a token minted for the
web SPA is accepted by the MCP server and vice versa. The mechanism that normally prevents token
reuse across resources is not in effect. Giving the MCP server a distinct audience is not currently
possible: Claude only sends `resource`, and Auth0 will keep substituting the tenant default. Note
also that Default Audience is tenant-wide and affects every application in the tenant.

This is a design decision to make consciously, not a bug to fix.

> Update (2026-12-01): one lead, unverified. Auth0's CIMD documentation recommends enabling a
> **Resource Parameter Compatibility Profile** in tenant settings for MCP clients; it "lets Auth0
> honor the RFC 8707 `resource` parameter when no `audience` is provided". The setting's API field
> name, how `resource` maps to `aud` (exact match with an API identifier? path included?), and how
> it interacts with the tenant Default Audience are not documented where checked. Try it on a
> throwaway tenant before touching production. Note also that our protected-resource metadata serves
> `resource: https://mcp.accounter.tax`, while Claude's docs say `resource` must equal the connector
> URL as entered, path included (`https://mcp.accounter.tax/mcp`).

### 4. Ephemeral tunnel hostname — **medium (dev friction)**

`cloudflared` quick tunnels get a new hostname on every restart, silently invalidating both
`MCP_PUBLIC_BASE_URL` and the connector URL. Rotated twice in a single session. Production needs a
stable domain with real TLS; ongoing development wants a named tunnel.

### 6. `submission-checklist.md` omits client registration — **low-medium**

The checklist covers the server's OAuth discovery obligations but never mentions DCR or how clients
obtain credentials, so it reads as complete while gap 1 is open. Add a client-registration line item
and list gap 1 under "Known gaps to disclose at submission".

### 7. Connector used the API's auto-created test application — **closed (2026-10)**

The connector used to authenticate as `jTQFYG0Jgzoj5HlQzB2YNiRbfiB8dYJh`, the Accounter API's
auto-created _"Accounter API (Test Application)"_ renamed to `Claude MCP Connector`: an M2M client
running an Authorization Code flow, tied to the API object's lifecycle, and shared with the
dashboard's Test tab. The plan was to replace it with a Regular Web Application.

**Resolution.** That application no longer exists. The live Claude connector is a dedicated
**Native, public** client, "Accounter MCP server" (`YHHwkpmelOQBnQw4WLctlIBcBsWrcuis`: PKCE, no
secret, callback `https://claude.ai/api/mcp/auth_callback`), with its own user-access grant on
`https://api.accounter.com`. Cursor has its own app on the same pattern. The Regular Web App plan is
dropped. The configuration is recorded in
[`connecting-clients.md`](./connecting-clients.md#tenant-configuration-record).

## Recorded findings (not gaps)

Things learned while building a tool that are worth not re-deriving.

### Securities tables were never in the multi-business RLS scope (2026-08-23, fixed)

`2026-05-25T10-00-00.rls-multi-business-scope` switched every `tenant_isolation` read predicate to
`owner_id = ANY(accounter_schema.get_current_business_scope())`, leaving writes on
`get_current_business_id()`. Its table list covered 45 tables. All four securities tables —
`poalim_securities`, `poalim_securities_transactions`, `businesses_securities`,
`security_identifiers` — were created _after_ it (2026-08-11 / 08-13 / 08-20) and so still read
through the singular helper, verified against a live database before the fix.

The failure mode was a **silent narrowing, not a leak**: the connector forwards its resolved read
scope as `x-business-scope` and echoes that scope back to the caller, so a two-business caller was
told it had seen both while the securities tables had served one. The web client's business switcher
had the same bug. Fixed by `2026-08-23T10-00-00.rls-scope-securities-tables`, with predicates
byte-identical to the earlier migration's.

**The general lesson:** a table added after that migration does not inherit its predicate, and
nothing fails loudly when it doesn't. Any new owner-scoped table needs
`owner_id = ANY(get_current_business_scope())` written into its own creating migration. When adding
a tool over tables you did not create, check `pg_policies.qual` for them before trusting
`x-business-scope` to have narrowed anything.

### A Poalim security key is unique only within an owner (2026-08-24, fixed)

Found in review of the securities tools, and reachable _because_ the read scope was widened above.

`accounter_schema.security_identifiers` is unique on
`(owner_id, identifier_type, identifier_value)`, and `poalim_securities` dedupes per owner too. So
two of a tenant's businesses that both trade one security each carry it under the same Poalim key —
the ordinary case for a multi-business tenant, not an exotic one. While reads were pinned to a
single business a key-only lookup could not go wrong; once they follow a scope that spans owners,
both rows are visible at once and a `Map<key, business>` keeps whichever was written last, filing
one business's trades under the other's security.

Three lookups had it: the executions-to-business mapping (twice), the charge-to-security bridge, and
the reference-details loader. All now carry the owner — the execution queries resolve it in SQL by
joining `security_identifiers` on `(owner_id, identifier_value)` and returning `business_id` per
row, so the relation is expressed once rather than rebuilt from a map that cannot hold it; the two
DataLoaders take an owner-qualified key.

**The general lesson:** widening a read scope silently changes what "unique" means for every lookup
underneath it. A natural key that was unambiguous under single-business reads may only be unique
_per owner_ — check the unique index, not the intuition.

### Writes stay single-tenant even when reads do not

`USING` selects the rows a statement may act on, and Postgres consults it for DELETE and UPDATE as
well as SELECT; `WITH CHECK` constrains only the _new_ values an INSERT or UPDATE writes. A
permissive policy whose `USING` spans the read scope therefore authorizes deleting another in-scope
business's row — and updating one, since the `WITH CHECK` will happily accept the result once the
new value names the write target, which is to say the row gets _moved_ between businesses.

Every tenant-isolated table needs two RESTRICTIVE per-command policies alongside the permissive one:

```sql
CREATE POLICY tenant_isolation_delete ON … AS RESTRICTIVE FOR DELETE
  USING (owner_id = accounter_schema.get_current_business_id());
CREATE POLICY tenant_isolation_update ON … AS RESTRICTIVE FOR UPDATE
  USING (owner_id = accounter_schema.get_current_business_id());
```

They must be per-command: a restrictive `FOR ALL` would apply to SELECT and undo the multi-business
read scope entirely. INSERT needs none, having no `USING` at all.

> **Open item.** `2026-05-26T10-00-00.rls-delete-write-target` added the DELETE half for the 45
> tables it covered, but not the UPDATE half. Those tables still allow an in-scope cross-business
> UPDATE. Out of scope for the securities work, and worth its own change.

### Charge links and pagination do not compose (`accounter_get_security_executions`)

`matchExecutionsToTransactions` pairs a securities execution with the bank row behind it. There is
no link in the source — the scrape has no per-execution id — so the pairing is derived, and **greedy
and one-to-one over the sets it is handed**, taking the best-fitting pairs first (exact dates before
nearby ones, then oldest executions first).

Hand it a page's slice and an execution on page 2 can claim the cash movement that belongs to one on
page 1, so the _same_ execution reports a _different_ charge at a different page size. A paginated
query therefore cannot resolve charge links from its own page.

`Query.securityExecutions` splits into two paths for this reason: without `includeCharges` the
filter pushes into SQL and the page is a `LIMIT`/`OFFSET` slice; with it, each named security's
whole history is fetched and paired, then filtered and sliced in memory — which is why that path
caps how many securities the filter may resolve to, and why the tool refuses `includeCharges` unless
the securities are named. Both paths order identically so they cannot disagree about what page 1 is.

**The general lesson:** before paginating a result whose fields are computed across rows, check
whether the computation is order- or set-dependent. A greedy one-to-one assignment is.

### These integration suites share one database and bypass RLS

`foreign-securities.integration.test.ts` and `security-businesses.integration.test.ts` run
concurrently against the same database, connect as a superuser (which bypasses
`FORCE ROW LEVEL SECURITY`), and the securities lookups carry no `owner_id` predicate because RLS is
what scopes them in production. So a lookup by ISIN sees every tenant's securities, and an assertion
on a whole result set's size assumes exclusive access to the database. Use synthetic per-suite ISINs
and assert on your own fixtures' buckets, not on totals.

### Claude Desktop shows the model neither `structuredContent` nor `outputSchema` (2026-08-27, decided)

Settled by experiment after the blind-connector incident, so it is not re-litigated: **the tool
description is the only channel that reaches the model.** Two independent measurements, on Claude
Desktop with a locally-tunnelled connector.

**`structuredContent`.** Established by the incident itself. Rows lived only in that field, and when
the client stopped surfacing it every tool returned its summary line with nothing behind it. Fixed
by mirroring the payload into `content` (#4295).

**`outputSchema`.** Declared on one canary tool (`accounter_list_business_memberships`) purely to
find out, since the cost of adopting it — "servers MUST provide structured results that conform",
across every tool — is certain while the benefit was not.

- First probe was inconclusive in an instructive way: the tool came back as a **deferred**
  definition, so the model had a one-line summary and no schema at all. It correctly declined to
  guess field names.
- The canary changed _only_ `outputSchema` — description and `inputSchema` byte-identical — so a
  cached `tools/list` would look exactly like a client that strips the field. Ruled out by adding a
  marker string to the description, restarting, and **reconnecting the connector** to force a fresh
  listing. A new conversation is not enough; the listing is cached per connection.
- Second probe was decisive: the model reported the marker (listing fresh) and enumerated the loaded
  definition as name, description, input schema — "There is no output schema."

Since model comprehension was the entire upside — validation is the _risk_, not the benefit —
declaring schemas for a field the model never sees buys nothing. The canary PR was closed rather
than merged; none of its parts stand alone once the schema is dropped.

**Known limit.** This establishes that Desktop does not show `outputSchema` _to the model_. It does
**not** establish whether the host validates `structuredContent` against a declared one. Moot while
we declare none, and the first thing to re-check if that changes.

**Second finding, from the same probes: Desktop defers tool definitions.** Until the model chooses
to load one, it sees roughly the first sentence of the description. Our scope-discovery instruction
— "call it first … pass the returned `memberBusinessId` values as `memberBusinessIds`" — is sentence
two, and did not arrive until the definition was explicitly loaded. Sentence one carries
disproportionate weight.

**The general lesson:** a tool's description is load-bearing in a way its schemas are not. Asked
what a tool returns, the model reconstructed the shape from _sibling_ descriptions — `list_tags`,
`list_tax_categories` and `list_clients` all saying to call this tool "to discover ids" — inferred
an id, a role and a name, then named exactly what it could not know: whether rows sit under
`businesses` or `memberships`, and whether there is a `scope` echo. Anything the model needs about a
result has to be in prose, in the description, ideally in its first sentence.

### The modern-era detector fired, and the migration followed (2026-09-07, resolved)

The detector added after the blind-connector incident did what it was built to do. Production logs
over 2026-09-06/07 show, five times for five, a client probing modern and falling back within a
second:

```
00:18:02.879  claude-code/2.1.263       discover(2026-07-28) -> initialize(2025-11-25)  +1154ms
04:17:38.081  claude-code/2.1.263       discover(2026-07-28) -> initialize(2025-11-25)   +447ms
06:18:42.290  Anthropic/ClaudeAI/1.0.0  discover(2026-07-28) -> initialize(2025-11-25)   +538ms
```

Two client families across three users, so this was never one developer's machine. Not every
`initialize` is preceded by a probe — clients cache the era determination, exactly as the spec says
they should — which is why the probes appear every few hours rather than on every connect.

**A second thing the logs showed that nobody had predicted:** every handshake was already a version
mismatch. Clients asked for `2025-11-25` and were served `2025-06-18`, with
`protocolVersionMismatch: true` on 100% of connects. So the ladder had three rungs, not two — the
client's modern preference (`2026-07-28`), its legacy fallback (`2025-11-25`), and what we served.

**The intermediate rung was considered and rejected.** Moving `2025-06-18` → `2025-11-25` is cheap
(both are handshake-era, and nothing in that revision's changelog touches what this server
implements) but it closes a _cosmetic_ gap: the mismatch costs nothing observable, and it leaves the
actual exposure — a client dropping the legacy fallback — completely untouched. It is also a rung on
a ladder being abandoned. The one argument for it was insurance if the migration were to sit for
months, which it did not.

**The general lesson:** the alarm was worth more than the thing it was watching for. Building the
detector cost far less than the migration and it converted "we should probably do this eventually"
into a dated, evidenced decision — including surfacing the handshake mismatch, which no amount of
reasoning had turned up.

## Open decisions

1. **Audience strategy.** Accept the shared `https://api.accounter.com` audience for MCP and GraphQL
   (gap 3), or pursue separation. Constrained by Auth0 ignoring `resource`.
2. **DCR interop.** Who owns reporting it, and is a fronting authorization server acceptable as a
   fallback if it is not fixed upstream? Gates any published connector.
3. **Production hosting.** Stable domain and TLS for the MCP origin; `MCP_PUBLIC_BASE_URL` must
   match it exactly.
4. **Third-party posture.** If a published connector is the goal, the tenant changes above become
   permanent production requirements, not debugging artifacts. Decide deliberately.
