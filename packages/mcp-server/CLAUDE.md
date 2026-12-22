# MCP Server Package

Remote MCP server that gives Claude clients Accounter's GraphQL API. There are two sets of tools:

- **Schema-native** (`src/native/`): `accounter_search`, `accounter_query`, `accounter_mutate`,
  `accounter_feedback`. This is the surface a model is sent to, and where new work goes. See
  [Schema-native tools](#schema-native-tools) below and `docs/agent-api/README.md`.
- **Per-capability** (`src/tools/`): one tool per upstream operation, the previous surface, served
  according to `MCP_LEGACY_TOOLS`. Do not add a tool here for a new capability: add it to the
  GraphQL schema (and, if it is a common task, to the server's operation catalog) and the native
  tools reach it.

`README.md` is the long-form reference.

## Schema-native tools

- `src/native/tools.ts` — the four tools and their registry (`nativeToolRegistry`), listed before
  the per-capability ones. `instructions.ts` builds the per-caller server instructions.
- `upstream.ts` — the GraphQL server as these tools use it: search (`/graphql/schema`), the
  operation catalog, execution with the `X-Agent-Client` header.
- `document.ts` (parsing, `each`), `encode.ts` (compact text, the result budget), `reduce.ts`,
  `files.ts`, `business.ts`, `render.ts` (errors, previews, confirmations).
- **No rule here.** Which mutations an agent may call, dry runs, atomic batches, confirmations and
  limits are enforced by the GraphQL server: the generic rules are the plugins of
  `packages/yoga-plugin-agent-api`, and `packages/server` wires them to Accounter
  (`packages/server/src/plugins/agent-plugins.ts`, `packages/server/src/agent/`,
  `packages/server/src/modules/agent/`). If a change needs a safety rule, it goes there, where every
  agent client is held to it.
- **Connecting an assistant** is documented twice, and the two must agree:
  `docs/agent-api/connect-your-ai-assistant.md` for users and `docs/connecting-clients.md` for
  operators.
- The text these tools return is read by a model and parsed back by the benchmark
  (`bench/agent/table.ts`): a change to `encode.ts` must keep both true. Run
  `yarn workspace @accounter/mcp-server bench:agent` (see `bench/agent/README.md`) after changing
  result shaping, and refresh the ratios in that README and in `docs/agent-api/README.md`.
- The four tool descriptions and the instructions are in a model's context for the whole session.
  Keep them short: `native-surface.test.ts` holds the size of the four definitions, and
  `instructions.test.ts` the lengths a client may cut the instructions at.

## Per-capability tools: layout

- `src/tools/<name>.ts` — one file per tool family; a `ToolDefinition` (zod input, policy, handler,
  `observe`). Write tools end in `-write.ts`.
- `src/tools/registry-instance.ts` — registration order **is** the order the model sees: reads
  first, writes last.
- `src/tools/__tests__/` — per-tool tests plus registry-wide contracts (`scope-forwarding`,
  `usage-log`, `description-contract`, `schema-contract`, `mirroring-contract`,
  `registry-instance`). Every new tool must be added to the fixtures in `scope-forwarding` and
  `usage-log` (`ARGS_BY_TOOL` + the fake upstream's `dataFor`), and every write tool to
  `description-contract`'s write-result table.
- `src/__tests__/mcp-e2e.test.ts` — exposure checks (`WRITE_TOOLS` must list every mutating tool).
- `src/gql/index.ts` — generated from the `/* GraphQL */` documents in `src/tools/**`; run
  `yarn generate` from the repo root after adding or changing one. Fragment types are named
  `<FragmentName>Fragment`, operations `<OperationName>Query` / `<OperationName>Mutation`.

## Before changing a per-capability tool — reuse what exists

Grep `src/tools/` before declaring anything. These already exist and must be imported, not
re-declared:

| Need                                   | Use                                                              |
| -------------------------------------- | ---------------------------------------------------------------- |
| `ChargeType` / `AccountantStatus` list | `charge-filters.ts` (`CHARGE_TYPES`, …)                          |
| `DocumentType` list                    | `document-details.ts` (`DOCUMENT_TYPES`)                         |
| charge `__typename` → `chargeType`     | `entity-shapes.ts` (`chargeTypeFromTypename`) — never a regex    |
| `YYYY-MM-DD` input                     | `dates.ts` (`TIMELESS_DATE` + `parseCalendarDate` for validity)  |
| ISO alpha-3 country                    | `country-codes.ts` (`countryCodeInput`, mirrors the server enum) |
| scope inputs / description suffixes    | `scope-input.ts`                                                 |
| write result envelope                  | `output.ts` (`shapeWriteResult`, `writeResultDescription`)       |

`schema-contract.test.ts` pins the shared lists to `schema.graphql`; a private copy in a tool file
goes stale silently.

## Every claim in a description must be read off the resolver

Tool descriptions and README prose are what the model acts on, so a wrong sentence is a bug, not a
typo. Before describing what an upstream mutation does, read its resolver in
`packages/server/src/modules/<module>/resolvers/` **end to end**, including the branches you are not
calling. Things that have bitten before:

- `UpdateChargeInput.counterpartyId` exists in the schema and is ignored by `updateCharge`; a
  charge's counterparty is derived from its transactions and documents.
- `updateTransactions` / `updateDocument` / `updateMiscExpense` delete an emptied former charge on
  **any** `chargeId` move. These tools send `X-Agent-Client` (`src/upstream/default-client.ts`), and
  the server refuses an agent a move that would empty a charge (`AGENT_WOULD_DELETE_CHARGE`): never
  clean up client-side, send the model to `accounter_merge_charges`.
- The server answers a destructive mutation from an agent with a preview and a token, not the
  change. A tool over one (`accounter_merge_charges`, `accounter_delete_document`,
  `accounter_delete_misc_expense`) takes `confirm` (`scope-input.ts`) and passes it as
  `{ ...context.upstream, confirm }`; `graphql-client.ts` turns the first answer into the error that
  carries the token.
- `EMPTY_UUID` on `updateTransactions` creates **one** new charge for all listed rows.
- `mergeCharges` returns the base charge as loaded **before** `fields` are applied.
- `updateDocument` takes the document currency from `amount` only; `vat.currency` is ignored.
- `insertNewBusiness` is not transactional (entity first, business row second).
- `CountryCode` is a scalar in the schema but an enum on the server
  (`packages/server/src/shared/enums.ts`).

When a schema input has more fields than the tool exposes, either expose them all (the default: the
Accounter UI does) or say in the tool's doc comment why a field is left out.

## Prose that counts tools

These state how many per-capability tools there are and go stale when one is added or removed:

- `src/tools/terminology.ts` header comment ("unlike the other N").
- `README.md` — the tool list, the write-tools table and the "Phase 2" paragraph.
- `bench/agent/README.md` and `docs/agent-api/README.md` ("42 per-capability tools").

The server's instructions (`src/native/instructions.ts`) name the four native tools and count
nothing.

## Write tools

Every mutating tool: `policy.mutating: true` plus `requiredRoles: ['business_owner','accountant']`
and `requiresBusinessScope: true` (pinned by `registry-instance.test.ts`); `memberBusinessId` via
`writeTargetBusinessIdInput`; send only the fields the caller passed (upstream treats absent as
"leave as is" and `null` as "clear"); refuse a no-op before any round trip with `ToolInputError`;
map a `CommonError` member to a non-retryable `UpstreamError`; a GraphQL document on the write path
must **start** with `mutation` (put fragments after the operation). A write may do reads around its
mutation (`context.client.query`) — a pre-read to capture state, a re-read when the mutation's own
return value is stale — but exactly one mutation per `mutate()` call.

## Before opening a PR

1. `yarn generate`, `tsc --noEmit`, `yarn lint` (Oxlint), `prettier --check`, `vitest run` in this
   package.
2. Add a changeset under `.changeset/` (`'@accounter/mcp-server': minor|patch`).
3. Re-read every description you wrote against the resolver it describes (the list above is the kind
   of thing a reviewer running an adversarial pass over the diff will find).
