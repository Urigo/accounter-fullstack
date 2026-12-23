@README.md @package.json

# Package Manager

- ALWAYS use `yarn`. NEVER use npm, npx, or pnpm.
- Install exact versions.
- Add a package-level dep: `yarn workspace <package-name> add --exact <dep>`
- Add a root dev dep: `yarn add -D --exact <dep> -W`
- Run a workspace script: `yarn workspace <package-name> <script>`

# Monorepo Structure

Yarn Berry (v4) monorepo with 22 packages under `packages/`:

- **Core**: `server` (GraphQL API), `client` (React SPA), `migrations` (Postgres DDL/DML)
- **Scrapers**: `modern-poalim-scraper`, `etana-scraper`, `etherscan-scraper`, `kraken-scraper`,
  `israeli-vat-scraper`
- **Integrations**: `green-invoice-graphql` (GraphQL Mesh v1 client for the Green Invoice REST API),
  `deel` (via server app-providers)
- **Email ingestion**: `email-ingestion-gateway` (v2 multi-tenant Cloudflare→gateway→server email
  pipeline)
- **Agent API**: `mcp-server` (remote MCP server, a thin adapter in front of the GraphQL API),
  `yoga-plugin-agent-api` (GraphQL Yoga plugins that open a GraphQL API to AI agents; generic, no
  Accounter imports; built with the tools and consumed by `server`)
- **Generators**: `pcn874-generator`, `opcn1214-generator`, `shaam6111-generator`,
  `shaam-uniform-format-generator`, `masav-generator` (MASAV bank credit-transfer files, e.g.
  salaries)
- **Tools**: `scraper-app` (local scrape web app — Fastify server + React UI; replaces
  `scraper-local-app`)
- **Deprecated**: `scraper-local-app` (legacy CLI scrape runner; superseded by `scraper-app` — kept
  only for rollback until `scraper-app` is fully in production use), `gmail-listener` (legacy
  single-inbox email listener; superseded by `email-ingestion-gateway` — kept only for rollback
  during cutover), `old-accounter` (excluded from workspaces), `hashavshevet-mesh` and `payper-mesh`
  (GraphQL Mesh v0 clients with no consumers; excluded from workspaces)

## Frozen packages

`gmail-listener`, `scraper-local-app`, `old-accounter`, `hashavshevet-mesh` and `payper-mesh` are
frozen: **no dependency upgrades** (Renovate is disabled for them in `renovate.json`), **not part of
the monorepo build**, and **not published or deployed**. Do not bump their dependencies or add them
back to build scripts.

- None of them has dependents or source imports anywhere. Build `gmail-listener` or
  `scraper-local-app` by hand (`yarn workspace <name> build`) if a rollback ever needs them.
- `old-accounter`, `hashavshevet-mesh` and `payper-mesh` are excluded from the Yarn workspaces, so
  their dependencies are not in the root lockfile. The two Mesh packages keep their own GraphQL Mesh
  v0 dependencies and build tooling; to build one, run
  `touch yarn.lock && yarn install && yarn build` inside its directory. Do not add them back to
  `workspaces`.
- `gmail-listener` is still covered by root `yarn generate` (it has its own GraphQL client under
  `src/gql/`), so it stays typecheckable for a rollback. Its server-side GraphQL surface lives in
  `packages/server/src/modules/email-ingestion` behind a deprecated re-export shim.

Package-specific conventions live in `packages/<name>/CLAUDE.md` (loaded on demand when you work in
that package).

# Commands

```bash
yarn install            # Install all dependencies
yarn generate           # Run GraphQL + SQL codegen (concurrent)
yarn generate:watch     # Watch mode for codegen
yarn build              # Full build (generate → tools → main)
yarn lint               # Oxlint (JS/TS), then ESLint for the GraphQL rules only
yarn prettier:check     # Prettier check
yarn prettier:fix       # Prettier auto-fix
yarn test               # Unit tests (vitest)
yarn test:integration   # Unit + integration tests
yarn check:client       # Pre-commit checks for a client change, one line per step (see below)
yarn check:server       # The same for the server: typecheck + related unit tests
yarn local:setup        # Docker + DB init + codegen
yarn seed:admin-context # Seed admin context for server
```

`yarn check:client` runs codegen (`generate:graphql`, no database), `tsc --noEmit`, the e2e
typecheck, the client vitest project, then ESLint and Prettier on files changed against
`origin/main`, stopping at the first failure. It prints one PASS/FAIL line per step and writes full
output to `node_modules/.cache/check/<target>/<step>.log`; a failure prints that path and the last
~30 relevant lines. Flags: `--related` or `--changed <base>` (only tests related to the change),
`--build`, `--keep-going`. `yarn check:server` is the same for the server (`--full` runs all unit
tests). Neither regenerates the SQL types (`generate:sql` needs a database), so after changing a
query run `yarn generate` too. Run the two one after the other, not in parallel: they share the
generated files. Prefer them to pasting the long command sequence.

# Linting

- **Oxlint** lints all JavaScript and TypeScript (`.oxlintrc.json`, carried over from the former
  ESLint config). It runs in under a second; no type information is used yet. Prefer Oxlint's native
  rules to JS plugins: a JS plugin runs in JavaScript and slows the whole run
  (`eslint-plugin-sonarjs` alone made it about five times slower before it was dropped).
- **ESLint** runs only `@graphql-eslint`: the schema rules on the server's `typeDefs` and the
  operation rules on the client's documents (`eslint.config.mjs`). Oxlint cannot parse GraphQL.
- Disable a rule with `// oxlint-disable-next-line <rule> -- <why>`. ESLint ignores those comments,
  and an `eslint-disable` comment naming a rule ESLint does not load fails the GraphQL lint.
- Oxlint also honours `eslint-disable` comments, so leave the ones in deployed migrations as they
  are: CI refuses any edit to an existing migration file.

# Code Generation

- Run `yarn generate` after changing any GraphQL schema (typeDefs files) or SQL schema.
- Codegen is concurrent: GraphQL (graphql-codegen) and SQL run in parallel.
- Generated files are git-ignored: `__generated__/`, `gql/`, `schema.graphql`.
- NEVER manually edit generated files.

# TypeScript Versions

- `typescript` is TypeScript 7 everywhere outside the frozen packages, which keep TypeScript 6.
  TypeScript 7 has no JavaScript compiler API at `typescript` itself (its main entry exports only
  `version`): code that parses TypeScript imports `typescript/sync` (a parser running in a separate
  process) and `typescript/ast` (node kinds and type guards). See
  `scripts/__tests__/opt-in-flags-not-set-in-code.test.ts`.
- Do not add a dependency that loads the TypeScript 6 compiler API from `typescript` as a peer
  (`typescript-eslint` and its parser, `ts-morph`, `react-docgen-typescript` and the like): it gets
  TypeScript 7 and fails. ESLint reads the client's TypeScript files only for the GraphQL in them,
  so `eslint.config.mjs` gives them an empty-program parser instead of a TypeScript one.
- A package that runs `tsc` must declare `typescript` itself: Yarn does not give a workspace the
  binaries of packages it does not depend on.
- `lib` and `target` follow the runtime, not the compiler. The root config is Node 26: `ES2025` plus
  the ES2026 parts Node ships, written as `esnext.*` names because TypeScript 7 has no `es2026` name
  for `disposable`. It leaves out `esnext.math`: TypeScript 7 types `Math.sumPrecise`, which Node 26
  does not have. The client sets `DOM` + `ES2025`; published libraries set the `lib` and `target` of
  the oldest Node in their `engines`.
- Packages whose source has no enums, namespaces or parameter properties set `erasableSyntaxOnly`,
  which keeps them within the syntax Node's built-in type stripping accepts. Keep it that way in new
  code there.

# TypeScript Build Cache

- Every `tsc` run is incremental, and where the build info lives depends on whether the program
  emits. **Programs that emit put it inside their own `outDir`** (`dist/.tsbuildinfo`); **`--noEmit`
  type-checking programs put it in `node_modules/.cache/tsbuildinfo/`**, one file per tsconfig.
- That split is load-bearing, not cosmetic. `tsc` trusts its build info without checking that the
  output it describes is still on disk: if the build info outlives its `dist`, the next build skips
  the emit and exits 0 having produced nothing. Deploys and CI hit exactly that — a fresh checkout
  has no (git-ignored) `dist`, but a restored `node_modules` cache would still have the build info.
  Keeping the two in one directory means they are always created and discarded together.
- One file per tsconfig, not per package: `server` has two programs (`tsconfig.json` typechecks,
  `tsconfig.build.json` emits) and they get separate build info, because they differ in options and
  in the files they cover.
- A new tsconfig that extends the root config inherits `incremental` — give it its own
  `tsBuildInfoFile` so it doesn't share build state with another program, placed per the rule above.
  Packages built by `bob` are the exception: leave `tsBuildInfoFile` unset, since `bob` runs `tsc`
  once per output format (the default location is already inside the output dir).
- If a build ever looks stale, delete `node_modules/.cache/tsbuildinfo/` and the package's `dist/` —
  that forces the next `tsc` run to start from scratch.

# Architecture

- **GraphQL Modules**: the server uses `graphql-modules`. Each module in
  `packages/server/src/modules/<name>/` owns its typeDefs, resolvers, and providers.
- **Dependency Injection**: providers use `@Injectable()` decorator. In resolvers, always access
  providers via `context.injector.get(ProviderClass)` — never instantiate directly.
- **Database**: Postgres is accessed only through provider classes. Resolvers must not query the DB
  directly.
- **Postgres version**: production runs PostgreSQL 18, and dev and CI use the same major version
  (enforced by `scripts/__tests__/postgres-version.test.ts`). SQL may use Postgres 18 features. See
  "PostgreSQL version" in `README.md`.
- **Client**: React + urql for GraphQL queries/mutations, shadcn/ui component library, Tailwind CSS.
- **Type safety**: end-to-end via graphql-codegen — schema changes propagate automatically to server
  resolver types and client operation types.
- **Agents**: AI agents use the same GraphQL API, through `packages/mcp-server` (four tools: search,
  query, mutate, feedback). What an agent may do is enforced by the server, not the adapter: a
  mutation is closed to agents until its schema field is marked `@agent`. See
  `docs/agent-api/README.md` and "Agent surface" in `packages/server/CLAUDE.md`.

# Coding Conventions

- ES modules (`import`/`export`) only — never CommonJS (`require`).
- All import paths use `.js` extension suffix (ESM convention, required even for `.ts` source
  files).
- TypeScript strict mode throughout.
- Wrap code comments at 100 columns. Prettier wraps Markdown but does not reflow comments.

# Database Safety

- The root `.env` can point at any database, and codegen, migrations, seeds and every DB-backed test
  read it. Do not assume a command is local because it looks local. See "Database safety" in
  `README.md` for what each command does against a non-local database.
- Do not read `.env` files; the settings deny it. A guard that refuses prints its target without the
  password, and `.env.template` lists every variable.
- `ALLOW_REMOTE_DB`, `ALLOW_DEMO_SEED` and `ALLOW_DEMO_SEED_DATABASE` are per-command opt-ins that a
  person decides. Never add one to a command on your own initiative, and never put one in a file. A
  command that sets one waits for a person to confirm it, and is refused where nobody can be asked.
- Do not run `yarn seed:staging-demo` unless the user asked for that command. It truncates the
  domain tables of the database it reaches.
- DB-backed tests use their own database, `accounter_test`, on the server `POSTGRES_HOST` names. The
  test setup creates and migrates it; there is nothing to prepare and no reason to point tests at
  another database.

# Git & PR Conventions

- NEVER commit, push, merge, rebase or otherwise write to main or prod. Always work on a feature
  branch and open a PR.
- Small, focused PRs; squash merge.
- Always run `yarn lint` and `yarn generate` before committing.
- A PR that touches `packages/**` needs a changeset (`yarn changeset`), or CI's "Require Changeset"
  fails. List the packages that ship the change. Never put an ignored `@accounter-helper/*` package
  in the same changeset as released ones: the release fails. A change that ships nothing, such as
  tooling or docs, gets an empty changeset (a front matter of `---` and `---`, then the text).

# Code Review

- `REVIEW.md` says how a PR is reviewed here: what counts as Important, what to always check, and
  what not to report. What it checks against are the conventions in the `CLAUDE.md` files. To review
  a PR, use the `review-pr` skill.
- A PR that changes behaviour a `CLAUDE.md` describes updates that file in the same PR.
- When a review finds a mistake that a written convention would have prevented, add the convention
  to the `CLAUDE.md` for that path, in the PR that fixes the mistake. `docs/code-review/README.md`
  says how conventions and review rules are added, tested and retired.
