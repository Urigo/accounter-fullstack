# MCP Connector — Open TODO

> **History.** Written for this server's first design, one MCP tool per capability
> (`accounter_search_charges` and 43 more). Those tools were removed: the server now offers four
> tools over the GraphQL schema, described in [`README.md`](../README.md) and
> [`docs/agent-api`](../../../docs/agent-api/README.md). This document is kept as the record of how
> the transport, the sign-in and the tenant scoping came to be; do not follow it for new work.

Everything still outstanding for `@accounter/mcp-server`, consolidated from
[`connector-gaps-and-decisions.md`](./connector-gaps-and-decisions.md) and
[`owner-scoping-review.md`](./owner-scoping-review.md) so there is one list to work from. Those two
documents remain the source of detail — each item below links back to its section rather than
restating the analysis.

Last consolidated 2026-08-03, after I1/I2/I4 (#4103–#4105) merged into `main`. The preceding
owner-scoping work (#4089–#4097) is also in.

**Status of the connector today:** working end-to-end against Claude Desktop with a pre-registered
Auth0 client, read-only, five curated tools, business scope enforced by RLS upstream. Not
publishable — see B1.

> Update (2026-10): Claude and Cursor each connect through their own pre-registered public Auth0
> app; see [`connecting-clients.md`](./connecting-clients.md).

---

## B — Blockers (nothing ships publicly until these clear)

### B1. Auth0 DCR is rejected by Claude

`POST /oidc/register` returns `201`, Claude reports "Couldn't register" and never reaches
`/authorize`. Likely cause: Auth0's response omits `grant_types` / `response_types`, which RFC 7591
expects echoed back.

A published connector **must** use DCR — arbitrary users cannot be handed a confidential client
secret. The pre-registered-client workaround only covers developers and small trusted groups.

**Not fixable in this repository.** Registration happens on Anthropic's backend.

- [ ] Report the interop bug to Anthropic and/or Auth0 (reproduction data is in the Auth0 tenant
      logs, type `sapi`, "Dynamic client registration")
- [ ] Decide whether a fronting authorization server implementing RFC 7591 is an acceptable fallback
      → see D2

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

> Update (2026-12-24): decided, see D2. The blocker clears for a deployment when its assistants sign
> in at Accounter: [moving over from Auth0](./connecting-clients.md#moving-over-from-auth0).

Source: gap 1, F6.

---

## D — Decisions to make

These need a human call, not implementation. Several gate work below.

| #   | Decision                                                                                                                                                                                                      | Blocks                          | Source                 |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | ---------------------- |
| D1  | **Audience strategy** — accept MCP and GraphQL sharing `https://api.accounter.com`, or pursue separation. Constrained: Auth0 ignores RFC 8707 `resource`, so a distinct audience is not currently obtainable. | production security posture     | gap 3                  |
| D2  | **DCR interop** — who owns reporting it, and is a fronting authorization server an acceptable fallback if upstream does not fix it?                                                                           | B1, any published connector     | gap 1                  |
| D4  | **Production hosting** — stable domain + TLS for the MCP origin. `MCP_PUBLIC_BASE_URL` must match it exactly.                                                                                                 | I5, leaving dev tunnels         | gap 4                  |
| D5  | **Third-party posture** — if a published connector is the goal, the reverted Auth0 tenant changes become permanent production requirements, not debugging artifacts.                                          | D1, D2, production tenant setup | tenant-changes section |

D3 (`MCP_TOOL_ALLOWLIST`) and D6 (rate-limit keying) are settled — see the closed list.

> Update (2026-12-24): D1, D2 and D5 are decided. Accounter has an authorization server of its own,
> in place of Auth0 and not in front of it. Its tokens are for the MCP server alone (D1), clients
> register with it by themselves (D2), and it needs nothing from the Auth0 tenant (D5).

---

## I — Implementation gaps

Ranked by when they start to hurt, not by size.

### I6. Writes have no idempotency key — **medium (once writes are enabled)**

The first two write tools are in (`accounter_update_charges_tags`, `accounter_upload_documents`,
behind `MCP_ENABLE_WRITE_TOOLS`, default off). The client deliberately never retries a mutation, so
the server cannot double-apply one on its own — but a _client_ that retries a call whose result it
never saw can. Tag updates are naturally idempotent and unaffected; document uploads are not, and
would produce a duplicate document — and with `newCharge`, a duplicate _charge_ holding duplicates
of every document. Until this is solved, the tool description tells the model to look for the charge
after a `TIMEOUT_ERROR` rather than resend.

- [ ] Decide whether an idempotency key belongs on the tool input, or on a dedupe check upstream
      (`batchUploadDocuments` already computes a content hash — see `upload.helper.ts`)

### I7. Accountant-approval degradation is invisible to the connector — **low**

`batchUploadDocuments` calls `degradeChargesAccountantApproval` upstream, so uploading through
`accounter_upload_documents` silently changes the charge's accountant status. The tool's response
does not mention it, so the model cannot tell the user what else its call did.

- [ ] Either surface the resulting accountant status in the write result, or say so in the tool
      description

### I5. Stable tunnel for local development — **low (friction)**

Production is settled (see the closed list — `https://mcp.accounter.tax`). Local development still
uses `cloudflared` quick tunnels, which get a new hostname on every restart, silently invalidating
both `MCP_PUBLIC_BASE_URL` and the connector URL. It rotated twice in one session.

- [ ] Set up a named tunnel (or equivalent) for ongoing local development

Source: gap 4.

---

## O — Operational / Auth0 follow-ups

### O1. Return the M2M Management API scopes to least privilege

Scopes were widened on the `accounter` M2M application during debugging: `read:connections`,
`update:connections`, `read:resource_servers`, `update:resource_servers`, `read:logs`.

These credentials are the root `.env` `AUTH0_CLIENT_ID`/`SECRET` **used by the running server**, so
the widening applies to the application process itself, not just to manual tooling.

- [ ] Drop back to the original four `*:users` scopes
- [ ] Consider keeping `read:logs` — read-only, and the single most useful diagnostic in this work

Source: tenant-changes section.

### O2. Re-run the Phase 0 RLS checks against the local dev database

The `extended_tags` / RLS pre-flight was verified on **production**. Ownership and role attributes
are environment-specific, so **dev is the unverified environment here, not prod**.

- [ ] Re-run the four catalog queries against the local dev database before assuming dev behaves the
      same

Source: Phase 0 section.

### O3. Repo root `.env` points at production

Noted in passing in the Phase 0 write-up: the production database is "the target the repo root
`.env` points at". Anything reading that file — codegen, migrations, seeds, DB-backed tests —
targets production by default.

- [ ] Point the root `.env` at the local database and keep production credentials in a separate,
      explicitly named file

Source: Phase 0 section (parenthetical).

---

## X — Documentation debt

### X1. `submission-checklist.md` omits client registration

The checklist covers the server's OAuth discovery obligations but never mentions DCR or how clients
obtain credentials, so it reads as complete while B1 is open.

- [ ] Add a client-registration line item
- [ ] List B1 (gap 1) under "Known gaps to disclose at submission"

Source: gap 6, F6.

---

## A — Accepted for now (revisit only if the trigger fires)

Recorded so nobody re-discovers them as bugs. Each has a stated condition that would make it live.

| Item                                                                                                                                                                                                                                                                | Trigger to revisit                                                                                                        | Source |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------ |
| **Empty-scope widening path.** An all-blank scope would omit the header, which upstream reads as "all memberships". Unreachable _by construction, not by guard_ — `coerceMembership` rejects empty ids and both scope builders draw only from accepted memberships. | Any change relaxing membership coercion. A two-line guard in `executeOnce` would remove the dependency on that invariant. | F3     |
| **Asymmetric scope bound.** `MAX_REQUESTED_BUSINESS_IDS = 50` bounds caller-requested ids; the default scope (all memberships) is uncapped and joined into the header.                                                                                              | A tenant with >50 memberships.                                                                                            | F4     |

---

## ✅ Closed — for reference

Item ids (I1…I5, D1…D6) are kept stable even where the numbering now has gaps, because the other
docs and PR descriptions reference them.

- **Phase 2 write scope (first tools)** — the write path landed: `mutate`/`mutateMultipart` on the
  upstream client (each guarded to a single top-level mutation, never retried), a `mutating` tool
  policy that forces one write-target business and emits an audit line, the `MCP_ENABLE_WRITE_TOOLS`
  kill-switch (default off, composed with the allowlist), and the tools
  `accounter_update_charges_tags` and `accounter_upload_documents`. Remaining write gaps are I6/I7.
- **I1 / D3 — `MCP_TOOL_ALLOWLIST` enforcement** — done in #4104. `isToolAllowed`
  (`src/tools/allowlist.ts`) is applied at the transport boundary: `tools/list` filters advertised
  descriptors and `tools/call` rejects an excluded tool as `Unknown tool`, so the allowlist never
  reveals which tools exist. **Semantics: an empty allowlist means no restriction**, a non-empty one
  permits only its members — so there is no "default allowlist" to keep `accounter_list_businesses`
  in, but any operator who sets one should include it or lose business discovery.
- **I2 / D6 — rate-limit keying** — done in #4105. `rateLimitKey` is now `userId|toolName`; scope
  was dropped from the key entirely, so subsets no longer fragment the quota. Isolation stays with
  RLS via `x-business-scope`.
- **I4 — `POST /mcp/` returned 404** — done in #4103. `normalizeRoutePath` strips a trailing slash
  for route lookup only; `/mcp/` now reaches the same handler, auth layer, and metrics, while
  `context.route` keeps the raw pathname.
- **Auth0 DCR tenant workarounds** (domain-level connection, `allow_all` user policy) — both
  reverted 2026-07-31 and verified by full reconnect. The connector is now authorized by an explicit
  user-subject grant. Each connector app now has its own grant — see
  [`connecting-clients.md`](./connecting-clients.md#tenant-configuration-record).
- **Stateless-vs-stateful connector** — decided 2026-08-01: stateless, scope carried per call, with
  self-describing responses replacing session stickiness.
- **MCP GraphQL documents unvalidated** (gap 8) — closed by graphql-codegen; `src/tools/*.ts` and
  `src/upstream/*.ts` are both in the `documents` list and codegen exits non-zero on a bad field.
- **`TaxCategory.isActive` missing resolver** (F1) — resolved by rebasing onto `main` (#4090).
- **Phase 0 RLS pre-flight** — PASS on production; `FORCE ROW LEVEL SECURITY` is the load-bearing
  setting. Still to re-check on dev → O2.
- **Protected-resource metadata named the origin, not `/mcp`** — fixed 2026-12-19: `resource` is now
  `<origin>/mcp`, the document is served at `/.well-known/oauth-protected-resource/mcp` (root alias
  kept), and the 401 `resource_metadata` pointer uses the path-suffixed URL.
