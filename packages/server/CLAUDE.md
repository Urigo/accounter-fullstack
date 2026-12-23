# Server Package

GraphQL API built with `graphql-modules`, Postgres, and `graphql-codegen`.

## Module Structure

Each module in `src/modules/<name>/` contains:

- `typeDefs/*.graphql.ts` — schema definitions using `gql` tag from `graphql-modules`
- `resolvers/*.resolver.ts` — query, mutation, and field resolvers
- `providers/*.provider.ts` — data access layer with `@Injectable()` decorator
- `helpers/*.helper.ts` (optional) — shared helper functions for resolvers/providers
- `types.ts` — centralizes re-exports of module-related types (from `__generated__/` and custom
  wrappers)
- `index.ts` — module registration via `createModule()`

## Existing Modules

accountant-approval, admin-context, agent, annual-audit, app-providers, auth, bank-deposits,
business-trips, charges, charges-matcher, charts, common, contracts, corporate-taxes, countries,
deel, depreciation, discussions, dividends, documents, email-ingestion, exchange-rates,
financial-accounts, financial-entities, foreign-securities, green-invoice, ledger,
manual-automations, misc-expenses, onboarding, price-indexes, provider-credentials, report-1214,
report-973, reports, salaries, scraper-ingestion, sort-codes, tags, tax-incentives, transactions,
vat

> **Deprecated:** `gmail-listener` remains only as a backward-compat re-export shim
> (`gmailListenerModule = emailIngestionModule`) for the legacy listener package, which is
> superseded by the v2 `email-ingestion-gateway`. Its GraphQL surface (`businessEmailConfig`,
> `insertEmailDocuments`) is `@deprecated` and scheduled for removal after cutover. New code must
> import from `email-ingestion` directly.

## Provider Patterns

- Must have the `@Injectable` decorator, or DI fails silently. The default is
  `@Injectable({ scope: Scope.Operation, global: true })`: one instance per request, so it can hold
  the request's auth context and DataLoaders. Use `Scope.Singleton` only for a provider with no
  per-request state, such as a sync job, shared reference data (`countries`) or an external client.
- Inject TenantAwareDBClient via constructor for DB access.
- Use DataLoader pattern for N+1 prevention in field resolvers.
- In a batch function, match the rows to the keys with `findByKeys` / `filterByKeys`
  (`src/shared/helpers/batch-results.ts`), not `keys.map(key => rows.find(...))`. Batches reach
  thousands of keys, and searching the rows for every key grows with keys times rows.
- Resolvers must never query the DB directly — always go through providers.
- DataLoader `.load()` return types vary — some are `T | Error` (narrow with `instanceof Error`),
  others `T | undefined`. Check the batch fn.
- pgtyped parses the SQL inside `sql` tags, comments included. In a `--` comment, an apostrophe or a
  semicolon breaks codegen and a `$` followed by a name is read as a parameter. A comment inside the
  final `WHERE` can also drop the parameters after it from the generated types. Keep comments in SQL
  free of these characters, or write the comment in TypeScript above the query.

## Resolver Patterns

- Always destructure `{ injector }` from context.
- Access providers via `injector.get(ProviderClass)`.
- Import resolver types from `__generated__/types`.
- **Errors keep their code; nothing internal reaches the client.** Wrap an unexpected error in
  `errorSimplifier(message, error)` (`src/shared/errors.ts`): it logs the cause, passes a
  `GraphQLError` through with its code, and replaces anything else (a DB error) with your message. A
  mutation whose failure the client shows returns a `CommonError` member of its result union.
- **A non-null field that throws nulls its parent**, up to the nearest nullable field, which can
  blank a whole screen. A field that can fail on its own (a missing rate, an external call) is
  nullable and returns `null` when its loader returns an `Error`; the client falls back.

## Multi-step mutations: one transaction

Outside a `transaction()` scope, `TenantAwareDBClient` commits each data-modifying statement on its
own. A mutation that writes more than once has no rollback unless it opens a scope: if a later step
fails, the earlier writes stay. So wrap every mutation that writes more than one statement, or reads
rows and then writes based on them, in `TenantAwareDBClient.transaction(async client => …)`. Do this
in the provider when the steps belong to one provider. Do it in the resolver
(`injector.get(TenantAwareDBClient).transaction(...)`) when they span providers. For examples, see
`createSecurityBusiness` (`foreign-securities`) and `insertNewBusiness` (`financial-entities`).

- **Roll back, don't clean up.** Throw inside the scope and the whole scope rolls back. Never delete
  what an earlier step created as a compensating step: a cleanup can fail too, and other requests
  see the half-done state until it runs.
- **Lock what you read and then act on.** Rows a statement inserts or updates stay locked until
  commit. Use `SELECT … FOR UPDATE` inside the same scope when a decision depends on existing rows
  (a balance or status). It cannot lock a missing row: absence checks need a unique constraint with
  conflict handling, a stable parent-row lock, or serializable isolation with retries. For examples
  of locking existing rows, see `admin-context.provider.ts` and `accept-invitations.provider.ts`.
- **Pass the scope's `client` to every write.** Give provider write methods an optional
  `client?: PoolClient` and run on `client ?? this.db` (the type-only `pg` import needs
  `// eslint-disable-next-line no-restricted-imports`, as in the other providers). Don't write
  through a DataLoader inside a scope: its batch runs on a later tick and can mix in loads from
  outside the transaction.
- **Keep the scope short.** Run independent reads, validation and external calls (HTTP, Green
  Invoice, file uploads) before the scope opens, not inside it. The connection and its locks are
  held until commit.
- A nested `transaction()` becomes a savepoint, so a provider can open a scope whether or not its
  caller already has one.

## Tenant scope: filter by owner

RLS limits reads to the request's business scope, which can hold several businesses
(`src/shared/helpers/auth-scope.ts`). A row a provider or loader returns is one the caller may see,
not necessarily one owned by the business the work is for.

- **Filter tenant reads by owner.** A query that reads one business's data takes the owner and puts
  it in its `WHERE` (`owner_id = $ownerId`, or `= ANY($ownerIds)` for a batch loader).
  - If the work is about an existing record, the owner is that record's own `owner_id`. Generating a
    charge's ledger, for example, uses the charge's owner.
  - Otherwise it is the request's write target,
    `(await injector.get(AdminContextProvider).getVerifiedAdminContext()).ownerId`.
- **Check ownership before you reference a row.** Postgres runs foreign-key checks without RLS, so
  an FK accepts any existing id, including another business's. Before you insert a row that points
  at a charge, document, asset or business id taken from the input, load the target with an owner
  filter and refuse when it belongs to another business.
- Shared reference data (exchange rates, price indexes, countries) has no owner. Each provider
  exempted from `TenantAwareDBClient` in `eslint.config.mjs` says there how it keeps tenants apart.

## Money

Wrong amounts are the costliest bugs here, and they rarely fail loudly. Past reviews found these:

- **One rate per conversion.** Convert an amount at the exchange rate for the date that the entry it
  pairs with uses. Two outputs built from the same event (the ledger and an asset register, or a
  deposit's timeline) take the same rate, or they disagree.
- **Fail, don't guess.** A missing rate, price or setting is an error the user sees. A fallback such
  as `?? 1` or `?? 0` books a wrong amount that nothing flags.
- **Round where the total is checked.** Round to agorot (`roundToAgorot` in `amount.ts`) at the
  level the report or counterpart entry reconciles at: rounded lines leave residue in their sum that
  cross-checks such as SHAAM's catch. Round a computed amount before storing, comparing or reporting
  it.
- **A new required setting breaks the tenants that haven't set it.** If ledger generation starts
  requiring a tax category or business, every tenant without one stops booking. Keep the previous
  behaviour when the setting is unset, or fail with an error that names the setting.

## Auth

Modules under `src/modules/auth/` handle authentication and authorization.

## Agent surface

AI agents work through this API as it is; the MCP server (`packages/mcp-server`) is a thin adapter
in front of it. The design is in `docs/agent-api/README.md`. A request is an agent's when it carries
the `X-Agent-Client` header. What that means for server code:

- **A mutation is closed to agents until it is marked.** Add `@agent` to the field in its typeDefs
  to open it. Use `@agent(destructive: true)` for what cannot be put back (a delete, a merge, a
  lock): an agent then gets a preview and a confirmation token instead of the change. Use
  `@agent(external: true)` for effects outside the database (Green Invoice, file storage, email): a
  rollback cannot undo those, so a dry run is refused. Read the resolver end to end before choosing.
- **A query is open to agents unless it is listed** in `QUERIES_CLOSED_TO_AGENTS`
  (`src/agent/closed-queries.ts`). List a query that returns text other agents or outsiders wrote:
  read by an agent, that text arrives as if it were instructions.
- **A change that deletes as a side effect needs the same care as a delete.** A move that empties a
  charge deletes it, so the resolvers that move a transaction, document or misc expense call
  `refuseAgentMoveThatEmptiesCharge` (`src/modules/charges/helpers/delete-empty-charges.helper.ts`)
  before they write. Do the same in a new mutation that can remove the last record of a charge.
- **Descriptions are what agents search and read.** Schema search (`packages/yoga-plugin-agent-api`,
  served at `/graphql/schema`) indexes names and descriptions. Describe a new field, argument and
  input field in the words a user would ask in, and say what a filter tests.
- **Common tasks go in the catalog** (`src/agent/catalog/`): `operations.ts` (named, reviewed
  documents, validated against the schema by `catalog.test.ts`), `notes.ts` (how the data fits
  together) and `synonyms.ts`. When search ranks the wrong thing for a wording users use, add the
  wording to `src/agent/catalog/__tests__/search-golden.json` and fix the description or the
  synonyms; do not special-case the ranking.
- **A mutation that writes more than once still needs its own transaction** (see "Multi-step
  mutations" above). `@dryRun` and `@atomic` wrap the whole operation in one
  (`useTransactionalMutations` of the plugin package), and a resolver's own `transaction()` becomes
  a savepoint inside it.
- **The rules are generic, the wiring is ours.** Schema search, the `@agent` rule, `@dryRun` /
  `@atomic`, confirmation tokens and operation limits live in `packages/yoga-plugin-agent-api`,
  which must not import anything of Accounter. `src/plugins/agent-plugins.ts` wires them to this
  application: the catalog, the closed queries, the request's database client and the caller's
  identity. A rule every GraphQL server could use goes in the package; anything that names a charge,
  a business or a provider stays here. The feedback agents send (`submitAgentFeedback`) is the
  `agent` module.

## Accountant approval

Charge-mutating ops (documents, transactions, misc-expenses, ledger, charge update/merge) must call
`degradeChargesAccountantApproval` after success — see `.claude/rules/graphql-server.md`.

## `@defer` and `@stream` on the wire

GraphQL Yoga 6 sends no field twice: when a deferred fragment reaches into an object the response
already sent, its fields in that object arrive as entries of their own at the deeper path. urql
merges every entry by its path and takes that as it is. Relay places a deferred fragment by its
label and path and drops such entries, so the client's Relay network layer asks for the newer
incremental format (`incrementalSpec=v0.2`) and hands Relay each fragment whole once it is complete
(`packages/client/src/relay/incremental-delivery.ts`). A change to how the server delivers
incremental results (the defer/stream plugin, Yoga's version or its options) can break that reader:
run the client e2e suite, whose All Charges tests read deferred fields through Relay.

## Testing

- Unit tests: `yarn test`
- Integration tests: `yarn test:integration`
- Server tests use injector-based setup.

## Commands

```bash
yarn build:tools                           # Build workspace tools, incl. the nine the server imports
yarn workspace @accounter/server build     # Build server (plain tsc; needs build:tools first)
yarn workspace @accounter/server typecheck # Typecheck src incl. tests (also needs build:tools)
yarn seed:admin-context                    # Seed admin context
yarn generate                              # Regenerate types after schema changes
```

Build output is flat: `dist/index.js`, `dist/bootstrap-telemetry.js`. See
[README - Building](./README.md#building) for why there are two tsconfigs.
