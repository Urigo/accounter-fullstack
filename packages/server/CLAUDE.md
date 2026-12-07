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

## Existing Modules (34)

accountant-approval, admin-context, app-providers, auth, bank-deposits, business-trips, charges,
charges-matcher, charts, common, contracts, corporate-taxes, countries, deel, depreciation,
dividends, documents, email-ingestion, exchange-rates, financial-accounts, financial-entities,
green-invoice, ledger, manual-automations, misc-expenses, priority, reports, salaries, sort-codes,
tags, tax-incentives, transactions, vat, workspace-settings

> **Deprecated:** `gmail-listener` remains only as a backward-compat re-export shim
> (`gmailListenerModule = emailIngestionModule`) for the legacy listener package, which is
> superseded by the v2 `email-ingestion-gateway`. Its GraphQL surface (`businessEmailConfig`,
> `insertEmailDocuments`) is `@deprecated` and scheduled for removal after cutover. New code must
> import from `email-ingestion` directly.

## Provider Patterns

- Must have `@Injectable()` decorator — DI fails silently without it.
- Inject TenantAwareDBClient via constructor for DB access.
- Use DataLoader pattern for N+1 prevention in field resolvers.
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

## Auth

Modules under `src/modules/auth/` handle authentication and authorization.

## Accountant approval

Charge-mutating ops (documents, transactions, misc-expenses, ledger, charge update/merge) must call
`degradeChargesAccountantApproval` after success — see `.claude/rules/graphql-server.md`.

## Testing

- Unit tests: `yarn test`
- Integration tests: `yarn test:integration`
- Server tests use injector-based setup.

## Commands

```bash
yarn build:tools                           # Build workspace tools, incl. the five the server imports
yarn workspace @accounter/server build     # Build server (plain tsc; needs build:tools first)
yarn workspace @accounter/server typecheck # Typecheck src incl. tests (also needs build:tools)
yarn seed:admin-context                    # Seed admin context
yarn generate                              # Regenerate types after schema changes
```

Build output is flat: `dist/index.js`, `dist/bootstrap-telemetry.js`. See
[README - Building](./README.md#building) for why there are two tsconfigs.
