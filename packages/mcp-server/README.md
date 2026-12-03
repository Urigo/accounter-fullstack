# @accounter/mcp-server

Remote MCP (Model Context Protocol) server that gives Claude clients (Claude.ai / Claude Desktop)
Accounter's GraphQL API through four tools: `accounter_search`, `accounter_query`,
`accounter_mutate` and `accounter_feedback`. What an agent may do is decided by the GraphQL server,
not here. The design, the reasons for it and what it costs are in
[`docs/agent-api`](../../docs/agent-api/README.md); [Schema-native tools](#schema-native-tools)
below is the reference.

The per-capability tools this server started with (`accounter_search_charges` and the rest) are
still served, as the previous surface: see [`MCP_LEGACY_TOOLS`](#schema-native-tools). Most of this
README documents them.

See the design docs:

- [`docs/agent-api`](../../docs/agent-api/README.md) — the schema-native design
- [`docs/spec.md`](./docs/spec.md) — connector specification
- [`docs/implementation-blueprint.md`](./docs/implementation-blueprint.md) — incremental
  implementation plan
- [`docs/operations-runbook.md`](./docs/operations-runbook.md) — incident handling, metrics, log
  queries, rollback
- [Connect Accounter to your AI assistant](../../docs/agent-api/connect-your-ai-assistant.md) — the
  guide for users: every assistant, step by step
- [`docs/connecting-clients.md`](./docs/connecting-clients.md) — the same for operators: the Auth0
  app record for Claude and Cursor, and what each client that is not configured yet would need
- [`docs/submission-checklist.md`](./docs/submission-checklist.md) — connector submission readiness

## Status

The schema-native tools are the surface a model is sent to. The two phases below are the
per-capability tools, kept for the pages and clients that call them by name.

Phase 1 (read-only) is feature-complete. The server provides: strict startup env validation; an HTTP
transport with `/health`, `/metrics`, the OAuth protected-resource metadata endpoint, and the MCP
route (`POST /mcp`, JSON-RPC 2.0) with graceful shutdown; Auth0 bearer-token verification; identity
mapping to an internal user + business-membership context with memberships resolved from the
Accounter GraphQL server; a curated registry of twenty-three read-only tools
(`accounter_list_business_memberships`, `accounter_explain_terminology`, `accounter_search_charges`,
`accounter_get_charges`, `accounter_get_transactions`, `accounter_list_financial_accounts`,
`accounter_get_account_balances`, `accounter_list_uncategorized_transaction_groups`,
`accounter_get_documents`, `accounter_get_ledger_records`, `accounter_get_misc_expenses`,
`accounter_list_clients`, `accounter_get_contracts`, `accounter_list_security_holdings`,
`accounter_get_security_executions`, `accounter_list_tags`, `accounter_list_tax_categories`,
`accounter_list_sort_codes`, `accounter_list_businesses`, `accounter_get_business_details`,
`accounter_list_transfer_beneficiaries`, `accounter_balance_report`, `accounter_vat_report`) each
gated by strict input validation, a per-tool authorization policy, and business-scope narrowing
forwarded upstream as `x-business-scope`; a hardened upstream GraphQL client (timeout, bounded
retries, header propagation, sanitized errors); a unified error taxonomy; per-`tools/call` rate
limiting; in-process operational metrics (request/outcome counters, a latency histogram,
auth-failure counters) exposed at `GET /metrics`; and OpenTelemetry tracing exported to Grafana
Tempo (opt-in), correlated with the backend via `traceparent` and `X-Correlation-Id`.

Phase 2 (write scope) has landed behind the `MCP_ENABLE_WRITE_TOOLS` flag, which is **off by
default**: `accounter_update_charges_tags` and `accounter_upload_documents` first (and
`accounter_create_tag`, for a business that has no tags yet), then the six review/matching tools
(`accounter_update_charge`, `accounter_merge_charges`, `accounter_update_transactions`,
`accounter_update_document`, `accounter_delete_document`, `accounter_create_business`) that let a
model act on what it finds in the missing-information views, `accounter_update_charges` for a
categorisation pass over many charges, `accounter_update_business` to fill in a business's details
after it exists, `accounter_set_transfer_beneficiary_business` to point a saved transfer beneficiary
at its business, the two onboarding tools: `accounter_create_client`, which makes a directory
business a client, and `accounter_create_contract`, which records a client's billing agreement, and
the three account-setup tools (`accounter_create_tax_category`,
`accounter_create_financial_account`, `accounter_update_admin_context`) that ready a new bank or
payment platform for ingestion, and the four that close a review: `accounter_create_misc_expense`,
`accounter_update_misc_expense`, `accounter_delete_misc_expense` and `accounter_regenerate_ledger`.
See [Write tools](#write-tools) for the model, and [Known limitations](#known-limitations) for what
is still out of scope.

## Schema-native tools

| Tool                 | What it does                                                                                             |
| -------------------- | -------------------------------------------------------------------------------------------------------- |
| `accounter_search`   | Finds what the API offers for a task: a slice of the schema as SDL, ready-made operations and notes.     |
| `accounter_query`    | Runs one GraphQL query: written by the agent, or a ready-made operation by name.                         |
| `accounter_mutate`   | Runs one GraphQL mutation, with `dryRun`, `atomic` and `confirm`. Offered with `MCP_ENABLE_WRITE_TOOLS`. |
| `accounter_feedback` | Sends the Accounter team a note about what was missing, misleading or took too many calls.               |

They are listed first, and the server's instructions (built per caller, naming the caller's
businesses) send a model to them. The code is in `src/native/`:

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
  `$file` values (`files.ts`), `business` by name (`business.ts`), and the server's errors, previews
  and confirmations in the tools' own terms (`render.ts`).

`MCP_LEGACY_TOOLS` decides what becomes of the per-capability tools:

| Value      | `tools/list`                                        | `tools/call` by name |
| ---------- | --------------------------------------------------- | -------------------- |
| `listed`   | After the four, each as a one-line deprecation stub | Works                |
| `callable` | Not listed                                          | Works                |
| `off`      | Not listed                                          | Refused              |

`listed` is the default because published pages call those tools by name, and a client may refuse a
call to a tool it was not shown. `MCP_ENABLE_WRITE_TOOLS` and `MCP_TOOL_ALLOWLIST` apply to them as
before.

[`bench/agent`](bench/agent/README.md) measures what a task costs an agent with each set of tools,
after checking that both give the same answer.

## Tools

The rest of this section, and [Write tools](#write-tools), describe the per-capability tools.

`tools/call` for a registered tool runs input validation → authorization policy → handler. Every
failure is normalized through a single error taxonomy (`src/errors/taxonomy.ts`) and returned as a
tool result with `isError` and a `{ code, message, correlationId, retryable }` payload (plus
`issues` for validation and `retryAfterMs` for rate limiting). Machine codes (spec §10.2):
`VALIDATION_ERROR`, `AUTHENTICATION_ERROR`, `AUTHORIZATION_ERROR`, `UPSTREAM_ERROR`,
`TIMEOUT_ERROR`, `RATE_LIMIT_ERROR`, `INTERNAL_ERROR`. Unexpected errors map to a sanitized
`INTERNAL_ERROR` — stack traces and internal details are never leaked.

List-producing tools build their output through a shared formatter (`src/tools/output.ts`) that caps
the serialized payload (dropping whole trailing items — never invalid JSON), reports `returnedCount`
/ `totalCount` / `truncated`, and attaches a `continuation` hint whenever not all results were
returned (an upstream cap or the payload-size guard).

**Every payload is mirrored into `content`.** `shapeListResult`, `shapeWriteResult` and
`toToolErrorResult` all return the serialized payload as a `content` text block (after the summary
line) _as well as_ in `structuredContent` — the backwards-compatibility behavior MCP 2025-06-18 asks
of a server returning structured content. This is not optional polish: `structuredContent` is
contractually meaningful only when a tool advertises an `outputSchema`, none of these do, and a
client is free to ignore it. Relying on it alone once left every tool returning summary lines with
no rows behind them. `mirroring-contract.test.ts` enforces the rule across the whole registry, so a
new tool cannot opt out — and the byte cap still measures the payload the model actually reads,
since the mirrored text is the same string `fittingCount` binary-searches on.

Each `tools/call` is rate-limited (`src/rate-limit/`) with an in-memory fixed-window counter keyed
by **user + business scope + tool**, enforced before any upstream call. Exceeding the limit returns
a `RATE_LIMIT_ERROR` with `retryAfterMs`. Limits are configured via `MCP_RATE_LIMIT_CONFIG`
(`{"windowMs":60000,"max":60}` by default).

### Business scoping contract

Every business-scoped tool follows one convention, so the model learns it once:

- **Discover, then scope.** `accounter_list_business_memberships` returns
  `{ memberBusinessId, name, role }`. Pass those ids back as `memberBusinessIds` (or, for the
  balance and VAT reports, the singular required `memberBusinessId`).
- **The name is the access axis, deliberately.** These are the businesses the caller is a _member
  of_; they become the upstream `byOwners` / `ownerIDs` owner predicate. They are not the charge
  filter `byBusinesses` or the documents filter `businessIds`, which are _counterparty_ predicates —
  a distinction that has already caused one scoping bug
  ([plan](../../docs/coherent-owner-scoping-for-mcp/plan.md)).
- **`memberBusinessIds` is optional and means "narrow".** Omitting it covers every business the
  caller belongs to. Any id outside the caller's memberships is **rejected**, never silently
  dropped.
- **The resolved scope is forwarded upstream** as `x-business-scope`, so RLS on the Accounter server
  is the actual enforcement point (see [Identity & tenant scope](#identity--tenant-scope)).
- **Every row is owner-tagged.** Charges, transactions, documents, balance and VAT report rows,
  tags, tax categories and directory rows all carry `ownerId` (charges also carry `ownerName`), so a
  result spanning several memberships can be grouped, sorted, and attributed instead of silently
  merged. Nested rows count: the `transactions` and `documents` inside a charge are tagged too.
  Transactions get theirs from `Transaction.ownerId` on the GraphQL server (added for this — the
  type previously had no owner); documents inherit theirs from their charge; balance and VAT report
  rows carry the single business the report ran for. `ownerId` is `null` only when there is
  genuinely nothing to attribute to (a document with no charge), which means "unknown", not "yours".
- **The response echoes `scope.memberBusinessIds`.** A widened scope is visible in the payload
  instead of being inferred, and the charges summary text names the business count when it is
  greater than one.

`accounter_list_business_memberships` is the one exception: it takes no parameters and echoes no
scope, because it _is_ the scope.

- **`accounter_list_business_memberships`** — list the businesses the caller is a member of, with
  their role in each. Sorted by name (fixed-locale, case-insensitive) then id, with unnamed
  businesses last. Pure: memberships are already on the auth context, so it makes no upstream call.
  A caller with no memberships gets an empty list, not an error. This is the scope-discovery entry
  point; to browse the full business directory use `accounter_list_businesses`.
- **`accounter_explain_terminology`** — the connector's **glossary**: what charges, transactions,
  documents, ledger records, businesses, tax categories and the VAT report actually mean in
  Accounter, including the distinctions that are not inferable from the schema (a charge is an
  aggregate, not a bank charge; `byOwners` is the owner predicate while `byBusinesses` is the
  counterparty one; `INTERNAL` and `CONVERSION` charges double-count in spend totals; ledger slot 2
  is the VAT split; only _business_ entities are required to balance). Called with no arguments it
  returns a one-line index of every term; `terms` looks up specific ones (matching canonical names,
  enum tokens, GraphQL type names and field names, case- and separator-insensitive, with a substring
  fallback) and `topics` returns a whole area in full — `charge`, `transaction`, `document`,
  `ledger`, `entity` (businesses, tax categories, sort codes), `scope` (owner vs counterparty,
  memberships) and `report` (the VAT report's rows, amounts, PCN874 record types and filed totals).
  An unmatched term is reported under `unmatched` with suggestions rather than failing the call.
  Like discovery it is **pure** — static content, no upstream call, no `x-business-scope` — and
  unlike every other tool it needs **no business scope** at all (`requiresBusinessScope: false`,
  `dataClassification: 'public'`), so a caller with zero memberships can still read it. Content is
  pinned to the package's own enum constants by `terminology-contract.test.ts`, so a charge type
  added upstream fails the suite instead of quietly going undefined.
- **`accounter_search_charges`** — read-only charges search/browse within the caller's authorized
  businesses. Accepts optional `memberBusinessIds` (subset of memberships) plus **every
  `ChargeFilter` predicate upstream honors**, flat: `fromDate`/`toDate` (overlap — any
  document/transaction/ledger date in the window), `fromMainDate`/`toMainDate` (containment on the
  charge's main date), each bounded to `MAX_DATE_RANGE_DAYS`; `tags`, `freeText`, `flow`
  (`ALL`/`INCOME`/`EXPENSE`), `byChargeTypes`, `byBusinesses` (counterparty), `byBusinessTrips`,
  `accountantStatus`, `sortBy`, `withInvoicePaymentCurrencyDiff` (charges with the "Invoice-Payment
  currency difference" switch on), and the `without*`/`with*` document/transaction/ledger flags —
  with bounded pagination (`pageSize` ≤ `MAX_PAGE_SIZE`). Returns normalized charges — each carrying
  `ownerId`/`ownerName` — plus pagination metadata and the echoed `scope`. Scoping uses the
  `byOwners` predicate upstream (the owner), never `byBusinesses` (the counterparty).
  `flow`/`tags`/`fromDate`/`toDate` are the tool's historical names for
  `chargesType`/`byTags`/`fromAnyDate`/`toAnyDate`; see `SEARCH_CHARGES_FILTER_ALIASES`.
- **`accounter_get_charges`** — read-only charge **detail**, by id (`chargeIds`) or by `filters`
  (the same shared `ChargeFilter` shape as `accounter_search_charges`, nested), with `page` /
  `pageSize` over filtered results. Returns each charge with owner, counterparty, amounts (total,
  VAT, withholding), the full set of dates, tags, `isInvoicePaymentDifferentCurrency` (the
  "Invoice-Payment currency difference" switch, false when unset), and `metadata` counts; linked
  `transactions` and `documents` are opt-in via `includeTransactions` / `includeDocuments`. This is
  the drill-down for `accounter_search_charges`. A charge whose `owner` falls outside the resolved
  scope is dropped as defense-in-depth on top of RLS.

  Each charge is read in its owner's context. Upstream resolves one admin context per request — for
  the only business in `x-business-scope`, or the caller's primary business when the scope holds
  several — and computes the ledger count and status, the charge type and the total amount's local
  currency against it. Read in one request across several businesses, a charge of a non-primary
  business came back with no ledger records and an `INVALID` ledger whatever its real state. With
  more than one business in scope the tool reads which charges match and who owns each, then reads
  each owner's charges with the scope narrowed to that owner. `accounter_search_charges` still reads
  in one request, so its `chargeType` and amounts for a non-primary business are computed in the
  primary business's context.

  A **foreign-securities** charge additionally carries the security traded and the portfolio
  executions behind the cash movement, opt-in via `includeSecurities`. That charge type is the one
  place where what happened is not in the charge itself: the cash leg is a bank row, and the trade
  lives in a separate ingested feed. Each security reports the `securityBusinessId` that
  `accounter_list_security_holdings` and `accounter_get_security_executions` are addressed by, so
  the answer can be followed into the portfolio. Three states stay distinct: the field is **absent**
  for a charge that is not a securities one and for one fetched without the flag, an **empty array**
  means the transaction descriptions carried no key the ingested feed knows, and
  `referenceFound: false` on a present security means the bank's reference list has no row for this
  key, typically because the position was closed before the list was scraped; descriptors then come
  from the security business. Nesting executions multiplies the payload, so pair it with explicit
  `chargeIds` or a small `pageSize`.

  Both charge tools build their filter from one definition (`tools/charge-filters.ts`), and
  `schema-contract.test.ts` checks that definition against `input ChargeFilter` in `schema.graphql`,
  so a field added upstream fails the suite instead of quietly becoming unreachable. Two fields —
  `businessTrip`, `unbalanced` — are deliberately **not** accepted: upstream takes them and never
  passes them to the SQL, and a filter that silently matches everything is worse than an absent one
  (`UNSUPPORTED_UPSTREAM_CHARGE_FILTER_FIELDS`).

- **`accounter_get_transactions`** — read-only bank/card **transactions**, owner-tagged, by id
  (`transactionIds`) or by `filters` (every `TransactionsFilters` field: ids, charge ids, owners,
  event/debit/any date ranges, counterparties, missing-counterparty/info flags, free text). Each row
  carries direction, amount, event/effective dates, source description, `isFee`, `chargeId`,
  counterparty, account, and `ownerId`. A transaction whose owner falls outside the resolved scope
  is dropped as defense-in-depth on top of RLS — possible only since `Transaction.ownerId` was added
  upstream.
- **`accounter_list_uncategorized_transaction_groups`** — one business's transactions with **no
  counterparty**, grouped upstream (`uncategorizedTransactionGroups`, one SQL `GROUP BY`) by a
  normalised source description: lower case, whitespace collapsed, runs of 4+ digits replaced by
  `#`. Each group has `key`, `sampleDescription`, `transactionCount`, `chargeCount`, per-currency
  `totals`, `firstDate` / `lastDate` and up to `sampleSize` (default 5, max 200) `transactionIds`
  and `chargeIds`; largest group first, paged with `limit` / `offset`, with `totalGroups` and
  `totalTransactions` across all pages. Passing `keys` returns only those groups, so a second call
  with a large `sampleSize` gets every id of the groups about to be updated. Single-business
  (required `memberBusinessId`), because a group's aggregates have no per-row `ownerId`. Built for
  categorising a freshly imported business a few hundred groups at a time instead of paging
  thousands of rows.
- **`accounter_get_documents`** — read-only **documents** by id (`documentIds`) or by `filters`
  (every `DocumentsFilters` field: business/owner/charge ids, date range, type, unmatched,
  missing-counterparty/info flags, free text). Each row carries `documentType`, serial number, date,
  amount, VAT, creditor/debtor, `chargeId`, `file`/`image` links, and `ownerId` (inherited from the
  document's charge). A document whose owning charge falls outside the resolved scope is dropped as
  defense-in-depth on top of RLS.
- **`accounter_get_ledger_records`** — read-only **double-entry ledger records** search. Filters on
  the three date axes a record has (`fromInvoiceDate`/`toInvoiceDate`,
  `fromValueDate`/`toValueDate`, or `fromDate`/`toDate` matching either), on the financial entity in
  any of the four account slots (`financialEntityIds` plus an optional `financialEntityAccounts`
  subset of `DEBIT_ACCOUNT_1`, `DEBIT_ACCOUNT_2`, `CREDIT_ACCOUNT_1`, `CREDIT_ACCOUNT_2`), and on
  `chargeIds`. Each row reports its `ownerId` and `chargeId` alongside the four debit/credit entries
  (account, amount, local currency amount), so results spanning businesses or charges group without
  a second call. Date ranges are bounded (≤ 1096 days) and rows capped (≤ 500, default 200) with a
  `truncated` flag.
- **`accounter_get_misc_expenses`** — the **misc expenses** of 1–50 charges: the hand-entered ledger
  movements on a charge, each booked from a creditor to a debtor, with the ids
  `accounter_update_misc_expense` and `accounter_delete_misc_expense` take (`accounter_get_charges`
  only counts them). Charges are read through `nodes`, which answers `null` for an id that is not a
  charge instead of failing the whole request as `chargesByIDs` does; such ids, and charges outside
  the requested scope, are reported under `missingChargeIds`. Rows carry `ownerId`.
- **`accounter_list_clients`** — the **clients** you bill: the businesses carrying a `clients` row,
  with their contact emails, the client-level default document type, and the external-system ids
  configured for each (Green Invoice, Hive, Linear, Slack, Notion, Workflowy). Filters by
  `nameContains` and by `clientBusinessIds`; each row reports its `ownerId`. A client's `businessId`
  **is** its business id, so it is the same value `accounter_list_businesses` returns as `id` and
  the same value `accounter_get_contracts` takes as `clientIds` — this is the tool that resolves a
  client by name before asking about its contracts. Unconfigured integrations are omitted rather
  than returned as `null`, and `generatedDocumentType` is the client-level default only: what
  actually gets issued is the contract's own `documentType`. Rows capped (≤ 300, default 150).
- **`accounter_get_contracts`** — read-only **client billing contracts**. Filters by `clientIds`, by
  `contractIds`, and by `isActive`. The owning ("admin") business axis is the membership axis — a
  contract is always owned by a business you are a member of — so `memberBusinessIds` doubles as the
  owner filter and is forwarded as the upstream `filters.ownerIds`; there is no separate owner input
  to drift from it. Each row reports its `ownerId` plus the client, period, amount, billing cycle,
  document type, product/plan, and purchase orders.
- **`accounter_list_financial_accounts`** — the **financial accounts** of the businesses in scope,
  as their Accounts tab in the app shows them: type, name, number, private or business, the
  currencies each holds with the tax category each is booked to, the bank details of a bank account
  (`bankNumber`, `branchNumber`, `accountNumber`, `iban`, `swiftCode`) and the last four digits of a
  card. Account numbers and IBANs are **masked** to their last four digits, in the account name too,
  unless the call passes `includeBankDetails: true`; bank and branch numbers and the SWIFT code are
  never masked. `FinancialAccount` carries no owner upstream, so the tool calls
  `financialAccountsByOwner` once per business in scope and tags each row with it. A bank account
  stored without bank details cannot be read upstream and fails that business's listing, as it fails
  the app's Accounts tab.
- **`accounter_get_account_balances`** — the **bank balance** of each bank account, per currency, as
  the bank reported it. Banks report balances differently — Poalim and Discount on every movement,
  Otsar Hahayal once per day, and some rows (SWIFT fees, deposits) not at all — so upstream counts
  only the rows a bank positively reported a balance on and returns the newest per account and
  currency. Every row says which day it is from (`asOfDate`, `daysOld`), which bank feed it was read
  from (`source`) and which transaction carries it, so a quiet account's stale balance is visible
  rather than silent; `asOfDate` in the input gives the balance at the end of a past day. Credit
  cards are excluded, and deposits and securities are not part of a bank balance. Amounts are never
  converted: the response carries per-currency `byCurrency` totals and a `caveats` array.
- **`accounter_list_security_holdings`** — the **securities portfolio**: one row per security with
  units held, weighted average cost per unit bought, totals bought and sold, and the span of the
  ingested trade history. `includeClosed` also returns securities traded but no longer held;
  `search` matches name (either language), symbol, ISIN, exchange, currency and every source
  identifier — the same fields the `/securities` screen searches, so the two cannot drift. Upstream
  takes no search argument and a portfolio is tens to low hundreds of rows, so the filtering,
  ordering (by |quantity| descending, biggest live position first) and row cap all happen in the
  tool. Two things about the numbers are load-bearing: the position is **derived** by adding up
  scraped executions rather than read from a bank balance, and amounts are in each security's own
  trade currency and are never converted. The response therefore carries `byCurrency` subtotals —
  the only valid aggregation — plus a machine-readable `caveats` array, rather than leaving a model
  to add a shekel column to a dollar one. Quantities and average costs are never summed at all.
- **`accounter_get_security_executions`** — the **trade history** behind that portfolio: buys,
  sales, dividends, interest, redemptions, distributions and transfers, newest first, with dates,
  direction, quantity, unit price, net value, commission and tax — the tax withheld from the cash
  leg per kind (foreign, Israeli, capital) in the settlement currency, plus the bank's separate
  Israeli-tax figure in the trade currency. Narrow by security (`securityBusinessIds`, `isins` or
  `symbols` — three ways of naming one axis, so they union with each other), by trade date, and by
  `tradeTypes`/`transactionTypes`. Really paginated upstream (1-based `page` here, 0-based there)
  with `pagination` echoed. `includeCharges` additionally resolves the charge each trade's cash
  movement landed on, and **requires naming the securities**: the pairing is greedy and one-to-one
  over a security's whole history, so it cannot be computed from a page — see the note in
  `docs/connector-gaps-and-decisions.md`. Asking for it unnarrowed is refused here as a
  `VALIDATION_ERROR` rather than upstream as an `UPSTREAM_ERROR`, so the failure says what to add.
- **`accounter_list_tags`** — list tags for categorizing charges, optionally filtered by name and by
  `memberBusinessIds`. Rows carry `ownerId`. Deterministically sorted (name, then id) and
  size-capped (≤ 1000).
- **`accounter_list_tax_categories`** — list tax categories (id, name, `ownerId`, IRS code,
  bookkeeping sort code, active flag), optionally filtered by name, active status, or
  `memberBusinessIds`. Same deterministic sort + cap.
- **`accounter_list_sort_codes`** — list the chart-of-accounts sort codes (kod miyun): the numeric
  groupings — revenue, cost of sales, research and development, marketing, financial expenses — that
  every financial report buckets by. Rows are `{ id, key, name, ownerId, defaultIrsCode }`,
  optionally filtered by `keys`, name, or `memberBusinessIds`. This is the other half of
  `accounter_list_tax_categories`: a tax-category row already carries its `sortCode` as
  `{ key, name }`, but nothing enumerated the groupings themselves, so a profit-and-loss shaped
  question had no way to learn which buckets exist. `defaultIrsCode` lives only here — an entity's
  own `irsCode` overrides it, so without the default there is no telling a deliberate override from
  an inherited code. Ordered by numeric `key` (tie-broken by `ownerId`) rather than by name, which
  is the order a chart of accounts is read in and is also nullable; upstream's per-owner
  `allSortCodesByBusiness` is deliberately not used, so a multi-membership scope stays one query,
  narrowed by the same defense-in-depth owner filter `accounter_list_clients` applies.
- **`accounter_list_businesses`** — list the full business directory (id, name, `ownerId`, active
  flag, `isClient`, and the matched `taxCategory` as `{ id, name }`, or `null` when the business has
  none mapped) — every business visible to the caller, not just their memberships — optionally
  filtered by name, active / client / admin status, tax category (`taxCategoryIds`,
  `withoutTaxCategory`), sort code (`sortCodes`, `withoutSortCode`), country (ISO alpha-3
  `countries`), use in a year's ledger (`usedInYear`), or `memberBusinessIds`, and paginated with
  `limit` + 1-based `page` (forwarded as the upstream `limit`/`page` args; the response echoes
  `pagination`). Same deterministic sort + cap. Every filter is forwarded in the upstream
  `allBusinesses(filters:)` input, applied before paging, so counts and paging describe the filtered
  directory; the schema-contract suite fails if `BusinessFilter` gains a field the tool doesn't
  expose. The upstream name match also covers Hebrew names, so the stricter English-name
  `nameContains` check is re-applied within the fetched page, and a page can come back short when it
  drops rows. Use `accounter_list_business_memberships` instead for just the caller's own
  memberships and roles, and `accounter_list_clients` to enumerate clients with their emails and
  integrations rather than paging this directory for them.
- **`accounter_get_business_details`** — the **details stored on businesses**, by id: name and
  Hebrew name, `governmentId` (tax / company number), country, address (`street`, `city`,
  `zipCode`), contact `emails`, `phoneNumber` and `website` — the Contact tab in the app. Works for
  the caller's own businesses and for any directory business visible to them. Upstream
  `businesses(ids)` returns the English address, falling back to the Hebrew one, and the app stores
  contact emails as one comma-separated field, which the tool splits. An id that does not resolve
  fails the whole call, naming it.
- **`accounter_list_transfer_beneficiaries`** — the **saved beneficiaries of foreign bank
  transfers** in scope (the payees a Bank Hapoalim account keeps on file), most recently paid first:
  name, account (IBAN), bank, country, last transfer date, and the `business` each one is set to, or
  null. Upstream `bankTransferBeneficiaries` returns every row the request's business scope allows
  (row-level security, no owner filter); `nameContains` and `withoutBusiness` filter that list here.
- **`accounter_balance_report`** — read-only balance report (transactions) for **exactly one** of
  your businesses over a bounded date range (≤ 1096 days), selected by the required singular
  `memberBusinessId`. Requires `business_owner`/`accountant` role; rows are capped at 1000 with a
  `truncated` flag. Every row carries `ownerId` — the one business the report ran for, which the
  response also reports once alongside the echoed `scope`.
- **`accounter_vat_report`** — the **monthly VAT report** for **exactly one** of your businesses,
  selected by the required singular `memberBusinessId` and a `month` (`YYYY-MM`, forwarded upstream
  as `monthDate: YYYY-MM-01`). A thin forwarder of the upstream `vatReport` query: which documents
  qualify, income vs expense, the VAT figures and the missing-info verdict are all computed
  server-side. Each call returns one required `section` — `income` (sales documents), `expenses`
  (input documents), or `missingInfo` (charges in the month that still fail validation, each with
  its upstream `missing` reasons verbatim) — sliced by `offset` (default 0) and `limit` (≤ 500,
  default 500), because upstream has no paging. Income/expense rows are one per **document** (a
  charge can appear on several) and forward every `VatReportRecord` field, amounts normalized; a
  null amount usually means zero, since upstream drops zero values. Every call, whatever the
  section, also returns `counts` for all three sections and `summary`, the month's PCN874 header
  totals as filed (whole month, local currency; `totalVat` positive = to pay, negative = refund) —
  the figure to report rather than a sum of rows. Rows carry `ownerId`. Its payload cap is its own,
  **120 KB** (`VAT_REPORT_MAX_RESULT_BYTES`), instead of the shared 60 KB one, because every page
  re-runs an expensive report; a truncated result says which `offset` to request next. The upstream
  call is **long-running** (it validates every charge in the month), so it runs on
  `GRAPHQL_UPSTREAM_LONG_TIMEOUT_MS` and a timeout is not retried in-process. `chargesType` is not
  exposed (the upstream filter is inverted, #4604). Requires `business_owner`/`accountant` role;
  `accounter_explain_terminology` topic `report` explains the fields.

The **write** tools below are only exposed when `MCP_ENABLE_WRITE_TOOLS=1`; see
[Write tools](#write-tools) for the rules they all share.

- **`accounter_update_charges_tags`** — add and/or remove tags across 1–50 charges. Tags are given
  by id (`addTagIds` / `removeTagIds`), never by name: names are not unique across owners, so
  resolving them here would mean guessing which of several same-named tags was meant — the model
  resolves them with `accounter_list_tags` first. Incremental, not a replacement, and removals run
  before additions so an id in both lists ends up added. Requires `business_owner`/`accountant`.
- **`accounter_create_tag`** — create a tag (`name`, optional `parentTagId` to nest it), so it can
  then be put on charges. Upstream `addTag` returns no id and does not stop two tags sharing a name,
  so the tool reads the tag list around the mutation: a name the business already has is refused
  with the existing id, and the new tag's id is read back and returned as `tagId`. Requires
  `business_owner`/`accountant`.
- **`accounter_upload_documents`** — upload 1–10 documents, given either as `documentUrls`
  (preferred — the server fetches them, so there is no size limit) or as inline base64 `documents`;
  exactly one of the two per call. The target is explicit too: `chargeId` attaches them to an
  **existing** charge, `newCharge` (optional `description` and `tagIds`) creates **one** new charge
  for all of them — the same document-only charge the ingestion email produces, for expenses with no
  transaction in Accounter. The new charge is created only if at least one document succeeds, and
  its id comes back as `chargeId` with `chargeCreated: true`. `isSensitive` is pinned to `false`.
  Each inline file is validated for encoding, MIME type, and size _before_ anything is uploaded.
  Upstream returns one result per input, so partial failure is reported positionally rather than
  collapsed. See [Uploading by URL](#uploading-by-url) and
  [Why inline upload is small](#why-inline-upload-is-small). Requires `business_owner`/`accountant`.
- **`accounter_update_charge`** — edit a charge's own fields: `userDescription`, `type` (the
  `ChargeType` vocabulary shared with `byChargeTypes` — PAYROLL, FINANCIAL, BUSINESS_TRIP,
  CREDITCARD_BANK, …), `optionalDocuments`, `optionalVat`, `isInvoicePaymentDifferentCurrency`,
  `defaultTaxCategoryId`, `businessTripId` and `yearsOfRelevance` (the spread across accounting
  years). Only the fields passed are sent, so an omitted field is left as is. It deliberately has no
  `counterpartyId`: upstream derives a charge's counterparty from its transactions and documents
  (the field exists on `UpdateChargeInput` but the resolver ignores it), so the schema rejects it
  and points at the two tools below. The echo's `chargeType` uses the same typename map as the read
  tools (`chargeTypeFromTypename`), so PAYROLL / INTERNAL / VAT read back as sent.
- **`accounter_update_charges`** — set `userDescription` and/or `type` on 1–50 charges in one
  upstream mutation (`updateChargesFields`), each charge with its own values: `updates` is a list of
  `{ chargeId, userDescription?, type? }`. This is the categorisation-pass counterpart of
  `accounter_update_charge`, which takes one charge per call; the other charge fields stay there. An
  entry with neither field or a charge listed twice is refused before any round trip; upstream
  refuses the whole list, writing nothing, when an id does not resolve. A type change re-flags an
  approved charge for review (as `accounter_update_charge` does); a description change does not.
- **`accounter_merge_charges`** — fold 1–20 charges into a base charge: their transactions,
  documents and ledger records move onto it and they are deleted. This is the "receipt in its own
  charge ↔ card row in another" fix; the base should be the charge holding the transaction. Refuses
  a self-merge or a duplicated id before any round trip. The same optional fields as
  `accounter_update_charge` apply to the base in the same call. Upstream returns the base charge as
  loaded _before_ those fields are applied, so the tool re-reads the merged charge for its echo.
- **`accounter_update_transactions`** — set `counterpartyId`, `chargeId` and/or `isFee` on 1–50
  transactions in one upstream batch. This is where a charge's counterparty is actually set.
  `chargeId` moves the rows onto another charge. A move that would leave a former charge with no
  transactions, documents or misc expenses is refused upstream (`AGENT_WOULD_DELETE_CHARGE`): an
  emptied charge is deleted, and to an agent that takes `accounter_merge_charges` and its
  confirmation. `deletedChargeIds` stays in the result and is empty. The all-zero UUID unlinks:
  upstream then creates **one** new charge and moves every listed transaction into it (not one
  charge per row). Reports `requestedCount` vs `updatedCount`, since upstream skips ids it cannot
  resolve.
- **`accounter_update_document`** — edit an existing document: `chargeId` moves it (the all-zero
  UUID unlinks it), and upstream refuses a move that would leave the former charge empty, as for
  transactions; `creditorId` / `debtorId` fix the parties the extractor read; and `documentType`,
  `serialNumber`, `date` (a real calendar date, checked with the shared helper), `amount`, `vat` and
  `description` fix extracted values. `amount` is `{ value, currency }` and sets the document's
  currency; `vat` is a bare number in that currency, because upstream takes the currency from
  `amount` only and would silently ignore one on `vat`.
- **`accounter_delete_document`** — delete one document for good; the charge goes with it when the
  document was all it held (`deletedChargeId`). Not reversible, so the description tells the model
  to read it back first and to prefer `accounter_update_document` for a real document in the wrong
  place.
- **`accounter_create_business`** — add a business to the directory so it can be used as a
  counterparty. Mirrors `InsertNewBusinessInput` field for field (`name`, a `country` validated
  against the server's `CountryCode` enum, `hebrewName`, `governmentId`, `sortCode`,
  `taxCategoryId`, `irsCode`, `pcn874RecordType`, address fields, `email`, `phoneNumber`, `website`,
  the `exemptDealer` / `optionalVat` / `isReceiptEnough` / `isDocumentsOptional` / `isActive` flags
  and matching `suggestions`), so the bookkeeping attributes are set in the same call. Upstream
  `insertNewBusiness` is not atomic (financial entity first, business row second), and a model's
  natural reaction to an error is to fix its input and call again — so the tool looks the name up
  first and refuses an exact match with the existing id in the error (`allowDuplicateName: true`
  overrides), and its description says to look the name up again after any upstream error.
- **`accounter_create_client`** — make an existing directory business a **client**: the `clients`
  row that `accounter_list_clients` enumerates and a contract is keyed on. Mirrors
  `ClientInsertInput` (`businessId`, `emails`, the client-level default `generatedDocumentType`, and
  the `integrations` ids `hiveId` / `linearId` / `slackChannelKey` / `notionId` / `workflowyUrl`).
  `greenInvoiceId` is deliberately not accepted: upstream `insertClient` inserts the row, then
  creates a **Green Invoice** customer from the business's directory record and stores the id it
  gets back over anything passed in, then returns the client with that id, which the tool reports as
  `greenInvoiceId`. The steps are not one transaction — a Green Invoice failure returns
  `CommonError` with the `clients` row already inserted, and a retry would then fail on the
  `business_id` primary key — so the tool reads the business first and refuses one that is already a
  client (naming the half-created case, a client row with no Green Invoice id, separately), maps
  upstream's error for an unknown id to a validation error, validates email format up front, and its
  description says to check `accounter_list_clients` after any upstream error instead of calling
  again.
- **`accounter_create_contract`** — record a **client billing contract**, the row
  `accounter_get_contracts` lists. Mirrors `CreateContractInput` field for field: `clientId` (a
  client's business id), `startDate` / `endDate` (real calendar dates, end not before start),
  `amount` `{ value, currency }` per `billingCycle` (MONTHLY / ANNUAL), the `documentType` issued
  per billing, optional `product` (HIVE / STELLATE), `plan` (ENTERPRISE / PRO), `purchaseOrders`,
  `remarks`, `msCloud` (link to the signed agreement), `operationsLimit` (the full monthly
  operations count, e.g. `30000000000` for 30B a month — not millions; 0 when omitted), `isActive`
  (default true) and `deactivateContractIds` (upstream `deactivateContracts`, the UI's renewal
  path). The enums are validated locally and pinned to the schema by `schema-contract.test.ts`.
  Upstream `createContract` deactivates the listed contracts **before** inserting the new row, does
  not check that they belong to the client, and does not roll that back when the insert fails,
  reporting only a generic error — so the tool pre-reads `contractsByClient` and refuses any id that
  is not one of that client's contracts, and its description says to re-read with
  `accounter_get_contracts` before retrying.
- **`accounter_create_tax_category`** — create a **tax category**, the ledger account charges,
  businesses and financial accounts are booked to. Mirrors `InsertTaxCategoryInput` (`name`,
  `sortCode`, `irsCode`, `hashavshevetName`, `taxExcluded`, `revalueAtYearEnd`, `isActive`): the Tax
  Categories page's fields plus `hashavshevetName`. The owner is the write target. With a `sortCode`
  and no `irsCode`, the category stores no IRS code and follows the sort code's default. Upstream
  `insertTaxCategory` is not atomic (financial entity first, tax-category row second) and does not
  refuse a duplicate name, so the tool reads the owner's tax categories first and refuses an exact
  (case-insensitive) match with the existing id.
- **`accounter_create_financial_account`** — create a **financial account** (bank account, credit
  card, crypto wallet, deposit or securities account), the account a scraper's rows attach to by its
  number. Mirrors `CreateFinancialAccountInput` as the UI's "Add financial account" dialog fills it:
  `number`, `name`, `type`, `privateOrBusiness`, every `BankAccountInsertInput` field under
  `bankAccountDetails`, and `currencies` (a tax category per currency); `ownerId` is the write
  target. A `BANK_ACCOUNT` without `bankAccountDetails` (bank and branch number; 0 and 0 for an
  account outside a bank) is refused locally, as upstream would, and so is a currency listed twice.
  Upstream inserts the account, its bank details and its tax categories one after the other, not in
  one transaction, and nothing stops two accounts sharing a number — so the tool reads
  `financialAccountsByOwner` first and refuses a number the owner already has for the same type, and
  its description says not to retry blindly after an upstream error.
- **`accounter_update_admin_context`** — set fields of the business's **admin context**: which
  businesses, tax categories and tag the ledger uses for each role (the VAT authority, the bank,
  card and wallet businesses it treats as internal wallets, `payoneerBusinessId` for Payoneer fee
  rows, the fee, exchange-rate, depreciation, salary and reserve tax categories, …), the default
  currencies, `locality`, `dateEstablished` and `initialAccounterYear`. Mirrors `AdminContextInput`
  except `ownerId` (upstream updates the scoped business, the write target), the two deprecated
  foreign-securities fields (`updateSecuritiesContext` owns them) and `ledgerLock` (upstream refuses
  it here: the lock date moves only through `lockLedgerRecords` and `unlockLedger`). Upstream writes
  every column as `COALESCE($new, column)`, so only the fields passed change and none can be
  cleared; a call that sets nothing is refused before any round trip. The result reads each field it
  set back off the mutation's return value, `{ id, name }` for an id field. Unlike the other write
  tools it requires the **`business_owner`** role, because upstream `updateAdminContext` does
  (`@requiresRole`); `schema-contract.test.ts` checks the tool covers every input field and reads
  each one back.
- **`accounter_create_misc_expense`** — add a misc expense to a charge: a hand-entered ledger
  movement, booked from `creditorId` to `debtorId` (each a business or a tax category). Mirrors
  `InsertMiscExpenseInput` field for field (`creditorId`, `debtorId`, `amount`, `currency`,
  `description`, `invoiceDate`, `valueDate`). The generator turns it into one ledger record with the
  creditor credited and the debtor debited; a negative amount swaps the sides, and a
  foreign-currency amount is converted at the exchange rate of `valueDate`, which takes a bare
  `YYYY-MM-DD` (sent as midnight UTC) or an ISO 8601 date-time. Upstream `insertMiscExpense` fails
  with a generic error for a charge it cannot load, so the tool reads the charge first and refuses
  one that is not in scope; nothing guards against a duplicate row, so the description says to list
  the charge's misc expenses before calling again after an error. A zero amount and a creditor equal
  to the debtor are refused locally. An `APPROVED` charge goes back to `PENDING`. The ledger is not
  regenerated.
- **`accounter_update_misc_expense`** — edit a misc expense, or move it to another charge. Mirrors
  `UpdateMiscExpenseInput`, with its `chargeId` (the move) spelled `moveToChargeId`: the tool's own
  `chargeId` is the charge the expense is on, read first, as `accounter_delete_misc_expense` does,
  to refuse an id that is not one of its misc expenses and to capture the expense as it was
  (`previous`). Upstream writes every column as `COALESCE($new, column)`, so only the fields passed
  change and none can be cleared; a call that sets nothing is refused before any round trip. The
  move target is read too and refused when it is not a charge in scope (the foreign key would take a
  charge the caller cannot see). Upstream refuses a move that would leave the former charge empty,
  as for transactions. An `APPROVED` charge goes back to `PENDING` (both, on a move). The ledger is
  not regenerated.
- **`accounter_delete_misc_expense`** — delete a misc expense, e.g. one entered by hand for a fee
  that has since arrived as a real transaction. Upstream `deleteMiscExpense` takes only the id and
  returns `true`, so the tool also takes the `chargeId`, reads the charge first, and refuses an id
  that is not one of its misc expenses (listing the ones that are) before deleting anything; the
  expense is echoed as it was. Upstream deletes the charge too when that leaves it empty, so the
  tool reads the charge again and reports `deletedChargeId`. An `APPROVED` charge goes back to
  `PENDING`. The ledger is not regenerated.
- **`accounter_regenerate_ledger`** — regenerate the ledger of 1–20 charges, as the UI's button
  does. Upstream `regenerateLedgerRecords` handles each charge on its own and answers a result per
  charge (a `CommonError` for one not found, locked by the ledger lock, or failing to generate), so
  one failure does not stop the others. Its `records` are only the ones it wrote, so the tool reads
  every charge again (`nodes`) and reports its record count, its ledger status (VALID, DIFF or
  INVALID, as the UI shows it; anything but VALID sets `needsAttention`), the generator's errors and
  whether it balances. It leaves out `ledger.validate.isValid`, which ignores the generator's errors
  once the stored records match a fresh generation (always, right after regenerating), and
  `ledger.balance.unbalancedEntities`, which lists every entity with a non-zero net balance, tax
  categories included. Both calls are long-running.

- **`accounter_update_business`** — edit an existing business: mirrors `UpdateBusinessInput` field
  for field (the same fields as create, all optional, plus the required `businessId`), sending only
  what was passed, with the write target as `ownerId`. Upstream writes every column as
  `COALESCE($new, column)`, so a field cannot be cleared and the tool exposes no `null`; each
  `suggestions` list given replaces the stored list; a new `sortCode` leaves a stored `irsCode` in
  place (without one, the business follows the sort code's default); and for a client linked to
  Green Invoice the helper pushes address, city, zip, country and phone there too. A call that
  changes nothing is refused before any round trip.

- **`accounter_set_transfer_beneficiary_business`** — set (or, with `businessId: null`, clear) the
  business a saved transfer beneficiary is, through `setBankTransferBeneficiaryBusiness`. Later
  transfers to the beneficiary get that business as their counterparty first (match reason
  `SAVED_BENEFICIARY`); transfers already made are not changed, as the manual automations assign the
  ones still without a counterparty on their next run.

All of them require `business_owner`/`accountant`, target exactly one business, are audit-logged,
and are never retried.

## Upstream GraphQL client

Tool handlers talk to the Accounter GraphQL server through a single hardened client
(`src/upstream/graphql-client.ts`): a strict per-request **timeout** with cancellation, **bounded
retries** for idempotent read failures only (network errors, timeouts, and 5xx — never 4xx
auth/validation errors, GraphQL-level errors, or **any write**), **header propagation** of the
correlation id, the caller's `Authorization` bearer token, and the resolved read scope as
`x-business-scope`, and **sanitized** upstream errors (no stack traces or internal details). Phase 1
is read-only: mutations/subscriptions are refused, and there is **no** generic "execute anything"
surface — tools use typed read-only wrappers via `createReadOperation`.

A tool may mark a call **long-running** (`{ longRunning: true }`), which swaps the ordinary
`GRAPHQL_UPSTREAM_TIMEOUT_MS` budget for `GRAPHQL_UPSTREAM_LONG_TIMEOUT_MS`. Two calls use it today:
document ingestion (a write: fetch, upload and OCR) and the VAT report (a read that validates every
charge in the month). A long-running read is still retried on 5xx and network failures, but not on a
timeout — a retry would multiply an already long wait.

## Identity & tenant scope

A verified token is mapped to an `McpAuthContext` — `userId`, `roles` (token scopes), business
`memberships`, and a `defaultReadScope` (every business the user belongs to). Memberships are
resolved from the Accounter GraphQL server by forwarding the caller's bearer token to a dedicated
`myMemberships` query (`src/upstream/memberships.ts`) — never derived from token claims — so tenant
membership is always authoritative from the server's database. The membership source is a pluggable
seam (`MembershipSource`) for testing. Requested scope narrowing is validated against the user's
memberships: any business id outside them is rejected rather than silently dropped. These shapes and
rules mirror the server package's tenant-isolation model
(`packages/server/src/shared/helpers/auth-scope.ts`).

**RLS upstream is the enforcement point.** The resolved read scope is forwarded on every tool call
as the `x-business-scope` header, which the Accounter server turns into `app.current_business_scope`
and applies through row-level security. MCP-side narrowing is the _first_ gate, not the only one: it
rejects out-of-scope ids early with a legible `AUTHORIZATION_ERROR`, but the database is what
actually constrains the rows. This matters for the argument-less upstream queries (`allTags`,
`taxCategories`), which have no filter arguments to narrow — the header is the only mechanism
available to them.

The context is built once in `execute.ts`, where the resolved scope is known, and handlers receive
it as `context.upstream`. A handler therefore cannot forget to forward the scope; a registry-wide
test asserts every registered tool sends the header.

Two deliberate exceptions:

- **The membership bootstrap is never scoped.** `myMemberships` is the query that _discovers_ the
  scope, so scoping it would be circular, and a stale or unknown id would fail the whole request at
  authentication time rather than returning an empty list.
- **An empty scope sends no header at all.** Upstream reads an absent `x-business-scope` as "all of
  the caller's memberships", so emitting an empty header would widen the scope rather than narrow it
  — the exact opposite of the intent.

## OAuth discovery

`GET /.well-known/oauth-protected-resource` serves an
[RFC 9728](https://www.rfc-editor.org/rfc/rfc9728) protected-resource metadata document so Claude
clients can discover the authorization server:

```json
{
  "resource": "<MCP_PUBLIC_BASE_URL>",
  "authorization_servers": ["<AUTH0_ISSUER_URL>"],
  "bearer_methods_supported": ["header"]
}
```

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
`latencyMs`, `userId`, `correlationId`, `businessScopeSize`, and result-size fields. The
request-level logs cannot carry this: every MCP call is the same `POST /mcp`.

A tool can enrich its own line through the optional `observe` hook on its `ToolDefinition`
(`src/tools/registry.ts`). The hook is pure, guarded against throwing, and deliberately separate
from `ToolResult` — `tools/call` returns the result object verbatim as the JSON-RPC payload, so
anything attached there would be sent to the caller. Tool-supplied fields are merged _beneath_ the
canonical ones, so a tool cannot misreport its own name, outcome, or caller.

`accounter_explain_terminology` uses it to record what callers ask the glossary — `requestedTerms`
(verbatim), `matchedTerms` (canonical), `missedTerms`, `requestedTopics` and `glossaryMode` — plus
the `glossary_term_requests`, `glossary_term_misses` and `glossary_mode` label counters. What a
caller looks up is the clearest available read on the vocabulary they arrived with, and
`missedTerms` is a self-maintaining backlog of glossary entries to write.

The write tools use it too. A write result has none of the shared list-shape fields, so without a
hook its usage line would record _that_ a write happened and nothing about what it did:
`accounter_upload_documents` reports `documentSource` (`urls` vs `inline`), `targetCharge`
(`existing` vs `new`), `requestedDocumentCount`, `uploadedCount`, `failedCount` and `chargeCreated`
plus `document_upload_source` and `document_upload_target` counters, and
`accounter_update_charges_tags` reports `requestedChargeCount`, `updatedChargeCount`,
`addedTagCount` and `removedTagCount` — the gap between requested and updated is how a model working
from stale charge ids becomes visible. This line is the complement to the `audit: true` line each
write already emits _before_ its handler runs: the audit line names the records, this one says what
applied. Neither carries document content, filenames, or URLs.

See [`docs/operations-runbook.md`](./docs/operations-runbook.md) §3.1 (handshake), §3.2 (modern-era
probes) and §3.3 (tool calls) for the full field references and the `jq` extraction recipes (client
versions, most-requested terms, missing terms, tool popularity).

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
server to Claude Desktop as a custom connector — HTTPS tunnel, Auth0 application, connector fields,
and a troubleshooting table — see [`docs/local-development.md`](./docs/local-development.md). Note
that Claude requires an HTTPS connector URL, so `http://localhost:3100` cannot be used directly.

### Local dev-auth mode (no Auth0)

To drive the tools against a GraphQL server on your own machine without an Auth0 token, for example
from a local agent, set `MCP_LOCAL_DEV_AUTH_USER_ID` to a `business_users.user_id`. Every
`POST /mcp` request is then served as that user with **no token check**. The membership lookup and
every tool call go upstream with `X-Dev-Auth: <user id>` instead of `Authorization`; anything the
caller sends in `Authorization` is ignored and never forwarded.

It is off by default, and the server refuses to start with it unless all of these hold:

- `GRAPHQL_UPSTREAM_URL` is on `localhost`, `127.0.0.0/8` or `::1`, so the header never leaves the
  machine;
- `MCP_PUBLIC_BASE_URL` is on one of those hosts too, so the server is not published as a connector;
- `NODE_ENV` is not `production`.

With it on, the server listens on `127.0.0.1` only and logs a warning plus a banner at startup. It
also refuses (403) any request whose `Origin` header is not `MCP_PUBLIC_BASE_URL`: without a token,
that is what stops a web page open in your browser from calling the tools as this user. CLI and
desktop MCP clients send no `Origin` and are unaffected; a browser-based client (such as MCP
Inspector) works only if `MCP_PUBLIC_BASE_URL` is its origin. Only plain `localhost` counts as a
loopback name, not its subdomains (`app.localhost`): Node resolves those through the system
resolver, which may ask a network DNS server. The upstream honours `X-Dev-Auth` only when it runs
with `ALLOW_DEV_AUTH=1`. `yarn local:tenant` (repo root) creates a local tenant and prints a user id
and the command to start that server.

```bash
MCP_PUBLIC_BASE_URL=http://localhost:3100 GRAPHQL_UPSTREAM_URL=http://localhost:4000/graphql \
  AUTH0_ISSUER_URL=https://unused.invalid/ AUTH0_AUDIENCE=unused \
  MCP_LOCAL_DEV_AUTH_USER_ID=1bb10fc7-90de-5fe9-9e2a-102fb80b9bee \
  yarn workspace @accounter/mcp-server dev
curl -sX POST http://127.0.0.1:3100/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"accounter_list_business_memberships","arguments":{}}}'
```

The Auth0 variables are still required by the configuration schema, but nothing contacts Auth0 in
this mode, so any well-formed values do.

### MCP endpoint

The transport lives at `POST /mcp` and accepts JSON-RPC 2.0. Requests **must** carry a valid Auth0
bearer token in the `Authorization` header. The token is verified (signature via the tenant JWKS,
plus `issuer`, `audience`, and expiry). A request with no token gets a `401` pointing at the
protected-resource metadata document; a request with an invalid/expired token gets a `401` with
`error="invalid_token"`. Supported methods: `initialize`, `ping`, `tools/list`, and `tools/call`
(the curated tools; the internal `accounter_smoke_ping` tool is still dispatchable by name but is no
longer advertised by `tools/list`). Unknown methods return a deterministic JSON-RPC `-32601` error;
notifications receive `202 Accepted` with no body.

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
| `AUTH0_ISSUER_URL`                 | yes      | —                        | Auth0 issuer/tenant URL used to validate access tokens             |
| `AUTH0_AUDIENCE`                   | yes      | —                        | Expected `aud` claim for incoming access tokens                    |
| `GRAPHQL_UPSTREAM_URL`             | yes      | —                        | Base URL of the Accounter GraphQL server the tools call            |
| `MCP_SERVER_PORT`                  | no       | `3100`                   | TCP port the HTTP transport listens on                             |
| `MCP_ENABLED`                      | no       | `1`                      | Master kill-switch (`1` on / `0` off)                              |
| `MCP_TOOL_ALLOWLIST`               | no       | `''` (all tools)         | Comma-separated tool names to expose; empty exposes every tool     |
| `MCP_ENABLE_WRITE_TOOLS`           | no       | `0`                      | Expose mutating (write) tools (`1` on / `0` off)                   |
| `MCP_LEGACY_TOOLS`                 | no       | `listed`                 | Per-capability tools: `listed` (as stubs), `callable` or `off`     |
| `AUTH0_JWKS_URL`                   | no       | derived from issuer      | JWKS endpoint; defaults to `<issuer>/.well-known/jwks.json`        |
| `MCP_LOCAL_DEV_AUTH_USER_ID`       | no       | — (off)                  | Local only: act as this user, send `X-Dev-Auth` upstream (below)   |
| `GRAPHQL_UPSTREAM_TIMEOUT_MS`      | no       | `10000`                  | Upstream GraphQL request timeout budget (ms)                       |
| `GRAPHQL_UPSTREAM_LONG_TIMEOUT_MS` | no       | `300000`                 | Budget for long-running calls (document ingestion, VAT report)     |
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
yarn workspace @accounter/mcp-server bench:agent # tasks with both sets of tools (bench/agent/README.md)
```

## Smoke test

With the four required env vars set and the server running
(`yarn workspace @accounter/mcp-server dev`):

```bash
# 1. Health (no auth) → 200 {"status":"ok",...}
curl -s http://localhost:3100/health

# 2. OAuth discovery (no auth) → resource + authorization_servers
curl -s http://localhost:3100/.well-known/oauth-protected-resource

# 3. Unauthenticated MCP call → 401 with a WWW-Authenticate resource_metadata pointer
curl -si -X POST http://localhost:3100/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | grep -i -E 'HTTP/|www-authenticate'

# 4. Authenticated tool list → the curated tools, accounter_list_business_memberships first
#    (accounter_smoke_ping is dispatchable but intentionally not listed)
TOKEN=<a valid Auth0 access token for AUTH0_AUDIENCE>
curl -s -X POST http://localhost:3100/mcp -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

# 5. Discover the businesses you can read → [{ memberBusinessId, name, role }]
curl -s -X POST http://localhost:3100/mcp -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"accounter_list_business_memberships","arguments":{}}}'

# 6. Authenticated tool call, scoped to one of those ids.
#    The response echoes scope.memberBusinessIds and every row carries ownerId.
curl -s -X POST http://localhost:3100/mcp -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"accounter_list_tags","arguments":{"memberBusinessIds":["<memberBusinessId from step 5>"]}}}'

# 7. Negative check: an id outside your memberships must be REJECTED, not ignored.
#    Expect isError: true and code AUTHORIZATION_ERROR.
curl -s -X POST http://localhost:3100/mcp -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"accounter_list_tags","arguments":{"memberBusinessIds":["00000000-0000-4000-8000-000000000000"]}}}'

# 8. Securities: the portfolio, then the trades behind one row.
#    Expect byCurrency subtotals and a caveats array, and a securityBusinessId to
#    carry into step 9.
curl -s -X POST http://localhost:3100/mcp -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"accounter_list_security_holdings","arguments":{}}}'

# 9. Executions for one security, newest first, with charge links.
#    Run it twice with pageSize 5 and 100: the same execution must report the same
#    chargeId either way — that invariant is why includeCharges needs the securities named.
curl -s -X POST http://localhost:3100/mcp -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"accounter_get_security_executions","arguments":{"securityBusinessIds":["<securityBusinessId from step 8>"],"includeCharges":true,"pageSize":5}}}'

# 10. Clients, then the contracts behind one. Expect integrations to carry only
#     the keys actually configured, and no Green Invoice API call in the server log.
curl -s -X POST http://localhost:3100/mcp -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"accounter_list_clients","arguments":{}}}'

# 11. The businessId from step 10 is already a clientIds value — no translation.
curl -s -X POST http://localhost:3100/mcp -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":8,"method":"tools/call","params":{"name":"accounter_get_contracts","arguments":{"clientIds":["<businessId from step 10>"]}}}'

# 12. The same clients, seen from the directory: every row carries isClient, and
#     the filter is applied upstream so totalCount describes the filtered set.
curl -s -X POST http://localhost:3100/mcp -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":9,"method":"tools/call","params":{"name":"accounter_list_businesses","arguments":{"isClient":true}}}'
```

The automated equivalent of steps 1–12 (with the Auth0 verifier and upstream mocked) lives in
`src/__tests__/mcp-e2e.test.ts` and runs with `yarn workspace @accounter/mcp-server test`.

## Troubleshooting

| Symptom                                                                         | Likely cause / fix                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Process exits at startup with `[env] Invalid environment …`                     | A required env var is missing/malformed. The printed report lists each offending key; fix and restart. Required: `MCP_PUBLIC_BASE_URL`, `AUTH0_ISSUER_URL`, `AUTH0_AUDIENCE`, `GRAPHQL_UPSTREAM_URL`.                                                                                                                                                                      |
| `POST /mcp` returns `401` with no `error`                                       | No bearer token. The `WWW-Authenticate` header points at the metadata document.                                                                                                                                                                                                                                                                                            |
| `POST /mcp` returns `401` with `error="invalid_token"`                          | Token failed verification (signature/JWKS, `iss`, `aud`, or expiry). Confirm the token's audience matches `AUTH0_AUDIENCE` and the issuer matches `AUTH0_ISSUER_URL`.                                                                                                                                                                                                      |
| `/mcp` and `/.well-known/...` return `404` (`/health` + `/metrics` still `200`) | The kill-switch is on (`MCP_ENABLED=0`) — only the MCP transport and its OAuth metadata route are disabled; `/health` and `/metrics` stay up. Set `MCP_ENABLED=1`.                                                                                                                                                                                                         |
| Tool result `isError: true`, code `UPSTREAM_ERROR`/`TIMEOUT_ERROR`              | The Accounter GraphQL server was unreachable/slow. Check `GRAPHQL_UPSTREAM_URL` and `GRAPHQL_UPSTREAM_TIMEOUT_MS` (uploads and the VAT report: `GRAPHQL_UPSTREAM_LONG_TIMEOUT_MS`); read timeouts are retried (bounded) unless long-running, 4xx/GraphQL errors never are, and a timed-out **write** is non-retryable — it may still be running upstream, so verify first. |
| Tool result code `AUTHORIZATION_ERROR`                                          | The caller lacks a required role, requested a business outside their memberships, or has no memberships. Verify the token's scopes and the server-side `business_users` rows.                                                                                                                                                                                              |
| Tool result code `RATE_LIMIT_ERROR` with `retryAfterMs`                         | Per-`{user, scope, tool}` window exceeded. Back off for `retryAfterMs`, or tune `MCP_RATE_LIMIT_CONFIG`.                                                                                                                                                                                                                                                                   |

## Write tools

Twenty mutating tools are available, and all are **hidden unless `MCP_ENABLE_WRITE_TOOLS=1`**:

| Tool                                          | What it does                                                                               |
| --------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `accounter_update_charges_tags`               | Adds and/or removes tags across one or more charges (tag **ids**, not names)               |
| `accounter_create_tag`                        | Creates a tag, optionally nested under another; refuses a name that already exists         |
| `accounter_upload_documents`                  | Uploads documents — by URL or inline base64 — to an existing charge or a new one           |
| `accounter_update_charge`                     | Edits a charge's description, type, optional-documents/VAT flags and business trip         |
| `accounter_update_charges`                    | Sets description and/or type on up to 50 charges, each with its own values                 |
| `accounter_merge_charges`                     | Folds charges into a base charge (transactions, documents and ledger move; rest deleted)   |
| `accounter_update_transactions`               | Sets counterparty, charge and/or fee flag on a batch of bank/card rows                     |
| `accounter_update_document`                   | Moves a document to another charge and/or fixes its extracted fields and parties           |
| `accounter_delete_document`                   | Deletes a document (and its charge, when the document was all it held)                     |
| `accounter_create_business`                   | Adds a business to the directory for use as a counterparty                                 |
| `accounter_update_business`                   | Edits an existing business's contact details, identifiers and bookkeeping attributes       |
| `accounter_set_transfer_beneficiary_business` | Sets (or clears) the business a saved foreign-transfer beneficiary is                      |
| `accounter_create_client`                     | Makes a directory business a client (and creates its Green Invoice customer)               |
| `accounter_create_contract`                   | Records a client billing contract (optionally retiring the previous term)                  |
| `accounter_create_tax_category`               | Creates a tax category; refuses a name that already exists                                 |
| `accounter_create_financial_account`          | Creates a bank account, card or wallet with its bank details and tax categories            |
| `accounter_update_admin_context`              | Sets which businesses and tax categories the ledger uses for each role (owner only)        |
| `accounter_create_misc_expense`               | Adds a hand-entered ledger movement (creditor to debtor) to a charge                       |
| `accounter_update_misc_expense`               | Edits a misc expense's parties, amount, dates or description, or moves it elsewhere        |
| `accounter_delete_misc_expense`               | Deletes a misc expense from a charge (and the charge, if that leaves it empty)             |
| `accounter_regenerate_ledger`                 | Regenerates the ledger of up to 20 charges and reports whether each validates and balances |

Seven of them exist for one workflow: a model reviews the missing-information charges (no
counterparty, no document, no tag, no transaction) with the read tools, proposes a fix per charge,
and — once a person confirms — applies it through these rather than handing back a to-do list for
the Accounter UI. `accounter_create_client` and `accounter_create_contract` serve the other,
onboarding a signed customer: directory entry, then client, then the billing agreement against it.
Three set up a new account source — a bank or payment platform — before its first ingestion: its tax
category, its financial account, and its business's role in the admin context. The last four close a
review: adding, correcting or removing the hand-entered misc expenses (one a real row has replaced,
say), and regenerating the ledger of the charges the other writes touched, which none of them does.
They are deliberately thin: each wraps one existing upstream mutation and adds only input
validation, result mapping and the shared write guards.

The default is off so that upgrading a running deployment never silently grants the model write
access — an operator opts in per environment. `MCP_TOOL_ALLOWLIST` composes on top and can narrow
which write tools are exposed, but naming one in the allowlist can never turn writes on. A tool
excluded by either control is reported as `Unknown tool`, exactly like a nonexistent one, so neither
control announces the capability it is hiding.

Four properties hold for every mutating tool, enforced centrally rather than per tool:

- **A separate, guarded client path.** `UpstreamGraphQLClient.query()` still refuses anything that
  is not a read; `mutate()` / `mutateMultipart()` refuse anything that is not a _single_ top-level
  mutation. Neither can send the other's traffic.
- **No retries.** A mutation is not idempotent, so a timed-out or failed write surfaces to the
  caller rather than being re-sent and possibly double-applied.
- **A single write target.** A read may span every membership; a write must resolve to exactly one
  business. An ambiguous scope is refused with an actionable message (pass `memberBusinessId`)
  rather than resolved by picking one.
- **An audit line per call**, emitted _before_ the handler runs, carrying the tool, user,
  correlation id, write-target business, and affected id counts — never file contents, filenames, or
  tokens.

Two tool-specific rules worth knowing:

- `accounter_upload_documents` requires exactly one of `chargeId` or `newCharge`. The upstream
  mutation _creates a new charge_ whenever `chargeId` is omitted, which is not a side effect the
  model should trigger by leaving a field blank — so creating one takes an explicit `newCharge`
  object (`{}` is enough). Upstream creates that charge, its description, its tags and its documents
  in one transaction, after OCR and only if at least one document succeeded, so a failed call leaves
  no empty charge. No transaction is matched or merged into it: it waits in the regular
  charge-matching queue, exactly like a charge from the ingestion email. A `newCharge` call that
  times out may still have completed, so the tool description tells the model to look for the charge
  before resending (see I6 in `docs/todo.md`). `isSensitive` is pinned to `false` and is
  deliberately absent from the input schema — the upstream name is misleading, since `getOcrData`
  returns early with `documentType: UNPROCESSED` whenever it is set, so `true` does not so much mark
  a document sensitive as skip OCR entirely and land it with no amount, date, counterparty, or
  serial.
- `accounter_update_charges_tags` is incremental, not a replacement: tags not named in
  `removeTagIds` stay. Removals are applied before additions, so a tag id passed in _both_ lists
  ends up added.
- A move never deletes a charge here. Upstream deletes a former charge that a move
  (`updateTransactions`, `updateDocument`, `updateMiscExpense`; onto an existing charge or an
  all-zero-UUID unlink) left with no transactions, documents or misc expenses. These tools send
  `X-Agent-Client`, and upstream refuses an agent that move before anything changes: merge the
  charges with `accounter_merge_charges` instead.
- The three tools that cannot be undone (`accounter_merge_charges`, `accounter_delete_document`,
  `accounter_delete_misc_expense`) take two calls. Upstream answers the first with a preview and a
  token instead of the change; the tool relays the token in its error, and the same arguments plus
  `confirm: "<token>"` apply it. The token is bound to the caller and the exact arguments and
  expires after a few minutes.
- A charge's counterparty is **not** a charge field. `accounter_update_charge` rejects
  `counterpartyId` on purpose — upstream computes the counterparty from the businesses on the
  charge's transactions and the creditor/debtor on its documents, so the edit lives in
  `accounter_update_transactions` and `accounter_update_document`. The
  `UpdateChargeInput.counterpartyId` field in the schema is accepted and ignored by the resolver,
  which is exactly the silent no-op the tool refuses to offer.
- `accounter_merge_charges` and `accounter_delete_document` are not reversible from the MCP side.
  Their descriptions tell the model to read the records back (`accounter_get_charges`,
  `accounter_get_documents`) before calling, and a client building a review flow should put the
  human confirmation in front of these two in particular.

### Uploading by URL

`documentUrls` is the path to reach for. The **server** fetches each URL and ingests the result, so
the bytes never pass through the model — which is what every limit in the next section is working
around. There is no size cap on this branch. Google Drive share links work (they are resolved
through the Drive API, because `/file/d/<id>/view` returns an HTML page rather than the file), as
does any direct download link.

A server that fetches caller-supplied URLs is an SSRF primitive, so
`packages/server/src/modules/documents/helpers/fetch-remote-document.helper.ts` guards it: private,
loopback, link-local (the cloud metadata address included) and CGNAT ranges are refused,
`localhost`/`.local` are refused by name, non-`http(s)` schemes are refused, and redirects are
followed **manually** so every hop is re-validated — checking only the submitted URL is how this
guard is usually bypassed, since the redirect target is attacker-controlled too. Bytes, redirects,
and wall-clock time are capped, and the content type is read from the _response_, never from the
URL's extension: a `.pdf` link that answers with `text/html` is a login page, and storing it would
file a web page as a financial record.

The audit line records `documentUrlsCount` only, never the URLs themselves — a signed download link
carries an access token.

### Why inline upload is small

`accounter_upload_documents` caps a document at **256KB** and a call at **512KB**, decoded. That is
far below what the upstream mutation could take, and the reason is the transport, not the backend.

Inline base64 makes the _model_ the transport: it has to emit the entire encoded file as tool
arguments. Base64 tokenizes at roughly 3 characters per token, so a 277KB PDF costs on the order of
100k output tokens — past a single message's budget. Three ceilings apply, and the model's is the
tightest:

| Ceiling                                           | Effective limit                              |
| ------------------------------------------------- | -------------------------------------------- |
| Model's per-message output budget                 | a few tens of KB of file                     |
| `MAX_MCP_BODY_BYTES` (1MB JSON-RPC body)          | ~700KB decoded, after base64's 4/3 expansion |
| `MAX_DOCUMENT_BYTES` / `MAX_TOTAL_DOCUMENT_BYTES` | 256KB / 512KB                                |

An earlier revision advertised 5MB per file, which the body cap made unreachable — the request died
as a 413 before the tool's own check ran. `tools/__tests__/upload-limits.test.ts` now asserts the
caps against `MAX_MCP_BODY_BYTES` so the two cannot drift apart again.

Over-size errors deliberately name the alternative rather than just reporting a number. Without
that, the model's natural move is to downscale or re-encode the file until it fits — which for a
scanned receipt means archiving a degraded copy of a legal financial record. The alternative is
`documentUrls`: put the file somewhere fetchable and pass the link, and none of these ceilings
apply.

## Known limitations

- There is no generic "run any query" surface: every capability is a curated tool with a strict
  input schema, and the upstream client's read and write paths are separately guarded.
- Responses are **bounded** (date ranges ≤ 1096 days, page sizes ≤ 500, list caps of 200–1000
  depending on the tool, a 60KB payload-size guard — 120KB for `accounter_vat_report` — every cap is
  an exported `MAX_*` constant so the suite asserts it rather than this file being the record) —
  very large result sets are truncated with a `truncated`/`continuation` hint rather than streamed
  in full. Inline uploads are bounded too: ≤ 10 documents, 256KB per file and 512KB per call once
  decoded, against a MIME allowlist. Inline base64 is only viable for small files at all — see
  [Why inline upload is small](#why-inline-upload-is-small).
- Rate limiting and metrics are **in-process** (per replica); there is no shared/Redis-backed
  limiter or Prometheus exposition yet (the limiter and metrics are behind swappable seams).
- Tracing is exported to OpenTelemetry/Grafana Tempo (opt-in via `OTEL_ENABLED=1`), but metrics
  remain in-process (`GET /metrics`) and are not yet exported over OTLP.
- Writes carry **no idempotency key**, so a client that retries a call it never saw the result of
  can duplicate an upload. The tools themselves never retry (see above), and tag updates are
  naturally idempotent, but document uploads are not.
- The server's **accountant-approval degradation** runs upstream inside `batchUploadDocuments`; the
  connector does not model it, so it is not reflected in the tool's response.
