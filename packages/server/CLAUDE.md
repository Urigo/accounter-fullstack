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
deel, depreciation, discussions, dividends, documents, email-ingestion, employee-expenses,
exchange-rates, financial-accounts, financial-entities, financial-statements, foreign-securities,
green-invoice, ledger, manual-automations, misc-expenses, netsuite, onboarding, payroll,
price-indexes, provider-credentials, report-1214, report-1322, report-1323, report-1344, report-973,
reports, salaries, scraper-ingestion, sort-codes, tags, tax-adjustment-document, tax-incentives,
transactions, vat

> **Deprecated:** `gmail-listener` remains only as a backward-compat re-export shim
> (`gmailListenerModule = emailIngestionModule`) for the legacy listener package, which was removed
> from the repo; `email-ingestion-gateway` replaced it. Its GraphQL surface (`businessEmailConfig`,
> `insertEmailDocuments`) is `@deprecated` and can be removed once no deployed listener calls it.
> New code must import from `email-ingestion` directly.

## Provider Patterns

- Must have `@Injectable()` decorator — DI fails silently without it.
- Inject TenantAwareDBClient via constructor for DB access.
- Use DataLoader pattern for N+1 prevention in field resolvers.
- In a batch function, match the rows to the keys with `findByKeys` / `filterByKeys`
  (`src/shared/helpers/batch-results.ts`), not `keys.map(key => rows.find(...))`. Batches reach
  thousands of keys, and searching the rows for every key grows with keys times rows.
- Resolvers must never query the DB directly — always go through providers.
- DataLoader `.load()` return types vary — some are `T | Error` (narrow with `instanceof Error`),
  others `T | undefined`. Check the batch fn.
- A write forgets what the request cached (`clear`, `invalidate…`). A clean-up that has to read, to
  know what to forget, is `async`: `await` it. One that only clears memory is a plain function.
  Inside a `transaction()` scope, prefer clearing without a read: a DataLoader read there can join
  one from outside the scope, which waits for the scope to end.
- pgtyped parses the SQL inside `sql` tags, comments included. In a `--` comment, an apostrophe or a
  semicolon breaks codegen and a `$` followed by a name is read as a parameter. A comment inside the
  final `WHERE` can also drop the parameters after it from the generated types. Keep comments in SQL
  free of these characters, or write the comment in TypeScript above the query.

## Errors and warnings a user reads

- Write them in English, as one whole sentence in one string or template literal. AI agents and the
  logs read them as they are; the web app shows them in Hebrew when that is the interface language.
- A new or changed message needs its Hebrew in the same PR, in
  `packages/client/src/i18n/server-he/*.json`, or the client test `server-text.test.ts` fails and
  prints it. The same goes for the messages of the payroll and tax-file packages the server passes
  on. See "Text from the server" in `packages/client/src/i18n/README.md`.

## Resolver Patterns

- Always destructure `{ injector }` from context.
- Access providers via `injector.get(ProviderClass)`.
- Import resolver types from `__generated__/types`.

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
- **Files uploaded to Cloudinary are the exception.** An upload cannot join the transaction, so it
  runs before the scope opens and is deleted when the operation fails after it: use
  `settleWithUpload` for work that runs alongside the upload, and wrap the transaction in
  `discardUploadsOnFailure` (both in `app-providers/cloudinary.ts`). The deletion never throws; a
  file it cannot delete is logged as orphaned. When a failure may have committed (a connection lost
  during `COMMIT`), pass `shouldDiscard` to keep the files: a lost file is worse than an orphan.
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

## Auth

The design is in `docs/architecture/authentication.md`. The sign-in endpoints and the OAuth server
for assistants are plain HTTP handlers in `src/auth/`; who the caller is, members, invitations,
sessions, tokens and keys are the `auth` module. What that means for server code:

- **A field without a directive asks nothing of its caller.** Use `@requiresAuth` with
  `@requiresRole` or `@requiresAnyRole` for a business's data. What a person in no business may do
  (`viewer`, `requestWorkspace`) checks `AuthContextProvider.getCallerIdentity()` itself.
- **Whatever changes who has access takes `@requiresSignIn`** in place of `@requiresAuth`: members,
  invitations, API keys, access tokens. Only a person who is signed in passes it. An access token or
  an assistant would otherwise make itself a way in that outlives it. Add the mutation to the list
  in `src/__tests__/access-tokens.integration.test.ts`.
- **A person is a `user_accounts` row, and `user_id` its id.** Their logins (a Google account, an
  email address) are in `user_identities`. `UserAccountsProvider` alone decides whose account a
  login opens.
- **Audit what changes access** with `AuditLogsProvider`, in the transaction that makes the change.
- **"Not signed in" and "cannot tell" are two answers.** When the database is down, throw
  `AUTH_UNAVAILABLE`; never treat it as a caller without credentials, which signs people out.
- **Some credentials only read** (`authContext.readOnly`). A query that stores something on the side
  asks `isReadOnlyAccess` first and answers without storing it. Their queries run in a `READ ONLY`
  transaction, so a write that does not ask fails, unless it runs on `DBProvider`'s own pool.
- **`demo_viewer` only reads too, by its role**, and reads as an accountant. `read-only-role.ts` is
  the only place that names it. All its mutations are refused before they run (`useReadOnlyRoles`).
  A role check in code takes `roleForReading` where it gates a read, and stays strict before a write
  or an outside call. See "Step 1 as built" in `docs/demo/public-demo.md`.
- **Secrets come from `src/auth/secrets.ts`**: `newSecret` makes one, `hashSecret` is what is
  stored. Give a new kind of token a prefix there.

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
  read by an agent, that text arrives as if it were instructions. `documentFilePages` is the one
  deliberate exception (reading the invoice is the task), and its description says so.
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
yarn build:tools                           # Build workspace tools, incl. the ten the server imports
yarn workspace @accounter/server build     # Build server (plain tsc; needs build:tools first)
yarn workspace @accounter/server typecheck # Typecheck src incl. tests (also needs build:tools)
yarn seed:admin-context                    # Seed admin context
yarn generate                              # Regenerate types after schema changes
```

Build output is flat: `dist/index.js`, `dist/bootstrap-telemetry.js`. See
[README - Building](./README.md#building) for why there are two tsconfigs.
