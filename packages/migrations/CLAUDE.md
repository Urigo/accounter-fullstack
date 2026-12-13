# Migrations Package

Postgres DDL and DML for the whole app. The migrator in `src/pg-migrator.ts` is small and runs each
migration in its own transaction, unless the migration sets `noTransaction`. A new migration goes in
`src/actions/`, copied from a recent one, and is added to the list in `src/run-pg-migrations.ts`.
The README has the full workflow.

## Writing a migration

- **Forward-only.** `MigrationExecutor` has a `name` and a `run`, and no `down`. Write the inverse
  SQL in the migration's header comment, under "Reverting", as `2026-12-08T09-00-00.agent-feedback`
  does.
- **Never change a migration once it is on `main`:** not its code, not its file name. Add a new one.
- **Say why in the header.** Explain what the migration changes, why, and anything a reader would
  otherwise have to rediscover: `ON DELETE` choices, what it deliberately leaves alone, and how long
  it runs on a large table.
- **Make it idempotent where you can** (`IF NOT EXISTS`, `CREATE OR REPLACE`).
- **Production has more data.** A statement that is instant locally can lock a large table for
  minutes in production. Split long work into smaller migrations.

## Row-level security

- **A new tenant table gets the standard RLS shape:** reads follow the request's business scope,
  writes are pinned to the write target, and RESTRICTIVE per-command policies keep UPDATE and DELETE
  on the write target. Copy it from `2026-12-03T12-00-00.add-payoneer-transactions`.
  `rls-all-tables.test.ts` fails when a table with an `owner_id` has no RLS or no policy.
- **Lift `FORCE` for a migration that reads existing rows, and set it again at the end.** Deploys
  migrate as the schema owner, which is neither superuser nor `BYPASSRLS`, and tenant tables
  `FORCE ROW LEVEL SECURITY`. Adding a foreign key, a data `UPDATE` or an `INSERT … SELECT` over
  their rows then fails with `No business context set`. See
  `2026-12-12T12-00-00.one-business-start-date`. CI migrates as a superuser, so
  `packages/server/src/__tests__/migrations-under-rls.integration.test.ts` runs the newest
  migrations the way a deploy does.
- **Foreign keys skip RLS.** An FK to a tenant table accepts another business's id. The server
  checks ownership before it inserts a reference ("Tenant scope" in `packages/server/CLAUDE.md`).
  Where both rows carry `owner_id`, a composite FK on `(id, owner_id)` makes the database enforce
  it.
- **Ids default to `uuidv7()`.** `uuidv7-id-defaults.test.ts` rejects a new `gen_random_uuid()`
  default.

## Changesets

This package is `@accounter-helper/migrations`, which `.changeset/config.json` ignores, and a
changeset that mixes an ignored package with released ones fails the release. A migration PR's
changeset lists `@accounter/server`, the package that ships the migration.

## Testing

Tests under `src/__tests__/` check what the migrations leave behind (RLS coverage, id defaults,
grants). See "Database safety" in the root `README.md` before you run them or `migration:run`
against anything but the local database.
