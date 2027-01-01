# `@accounter-helper/migrations`

Service for creating, managing and running database migrations.

We are using [Slonik Migrator](https://github.com/mmkal/slonik-tools/tree/main/packages/migrator)
under the hood, to generate, manage, track and run migrations.

## Development Workflow

To add new migrations, please follow the instructions below, based on the type of the migration you
need to implement.

Please follow these guidelines:

1. Do not delete previous migration files!
2. Do not change any existing migration code or file name, once it's merged to `main` branch!
3. If you need a change in database or structure, make sure that the `down` migration does the exact
   opposite (usually, in the reversed order).
4. Migrations should not take too long to run - if your migration is doing too many things, please
   consider to break it to smaller pieces, or rethink your implemenation.
5. **Remember**: the database in production always contains more data: a tiny migration on
   development might take a long time to complete on production environment!
6. A deploy migrates as the schema's owner, which is neither superuser nor `BYPASSRLS`, and the
   tenant tables `FORCE ROW LEVEL SECURITY`. A statement that reads their existing rows (adding a
   foreign key, a data `UPDATE`, an `INSERT … SELECT`) raises `No business context set` there. Lift
   `FORCE` for the migration's duration and set it again at its end, as
   `2026-12-12T12-00-00.one-business-start-date` does. CI migrates as a superuser, so
   `packages/server/src/__tests__/migrations-under-rls.integration.test.ts` runs the newest
   migrations the deploy's way to catch this.
7. **PostgreSQL 18: add `NOT NULL` to a large table without a deploy-time scan.** Adding a
   `NOT NULL` constraint normally validates every existing row while holding a lock during deploy.
   On PostgreSQL 18, add the constraint as `NOT VALID` first (a fast metadata change), then validate
   it separately (non-blocking for writes):
   ```sql
   ALTER TABLE accounter_schema.example
     ADD CONSTRAINT example_column_not_null NOT NULL example_column NOT VALID;
   -- later, outside the deploy's critical path:
   ALTER TABLE accounter_schema.example VALIDATE CONSTRAINT example_column_not_null;
   ```
8. **PostgreSQL 18: write `STORED` on generated columns.** Starting with PostgreSQL 18,
   `GENERATED ALWAYS AS (expr)` without `STORED` creates a **VIRTUAL** column (recomputed on read),
   and virtual generated columns cannot be indexed. Always write `GENERATED ALWAYS AS (expr) STORED`
   when the column should be stored or indexed.

> Please refer to the `package.json` of this package for useful scripts that might make it simpler
> for you to write migrations.

## Adding new Postgres migrations

For postgres migrations, just create a new file (copy a previous migration).

Then, adjust the content and migration name as desired. Make sure you import in
[`src/run-pg-migrations.ts`](./src/run-pg-migrations.ts) and add it to the list of migrations to
run.

> If you need external dependencies at runtime, please make sure to add your dependencies under
> `dependencies` in `package.json`.
