# Accounter

Manage your taxes.

## Getting started

1. Switch to the correct version of Node.js:

```sh
nvm use $(cat .node-version)
```

2. Install dependencies:

```sh
yarn install
```

This also installs a pre-commit hook that formats your staged files with Prettier when you commit;
set `HUSKY=0` to skip it. See [Git hooks](#git-hooks).

3. Create the `.env` files:

```sh
cp .env.template .env
cp packages/server/.env.template packages/server/.env
cp packages/client/.env.template packages/client/.env
```

The root `.env` holds what several packages share (database, dev auth, scraper credentials);
`packages/server/.env` and `packages/client/.env` hold each app's own settings. Set shared values
once, in the root `.env`: the package templates list them commented out, because a value in a
package `.env` overrides the root one for that package only. Each template documents its variables.

> **Warning:** the root `.env` is for a **local** database only. Never put production credentials,
> or those of any other deployed database, in it. Codegen, migrations, seeds and every DB-backed
> test read this file, so `yarn test`, `yarn generate` and `migration:run` all run against the
> server it points at, and some of them write or reset data. See
> [Database safety](#database-safety).

4. Run setup:

If you want to create new local database, run:

```sh
yarn local:setup
```

> **Note:** the local Postgres data directory lives in `docker/.accounter-dev/postgresql/db` and is
> tied to the major version of the `postgres` image in `docker/docker-compose.dev.yml`. Whenever
> that major version changes (e.g. 16 → 18), the server refuses to start against the old data
> directory — delete `docker/.accounter-dev/postgresql/db` and re-run `yarn local:setup`. It is
> dev-only data.

In case you already have a local database, you can set the database variables in your `.env` file,
then run:

```sh
yarn setup
```

5. Run client and server:

```sh
yarn build
yarn client:dev
yarn server:dev
# Also helpful while developing:
yarn generate:watch
```

Or use the VSCode Terminals extension: `fabiospampinato.vscode-terminals` to run all this for you in
different terminals.

6. Visit [http://localhost:3001/](http://localhost:3001/) and sign in with a link to your email
   address. That needs no account anywhere, and nothing is sent: with `EMAIL_PROVIDER=console`, as
   the template has it, the email and its link are in the server's log.

7. Seed the database with your business details. Edit `scripts/seed.ts` with your info, set the
   `SEED_*` variables (bank accounts, cards, currencies; see `.env.template`) in the root `.env`,
   then run `yarn seed:production`.

8. Load your data into the database with the
   [`@accounter/scraper-app`](packages/scraper-app/README.md) web app:

```sh
yarn workspace @accounter/scraper-app scraper:dev
```

9. Generate businesses by visiting http://localhost:4000/graphql

Make an access token that may make changes on your account page, http://localhost:3001/account, and
set it in the headers at the bottom:

```json
{
  "authorization": "Bearer [YOUR_TOKEN]"
}
```

Then run this mutation:

```gql
mutation {
  batchGenerateBusinessesOutOfTransactions {
    id
    name
  }
}
```

## Local tenant

`yarn local:tenant` creates a tenant in a local database that is ready to receive a scrape: the
business with its admin context (the same one `yarn seed:admin-context` creates), an owner user and
the owner's membership, a scraper-role API key, and the full countries table. It prints the ids, the
API key (once: only its hash is stored), and the commands that start the server and the client as
that owner, so no super-admin is needed.

```sh
docker compose -f docker/docker-compose.dev.yml up -d db
POSTGRES_HOST=localhost POSTGRES_PORT=5432 POSTGRES_DB=accounter POSTGRES_USER=postgres \
  POSTGRES_PASSWORD=postgres POSTGRES_SSL=0 yarn workspace @accounter-helper/migrations migration:run
yarn local:tenant --name "Acme Ltd"
```

- The connection comes from the `POSTGRES_*` variables of the command and defaults to the docker
  compose database; the repo `.env` is not used for it. A host that is not local is refused, and
  nothing overrides that.
- Running it again with the same `--name` reports the existing tenant. The API key cannot be shown
  again; `--rotate-api-key` revokes it and prints a new one.
- The printed commands use dev auth, which signs nobody in. With `--owner-email you@example.com`
  they use the real sign-in instead, and that address is the owner's.
- The server honours the printed `X-Dev-Auth` header only when it is started with
  `ALLOW_DEV_AUTH=1`, as the printed command does. Never set that on a deployed server.
- It creates no bank accounts or credit cards; add those as in step 7 of
  [Getting started](#getting-started) or through the app.
- `yarn stack up` (below) runs it for you, on a database of the checkout's own.

## Local stacks: one per worktree

`yarn stack up` runs a database, a server and a client for the checkout it is run in, next to the
stacks of other checkouts, so several branches can run at once. In a new worktree:

```sh
yarn install
yarn stack up
```

It installs, starts the dev Postgres if nothing answers on `localhost:5432`, creates the database
`accounter_stack_<name>`, applies the checkout's migrations, seeds a tenant with
`yarn local:tenant`, runs `yarn generate` and `yarn build:tools`, then starts `yarn server:dev` and
the client in the background. When both answer it prints the database, the server and client URLs,
the dev-auth owner and, the first time, the tenant's scraper API key. Running it again reports the
running stack, or restarts one that stopped, with the same business unless `--business` names
another.

```text
yarn stack ls                                # every stack: slot, status, database, URLs, branch, checkout
yarn stack logs [<name>] [server|client]
yarn stack down [<name>] [--keep-db]         # stop it, drop its database, forget it
yarn stack down [<name>] --remove-worktree [--force]
                                             # ... and git worktree remove the checkout (keeps the branch)
```

- **Name**: the checkout's folder name, or `--name <name>`. `down` and `logs` default to this
  checkout's stack.
- **Ports**: each stack takes a slot from 1 to 9. Its server listens on `4000 + 10 × slot`
  (`SERVER_PORT`) and its client on `3001 + 10 × slot`; a slot whose ports another program holds is
  skipped. The plain `yarn server:dev` and `yarn client:dev` keep 4000 and 3001.
- **Isolation**: nothing reads the repo `.env`. The server and the client get every setting on their
  command line: the stack's database and port, dev auth as the tenant's owner, Hive and tracing off,
  and the exchange-rate and price-index syncs off. The data is a fresh local tenant, never a
  production copy.
- **Database safety**: only the local docker Postgres is used, with no override, and `down` drops
  only `accounter_stack_*` databases that a stack's state lists. `--keep-db` keeps it; `--fresh` on
  `up` starts from an empty one.
- **The dev container** is always started from the main checkout's `docker/docker-compose.dev.yml`.
  Its data directory is relative to that file, so starting it from a worktree would recreate the
  shared container on the worktree's empty data directory.
- State and logs live in `~/.accounter-stacks` (`ACCOUNTER_STACKS_DIR` overrides).

## Authentication

People sign in at Accounter itself, with Google, a passkey or an emailed link.

- [Architecture](docs/architecture/authentication.md): how each caller is recognized, what it may
  do, and how to set it up
- [Sign-in runbook](docs/operations/sign-in-runbook.md): someone cannot sign in, ending someone's
  access, changing secrets
- [Moving off Auth0](docs/operations/moving-off-auth0.md): for a deployment that still signs people
  in with it

## Super-Admin & Client Onboarding

Platform operators (super-admins) can provision entirely new client tenants via the
`bootstrapNewClient` GraphQL mutation. Super-admin status is controlled through the `super_admins`
DB table — not through the app.

- [Super-Admin Runbook](docs/super-user/super-admin-runbook.md) — registering admins, bootstrapping
  tenants, security model
- [Super-Admin Plan](docs/super-user/plan.md) — roadmap for cross-tenant access and global client
  listing
- [Onboarding a new user](docs/onboarding/README.md) — the whole path from creating the tenant to
  categorised charges, per-bank notes, and what to watch for (also packaged for coding agents as the
  `onboard-user` skill)

## Employee expenses, business trips and NetSuite

Employees send in what they paid, and trips abroad are measured against the tax ceilings. A business
that keeps its books in Oracle NetSuite can have both, and its bank lines and payments, there.

- [Employee expenses and business trips](docs/employee-expenses/README.md): who does what, setting
  it up, what is recognised for tax, and an example company to try it on
- [NetSuite](docs/netsuite/README.md): connecting an account, what goes where, and what to do when
  something is refused
- [Bank feed for NetSuite](packages/netsuite-bank-feed/README.md): the plug-ins that bring Israeli
  bank and card lines into NetSuite

## AI assistants

AI agents work through the same GraphQL API as the web app, behind a small MCP server.

- [Connect Accounter to your AI assistant](docs/agent-api/connect-your-ai-assistant.md) — for users:
  adding the connector to Claude, Cursor and the other assistants, what it can do, and what keeps
  the books safe
- [The schema is the agent API](docs/agent-api/README.md) — the design, what it costs, and how to
  use it in another GraphQL server
- [`@accounter/yoga-plugin-agent-api`](packages/yoga-plugin-agent-api/README.md) — the generic
  GraphQL Yoga plugins it is built from
- [Monthly payroll in Israel](plugins/israeli-payroll/README.md) — an installable agent skill for
  paying salaries, pension funds and Bituach Leumi after the payroll accountant's monthly report

## Releases

Merging to `main` deploys staging. Moving `prod` forward to a commit of `main` releases it to
production: the servers with their migrations, and then the web app. See
[docs/operations/releases.md](docs/operations/releases.md) for how it works, what it asks of a
migration, and how to go back.

## Testing

The test suite is organized into three projects for efficiency:

- **Unit tests** (`yarn test`): Fast, isolated tests with no external dependencies
- **Integration tests** (`yarn test:integration`): DB-backed tests. They need a local PostgreSQL and
  bring their own database
- **Demo seed E2E** (`yarn test:demo-seed`): Full seed-and-validate pipeline (slow, ~10-30s)
- **Client browser E2E** (`yarn test:e2e`): Playwright against a production client build, the real
  server and its own seeded local database (`accounter_e2e`). Needs the server built and ports 4000
  and 4183 free (`E2E_SERVER_PORT` and `E2E_CLIENT_PORT` move them); see
  [`packages/client/e2e/README.md`](packages/client/e2e/README.md)

### Checking a change before you commit

`yarn check:client` runs the local checks a client change needs, in order, and stops at the first
failure (`--keep-going` runs them all): the GraphQL and Relay codegen, `tsc --noEmit` on the client,
the Playwright suite's typecheck, the client vitest project, then Oxlint and `prettier --check` on
the files that differ from `origin/main`. Each step prints one line (name, PASS/FAIL, duration, and
the file and test counts for vitest). The full output goes to
`node_modules/.cache/check/<target>/<step>.log`; a failing step prints that path and the last ~30
lines that say what went wrong, such as the failing test names and assertion diffs.

```sh
yarn check:client                    # the whole client suite
yarn check:client --related          # only tests related to the files changed against origin/main
yarn check:client --changed <base>   # the same, against another base (also used for Oxlint/Prettier)
yarn check:client --build            # also run the production build
yarn check:client --keep-going       # do not stop at the first failure
```

`yarn check:server` is the same for the server: codegen,
`yarn workspace @accounter/server typecheck`, the unit tests related to the change (`--full` runs
them all, integration tests never run here), then Oxlint and Prettier. The e2e typecheck and the
server typecheck need `yarn build:tools` and the SQL types from `yarn generate`; a missing one is
reported as such rather than as a wall of type errors. `yarn generate:graphql`, the codegen step,
needs no database; the server's `unit` project does connect to the local `accounter_test` database
(see [Testing](#testing)).

Neither command regenerates the SQL types (`generate:sql` needs a database): after changing a query,
run `yarn generate` as well. Run `check:client` and `check:server` one after the other, not in
parallel; both rewrite the same generated files.

### Replaying a change over a whole database

`yarn ledger:replay --source <local database> --base origin/main --head <branch>` regenerates every
charge's ledger under two versions of the code, on throwaway clones of a local database, and reports
what the head would change: ledgers that generate or fail, records and account totals that move,
missing-info reasons, and where the charge page and the All Charges filter disagree. See
[docs/operations/ledger-replay.md](docs/operations/ledger-replay.md).

### Replaying a change over the tax reports

`yarn taxes:replay --source <local database> --base origin/main --head <branch>` produces every tax
report under two versions of the code, on throwaway read-only clones of a local database, and lists
the figures the head would change, per business, report and period: the VAT report and PCN874 file
of each month, and each year's tax adjustment report, forms 6111, 1214 and 1342, financial
statements, trial balance and uniform format export. Ledgers are read as stored;
`yarn ledger:replay` is the one that regenerates them. See
[docs/operations/taxes-replay.md](docs/operations/taxes-replay.md).

### Running Tests

```bash
# Fast unit tests only (default, no DB required)
yarn test

# Unit + integration tests (requires a local Postgres)
yarn test:integration

# Demo seed E2E (requires a local Postgres + ALLOW_DEMO_SEED=1)
ALLOW_DEMO_SEED=1 yarn test:demo-seed

# Client browser E2E (requires a local Postgres and the server built)
yarn test:e2e
```

### Prerequisites for Integration/Demo Tests

Integration and demo-seed tests require:

1. **PostgreSQL running locally**: Start with
   `docker compose -f docker/docker-compose.dev.yml up -d db`
2. **Demo seed only**: Set `ALLOW_DEMO_SEED=1` for the command; without it the demo-seed test is
   skipped. The test empties the database it reaches, so it never sets the variable itself and
   refuses any server that is not local.

There is nothing to create or migrate by hand. The tests have a database of their own,
`accounter_test`, on the server that `POSTGRES_HOST` and `POSTGRES_PORT` name. The test setup
creates it there when it is missing and brings it to the latest migration before any test runs.
Tests never use the database `POSTGRES_DB` names, so a test run does not change your dev data. The
demo seed test has another one, `accounter_demo_seed_test`, created the same way: it empties the
domain tables and leaves a demo company behind.

If the test database cannot be brought to the latest migration, the setup prints why, and the
demo-seed test fails with that pointer instead of starting the seed.

No vitest project collects anything under `.claude/`. Claude Code keeps git worktrees (complete
copies of the repo) in `.claude/worktrees/`, and their test files would otherwise run against this
checkout's database. The `unit` project only looks under `packages/` and `scripts/`, so a second
checkout elsewhere inside the repo folder contributes nothing either. One placed under `packages/`
or `scripts/` would still contribute its plain unit tests (never its database-backed ones), so keep
other checkouts out of those two. `scripts/__tests__/vitest-collection.test.ts` fails if any of this
stops being true.

See [`packages/server/README.md`](packages/server/README.md) for detailed test harness
documentation.

## PostgreSQL version

Production runs **PostgreSQL 18** (Azure Database for PostgreSQL, Flexible Server). Code and
migrations may rely on what Postgres 18 offers, such as SQL-standard function bodies
(`BEGIN ATOMIC`).

Every Postgres the repo starts runs the same major version: the dev database
(`docker/docker-compose.dev.yml`), the service containers in `.github/workflows/`, the image build
(`docker/Dockerfile`) and the client image of `scripts/fetch-prod-db.sh`.
`scripts/__tests__/postgres-version.test.ts` holds the major version and fails if any of them names
another. When production moves to a new major version, update that constant and every image in the
same PR, and see the note in [Getting started](#getting-started) about the local data directory.

## Database safety

The root `.env` must only ever point at a local database. Keep the credentials of a deployed
database in a separately named file (for example `.env.production`, which is git-ignored) and pass
them to one command on purpose.

The tooling also checks its target, as a second line of defence. The checks are not uniform:

| Command                                                          | Against a non-local database                                                                       |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| DB-backed tests, the vitest global setup, `yarn seed:production` | Refused, unless `ALLOW_REMOTE_DB=1` is set for that one command.                                   |
| `yarn test:demo-seed`                                            | Refused. Nothing overrides it.                                                                     |
| `yarn test:e2e`                                                  | Refused. Nothing overrides it. It also only runs against a database named `*_e2e`.                 |
| `yarn local:tenant`                                              | Refused. Nothing overrides it.                                                                     |
| `yarn seed:staging-demo`                                         | Refused, unless `ALLOW_REMOTE_DB=1` is set for that one command and it is a demo database (below). |
| `migration:run`                                                  | Warns and proceeds, because deploys run it. Refused with `ENFORCE_LOCAL_DB=1`.                     |
| `yarn generate`                                                  | Not checked. It only reads.                                                                        |

"Non-local" goes by the host `pg` would connect to: `POSTGRES_HOST`, or `PGHOST` when that is unset
or blank.

DB-backed tests take only the server and the credentials from `POSTGRES_*`. The database they use is
always their own (see [Testing](#testing)), whatever `POSTGRES_DB` names.

`yarn seed:staging-demo` truncates the domain tables before it inserts, so being allowed to reach a
host is not enough for it. It also decides by the name of the database it is about to reset
(`scripts/demo-seed-guard.ts`), on a local host as well as a remote one:

- A database whose name carries `prod`, `production`, `prd` or `live` is refused, and nothing
  overrides that.
- A database whose name carries `staging`, `stage`, `demo`, `test`, `testing`, `preview`, `sandbox`,
  `e2e` or `local` is accepted. That is how a staging deploy runs it, with
  `ALLOW_REMOTE_DB=1 ALLOW_DEMO_SEED=1` in its build command.
- On a local host, the dev container's own database, `accounter`, is accepted.
- Any other database has to be confirmed by name, for that one command:
  `ALLOW_DEMO_SEED_DATABASE=<exact database name>`. That includes a local copy of production under
  another name, and a name with `prod` glued to other letters (`preprod_staging`).

### `ENFORCE_LOCAL_DB=1`

Set this on every developer machine, in your shell profile so it also covers checkouts and git
worktrees that have no `.env` of their own:

```sh
echo 'export ENFORCE_LOCAL_DB=1' >> ~/.zshrc
```

With it, `migration:run`, the one command that otherwise only warns about a non-local database,
refuses it instead. Deploys leave it unset, which is why refusing is not the default. When you do
mean to run it against a deployed database, add `ALLOW_REMOTE_DB=1` to that one command.

`ALLOW_REMOTE_DB=1`, `ALLOW_DEMO_SEED=1` and `ALLOW_DEMO_SEED_DATABASE` are per-command opt-ins.
Never put them in a shell profile. In a `.env` file they are refused: tests and seeds stop with an
error until the line is removed.

### Claude Code sessions

`.claude/settings.json` adds four things for agent sessions in this repo, so that an agent is never
what points a command at a deployed database, or reads production's data:

- `ENFORCE_LOCAL_DB=1` is set in the session's environment.
- Env files cannot be read or edited. The templates can. Inside the session's own folder that is
  every file named `.env*` or `.dev.vars*`, apart from `.env.template`, `.env.example` and
  `.dev.vars.example`. Outside it, where a session in a git worktree finds the main checkout's
  files, it is the usual names only: `.env`, `.env.local`, `.env.*.local`, `.env.test`,
  `.env.development`, `.env.staging`, `.env.production` and `.dev.vars`. The rules stop Claude's
  file tools and a shell command that names the file, such as `cat` or `grep`. They do not stop a
  script that opens the file itself.
- A command that sets `ALLOW_REMOTE_DB`, `ALLOW_DEMO_SEED` or `ALLOW_DEMO_SEED_DATABASE` waits for a
  person to confirm it (`.claude/hooks/ask-before-db-opt-in.mjs`). Where nobody can be asked, as in
  `claude -p` or `dontAsk` mode, it is refused instead.
- A command that names a local copy of production (`accounter_prod_*`, made by `yarn db:fetch-prod`;
  see [the guide](docs/operations/prod-db-local-copy.md)) is denied
  (`.claude/hooks/deny-prod-copy-access.mjs`), apart from dropping one copy on its own. So is
  fetching a copy with `--az`, which asks for no password. Copies hold real customer and bank data,
  and what a session reads goes into its conversation.

They load when a session starts, so a session that was already open keeps its earlier settings.

## Miscellaneous

### Git hooks

The root `postinstall` script runs [husky](https://typicode.github.io/husky/), which sets git's
`core.hooksPath` to `.husky/_` (generated, and ignored by git). On each commit `.husky/pre-commit`
runs `yarn pre-commit`: lint-staged runs Prettier over the staged files and stages the result.
`HUSKY=0` skips the hook for one command or, in your shell profile, always.

- Yarn runs `postinstall` when it first builds `node_modules`, not on every `yarn install`. In a
  clone that already had `node_modules` before the hook existed, run `yarn husky` once.
- Outside a git repository (a Docker build context without `.git`) husky does nothing, and the
  install carries on.
- Git worktrees: husky writes `core.hooksPath` to the config the worktrees share, and git resolves
  the relative `.husky/_` inside each worktree. The hook runs in a worktree once `yarn install` (or
  `yarn husky`) has run there; a worktree with no install has no `.husky/_` and commits without it.
  A `core.hooksPath` in a worktree's own config (`git config --worktree`) overrides the shared one
  and bypasses husky, so `HUSKY=0` does not skip the hook there. Remove it with
  `git config --worktree --unset core.hooksPath`.

### Multiple Bank Branches

For Poalim Bank and Discount Bank accounts, your account may appear under multiple branch numbers:

- Your account number and bank number remain the same
- The same account might be associated with 2-3 different branch numbers
- You can configure all relevant branch numbers in the `scripts/seed.ts` file

### Enable Google Drive

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a project or select existing one
3. Enable Google Drive API:
   - Navigate to "APIs & Services" > "Library"
   - Search for and enable "Google Drive API"
4. Create API key:
   - Go to "APIs & Services" > "Credentials"
   - Click "Create Credentials" > "API Key"
   - Restrict the key to Google Drive API only
5. Add to `packages/server/.env`:
   ```
   GOOGLE_DRIVE_API_KEY=your_api_key_here
   ```

### Enable OCR (with Anthropic)

1. Sign up for an Anthropic API key at
   [https://console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys)
2. Add to `packages/server/.env` (read directly by the `@ai-sdk/anthropic` library):
   ```
   ANTHROPIC_API_KEY=your_api_key_here
   ```
3. OCR functionality will now be available for processing images and documents
