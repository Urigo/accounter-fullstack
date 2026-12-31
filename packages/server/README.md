# @accounter-helper/server

## Building

```bash
yarn workspace @accounter/server build
```

`build` is a single `tsc -p tsconfig.build.json` pass — there is no post-processing step. The
emitted tree mirrors `src`, so the entry points are `dist/index.js` and
`dist/bootstrap-telemetry.js`.

Two tsconfigs, on purpose:

| File                  | Used by                   | Program                                      |
| --------------------- | ------------------------- | -------------------------------------------- |
| `tsconfig.json`       | editors, `yarn typecheck` | all of `src`, tests included                 |
| `tsconfig.build.json` | `yarn build`              | `src` minus tests, `rootDir` pinned to `src` |

The build config exists because the test helpers under `src/__tests__` import
`packages/migrations/src` directly. Any file outside `src` in the program pushes `rootDir` up to
`packages/`, which is what used to bury the entry point at `dist/server/src/index.js`.

### Build the workspace generators first

The server imports ten sibling packages by name:

- `@accounter/green-invoice-graphql`
- `@accounter/israeli-payroll`
- `@accounter/israeli-payroll-forms`
- `@accounter/masav-generator`
- `@accounter/opcn1214-generator`
- `@accounter/pcn874-generator`
- `@accounter/shaam6111-generator`
- `@accounter/tax-form-pdf` (through the form generators)
- `@accounter/shaam-uniform-format-generator`
- `@accounter/yoga-plugin-agent-api`

These resolve through the workspace `node_modules` symlinks and each package's own `exports`, whose
`types` and `import` conditions both point into `dist`. So **their `dist` has to exist before the
server type-resolves at all** — this applies equally to `yarn build` and `yarn typecheck`, since
both read the same module resolution. Either one, run against unbuilt generators, fails with
`TS2307: Cannot find module '@accounter/...'` (plus knock-on `TS7006`s wherever an inferred type
came from a generator).

Every pipeline already orders this correctly — root `yarn build` runs `build:tools` before
`build:main`, and `yarn workspace @accounter/server server:build:prod` builds the ten explicitly.
Only hand-run commands in a fresh clone need care:

```bash
yarn build:tools # once, before either of the next two
yarn workspace @accounter/server build
yarn workspace @accounter/server typecheck
```

### The dev loop and the generators

`yarn dev` watches the server's own `src` **and** the ten sibling packages' `dist` directories, so
the loop differs depending on what you edit:

| You edit                 | What happens                                                            |
| ------------------------ | ----------------------------------------------------------------------- |
| `packages/server/src/**` | nodemon rebuilds and restarts the server                                |
| a generator's `src/**`   | nothing — until you build that generator, which then triggers the above |

```bash
yarn workspace @accounter/pcn874-generator build # server rebuilds and restarts on its own
```

There is no watch on the generators' _source_: rebuilding all ten on every server-source save would
cost more than it saves. Watching their build output instead means one explicit generator build is
all it takes.

Note that nodemon's `--ignore` patterns are **not** anchored to the package directory — an
`--ignore 'dist/**'` here would also silently swallow `../<generator>/dist/**` and break these
watches. The server's own `dist` needs no ignore rule, as it is not under any `--watch` path.

The trailing `|| exit 1` on the `--exec` command is load-bearing. `tsc` exits with code **2** on
type errors, and nodemon reserves code 2: an exit with it less than 500 ms after the last watched
file event reads to nodemon as a broken `--exec` command, and nodemon quits for good instead of
waiting for the next change. Running `yarn generate:watch` alongside `yarn dev` produces exactly
that timing. Codegen rewrites the `__generated__` files under `src` while a build is still running,
each write resets nodemon's 500 ms clock, and `--delay 1` holds the restart back long enough for the
half-regenerated build to fail first. Mapping every failure to exit code 1 makes it an ordinary
crash: nodemon prints "app crashed - waiting for file changes", and the pending restart rebuilds
against the finished types.

## Super-Admin & Client Onboarding

Super-admins are platform operators whose account is listed in the `super_admins` DB table. They are
the only users who can call the `bootstrapNewClient` mutation to provision a new tenant from
scratch.

### Registering a Super-Admin

```bash
SUPER_ADMIN_EMAIL='ops@example.com' yarn workspace @accounter/server seed:super-admin
```

The app DB user has no INSERT privilege on `super_admins` (RLS-enforced); this script uses the
DBA-level credentials from `.env`.

### Bootstrapping a New Client

Call the `bootstrapNewClient` GraphQL mutation as a super-admin. It creates the full tenant setup in
one transaction: admin business entity, authority businesses, all required tax categories, the admin
context (on the admin business's `businesses_admin` row), and an invitation for the new owner.

See the full operational runbook at
[docs/super-user/super-admin-runbook.md](../../docs/super-user/super-admin-runbook.md).

---

## Observability

The server supports OpenTelemetry tracing export over OTLP/HTTP. Configuration is read from the
repository-level `.env` file through [packages/server/src/environment.ts](src/environment.ts).

### Environment Variables

- `OTEL_ENABLED`: Enables tracing when set to `1`. Default: `0`.
- `OTEL_SERVICE_NAME`: Service name attached to emitted spans. Default: `accounter-server`.
- `OTEL_SERVICE_NAMESPACE`: Service namespace attached to emitted spans. Default: `accounter`.
- `OTEL_DEPLOYMENT_ENV`: Deployment environment attribute. Defaults to `NODE_ENV` or `development`.
- `OTEL_EXPORTER_OTLP_ENDPOINT`: OTLP/HTTP trace endpoint. Required when `OTEL_ENABLED=1`.
- `OTEL_EXPORTER_OTLP_HEADERS`: Optional comma-separated `key=value` header string for exporter auth
  or tenant routing.
- `OTEL_TRACES_SAMPLER`: Trace sampler strategy. Supported values: `parentbased_traceidratio`,
  `always_on`, `always_off`. Default: `always_on`.
- `OTEL_TRACES_SAMPLER_ARG`: Optional numeric ratio from `0` to `1` used with
  `parentbased_traceidratio`.
- `OTEL_STARTUP_STRICT`: Optional strict startup flag. When `true`, invalid OTEL startup causes the
  server to fail fast. When omitted or `false`, the server logs and continues without tracing.

### Local Tracing

To enable tracing locally:

1. Run a local OTLP-compatible backend such as Grafana Tempo or Jaeger all-in-one with OTLP/HTTP
   enabled.
2. Add the OTEL variables to the repository `.env` file.
3. Set `OTEL_ENABLED=1` and point `OTEL_EXPORTER_OTLP_ENDPOINT` to the collector's HTTP ingest
   endpoint.
4. Start the server normally and execute a few GraphQL operations.
5. Open your tracing UI and filter by service name `accounter-server`.

Typical local endpoints:

- Tempo via OTLP/HTTP: `http://localhost:4318/v1/traces`
- Jaeger all-in-one with OTLP enabled: `http://localhost:4318/v1/traces`

For local development, `OTEL_TRACES_SAMPLER=always_on` is the simplest option. For shared
environments, prefer `parentbased_traceidratio` with a conservative ratio such as `0.1`.

### Example `.env`

```dotenv
OTEL_ENABLED=1
OTEL_SERVICE_NAME=accounter-server
OTEL_SERVICE_NAMESPACE=accounter
OTEL_DEPLOYMENT_ENV=development
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318/v1/traces
OTEL_TRACES_SAMPLER=always_on
OTEL_STARTUP_STRICT=false
```

## Test Suites

The test suite is split into three Vitest projects for efficiency and isolation:

### 1. Unit Tests (`yarn test`)

Fast, isolated tests with no external dependencies. Runs by default and excludes DB-backed tests and
demo fixtures.

### 2. Integration Tests (`yarn test:integration`)

DB-backed tests including:

- Server helpers and test harness (`packages/server/src/__tests__/**`)
- Module integration tests (`packages/server/src/modules/**/*.integration.test.ts`)

**Prerequisites:**

- PostgreSQL running on a local host. The tests use their own database on it, which the test setup
  creates and migrates (see [The test database](#the-test-database))

### 3. Demo Seed E2E (`yarn test:demo-seed`)

Full seed-and-validate pipeline test that:

- Seeds complete demo dataset
- Validates data integrity and ledger balance
- Takes 10-30 seconds to complete

**Prerequisites:**

- PostgreSQL running on a local host. The test always refuses a remote one: it checks its target
  before it starts the seed, and it strips `ALLOW_REMOTE_DB` from the seed's environment, so there
  is no opt-in
- `ALLOW_DEMO_SEED=1` environment variable; without it the test is skipped. The test passes it
  through to the seed script and never sets it itself

It seeds and resets a database of its own, `accounter_demo_seed_test`, which its setup creates and
migrates. It never uses the database `POSTGRES_DB` names, or the one the other tests share.

**Graceful Failure**: If the test database could not be brought to the latest migration, the test
fails with a pointer to the setup's output, rather than hanging or producing cryptic errors.

### Running Tests

```bash
# Fast unit tests only (default)
yarn test

# Unit + integration tests (for PRs)
yarn test:integration

# Demo seed E2E only
ALLOW_DEMO_SEED=1 yarn test:demo-seed
```

## Test DB Harness

This package includes a Vitest-friendly PostgreSQL test harness with:

- Shared Pool connection with health checks and retries
- Transaction helpers (`withTransaction`) to isolate changes per test
- Admin context seeding (`seedAdminCore`) for domain fixtures
- Diagnostics when `DEBUG=accounter:test` (pool metrics + lifecycle logs)

### The test database

The tests have a database of their own, `accounter_test`, on the server that `POSTGRES_HOST` and
`POSTGRES_PORT` name. They never use the database `POSTGRES_DB` names. That one is your dev
database, and tests commit migrations and reference data. The demo seed test uses a second one,
`accounter_demo_seed_test`, because it empties the domain tables and leaves a demo company behind.

There is nothing to prepare. Before any test runs, the vitest global setup
(`scripts/vitest-global-setup.ts`):

1. creates `accounter_test` when a local server does not have it yet
   (`src/__tests__/helpers/ensure-test-database.ts`);
2. brings it to the latest migration;
3. writes the countries reference data.

The database is only ever created on a local server. When Postgres is not running, the setup prints
a warning with the reason and the tests that need no database still run.

To start over, drop `accounter_test` (for example `dropdb -h localhost -U postgres accounter_test`);
the next run creates it again.

If the smoke test fails with "is at latest migration (schema ready)", the setup could not migrate
the test database. Its reason is in the `[test-setup]` lines at the top of the run.

### Running tests with diagnostics

Enable harness diagnostics to see pool metrics and lifecycle events:

`DEBUG=accounter:test yarn workspace @accounter-helper/server test`

### Notes

- Seeding in tests is done inside transactions to prevent cross-test leakage.
- Test files run at the same time on this one database, so give your rows ids that no other file
  uses, and delete and count only the rows your file made. Never switch a table's triggers with
  `ALTER TABLE ... DISABLE TRIGGER`: that switches them for every file. To store raw bank rows
  without what their insert triggers add, use `createTriggerlessPool`
  (`src/__tests__/helpers/triggerless-pool.ts`), or `SET LOCAL session_replication_role = replica`
  in a transaction of your own.
- The harness exposes `LATEST_MIGRATION_NAME` so tests can assert exact schema version via
  `accounter_schema.migration`.
- Env file writes during seeding are isolated when `TEST_ENV_FILE` is set; otherwise `.env` in repo
  root is updated.

### Environment File Isolation

The harness supports setting a custom env file via `TEST_ENV_FILE`.

Example (manual):

```
TEST_ENV_FILE=/tmp/accounter-test.env DEBUG=accounter:test yarn workspace @accounter-helper/server test
```

The global Vitest setup may set `TEST_ENV_FILE` automatically to a temporary path; check logs if
needed. If the write fails, tests continue (non-fatal). To disable writing entirely you can point
`TEST_ENV_FILE` to a throwaway location.

## Demo Staging Dataset

The demo staging dataset system provides **use-case-driven financial scenarios** for staging
environments. Each use-case represents a complete financial scenario (expense, income, equity, etc.)
that can be seeded with deterministic UUIDs for stable demo data across deployments.

### Quick Start

```bash
# Seed demo data (staging/local only - requires explicit flag,
# see docs/demo-staging-guide.md#safety-guards)
ALLOW_DEMO_SEED=1 yarn seed:staging-demo

# Validate seeded data integrity
yarn validate:demo

# Combined workflow (recommended)
ALLOW_DEMO_SEED=1 yarn seed:staging-demo && yarn validate:demo
```

### Key Features

- **Deterministic UUIDs**: Stable entity IDs via UUID v5 generation
- **Modular Registry**: Self-contained use-case fixtures with metadata
- **Production Safeguards**: The seed truncates the domain tables, so it refuses a non-local host
  without an explicit opt-in, a database whose name says production whatever is set, and any other
  database that is not a demo database (see [Database safety](../../README.md#database-safety))
- **Comprehensive Validation**: Ledger balance checks, entity reconciliation

### Documentation

- **Specification**: `docs/demo-staging-dataset-spec.md` – Complete technical specification
- **Developer Guide**: `packages/server/docs/demo-staging-guide.md` – Quick start, adding use-cases,
  troubleshooting
- **Implementation Plan**: `docs/demo-staging-dataset-prompt-plan.md` – Step-by-step prompts
- **Progress Tracking**: `docs/demo-staging-dataset-todo.md` – Implementation checklist

### Architecture

```
Use-Case Registry → Seed Orchestrator → Validation Layer
(TypeScript modules)  (seed-demo-data)   (validate-demo)
```

See the [Developer Guide](./docs/demo-staging-guide.md) for detailed instructions on adding new
use-cases and troubleshooting.

---

## Demo Test Data & Ledger Docs

High-level architecture, roadmap and prompts are maintained in root `docs/`:

- `docs/demo-test-data-plan.md` – Overall specification & goals
- `docs/demo-test-data-prompt-plan.md` – TDD prompt history
- `docs/demo-test-data-todo.md` – Progress checklist

Server-local implementation details:

- `packages/server/docs/implementation-guide.md` – Seed, harness, injector, fixtures
- `packages/server/docs/ledger-integration/ledger-integration-plan.md` – Ledger harness plan
- `packages/server/docs/ledger-integration/ledger-tests-refactor-spec.md` – Semantic assertion
  refactor

When adding new scenarios or providers, update the implementation guide and (if ledger-specific) the
ledger integration plan.
