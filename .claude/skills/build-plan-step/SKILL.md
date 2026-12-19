---
name: build-plan-step
description: >-
  Build a feature from a written plan as a stack of one-commit steps, as the lead: hand each step to
  a builder subagent with a fixed brief, verify what it returns, then restack, push and open the
  step's PR. Gives the brief to paste, which model and effort each kind of step needs, how to verify
  a result, and the PR body template. Use when asked to implement a plan, design or spec from
  `docs/<feature>/` step by step, to "build step N", or to run a stacked-PR feature with subagents.
argument-hint: <feature> [step-number]
---

You are the **lead** for `$ARGUMENTS`: a feature written up as `docs/<feature>/plan.md` (with a
design and a spec), built as a stack of steps. Each step is one commit on its own branch, based on
the previous step's branch, and becomes one PR. You delegate each step to a builder subagent, verify
what it returns yourself, and do everything that leaves the machine (restack, push, PR).

The split matters: builders are cheap and good at following a precise brief; they miss things the
brief does not name. The lead catches those misses, so do not skip verification to save time.

## Parameters

Fill these once; the brief below uses them.

| Placeholder         | Meaning                                                                             |
| ------------------- | ----------------------------------------------------------------------------------- |
| `{{FEATURE}}`       | Feature slug, e.g. `charge-discussions` (the `docs/` folder and the branch prefix). |
| `{{DOCS_BRANCH}}`   | Branch that holds the plan, design and spec, e.g. `origin/<feature>/step-00-docs`.  |
| `{{STEP}}`          | Step number as the plan numbers it.                                                 |
| `{{STEP_BRANCH}}`   | The step's branch, `<feature>/step-NN-<slug>`.                                      |
| `{{BASE_BRANCH}}`   | The previous step's branch (the docs branch for the first step).                    |
| `{{WORKTREE}}`      | Absolute path of the step's git worktree, created from `{{BASE_BRANCH}}`.           |
| `{{PACKAGE}}`       | Package the changeset names (`@accounter/client`, `@accounter/server`, …).          |
| `{{BUILDER_MODEL}}` | The builder's model name for the commit trailer, e.g. `Sonnet 5.5`.                 |

## 1. Model and effort

Pass these on the `Agent` call (`model`, `effort`):

| Step                                                                                                                                             | Builder             |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------- |
| UI or client steps; other server steps (resolvers, providers, typeDefs)                                                                          | Sonnet, high effort |
| Anything touching migrations, row-level security, auth, permissions, or the agent catalog (`packages/server/src/agent/catalog/`, `@agent` marks) | Opus, high effort   |

A mistake in the second kind is invisible to the test suite (a policy that lets another tenant read,
a mutation opened to agents), so it gets the stronger model. When a step is mixed, use the stronger
one. The lead runs on the strongest model available and does all verification itself.

## 2. Before you launch a builder

1. Create the step's worktree from `{{BASE_BRANCH}}` (`git worktree add`), never from `main`: the
   step builds on the previous step's code. Give the builder the absolute path.
2. Read the step's section of the plan yourself, so you can tell afterwards whether the builder did
   exactly that. If the plan section is vague, fix the plan (on the docs branch) before delegating,
   not after the builder guessed.
3. Name any step-specific hazards in the prompt, after the brief: files that a later step owns, an
   operation that e2e tests assert, a fragment the Relay mirror copies.

## 3. The brief

Paste this into the `Agent` prompt with the placeholders filled, then append the step-specific
notes.

```markdown
You are building ONE step of a stacked feature in the Accounter monorepo (Yarn Berry v4; server =
graphql-modules + Postgres; client = React + urql, Relay for All Charges, shadcn/ui, Tailwind). The
feature is `{{FEATURE}}`; you build step {{STEP}}. Earlier steps are already open PRs and are your
base.

## Documents

The plan, design and spec are committed only on the docs branch. Read them with:

    git show {{DOCS_BRANCH}}:docs/{{FEATURE}}/plan.md
    git show {{DOCS_BRANCH}}:docs/{{FEATURE}}/design.md
    git show {{DOCS_BRANCH}}:docs/{{FEATURE}}/spec.md

Plan §2 (ground rules) applies to every step. Your step's section in the plan says what it delivers,
what changes, and the tests to write first. Do exactly that step. Work that belongs to a later step
waits. Work the plan missed: report it back, do not slip it in. If you must deviate from the design,
say so in your report. Read the typeDefs and code of the earlier steps that your step builds on
before writing against them.

Conventions: root `CLAUDE.md`, plus `packages/client/CLAUDE.md` or `packages/server/CLAUDE.md` for
the package you change (read it fully). The repository is public: test data, stories and fixtures
must be generic (no real names, businesses, amounts or ids).

## Working tree

Work in the existing git worktree `{{WORKTREE}}` (branch `{{STEP_BRANCH}}`). If a write is refused,
call `EnterWorktree` with `path` set to it. Run every command from there. Never touch other
worktrees. Never use bare `git stash`. Do not create or read `.env` files.

## Environment (codegen and DB-backed tests)

A worktree has no `.env`. Prefix commands that need the database or server config with:

    POSTGRES_HOST=localhost POSTGRES_PORT=5432 POSTGRES_DB=accounter_test POSTGRES_USER=postgres POSTGRES_PASSWORD=postgres POSTGRES_SSL=0 CREDENTIALS_ENCRYPTION_KEY=0000000000000000000000000000000000000000000000000000000000000000

- Without these variables, DB-backed tests fail on migrations. That is not a real failure: rerun
  with them before reporting.
- `yarn generate` reads the schema from the test database and writes
  `packages/server/pgconfig.local.json`. Delete that file afterwards (git-ignored, but it fails
  `yarn prettier:check`).
- If the worktree's `node_modules` predates dependency changes on `main`, run
  `yarn install && yarn build:tools` first.
- Anything that touches the test database (integration tests, `yarn generate`) runs under the shared
  test-database lock, if your setup has one. On macOS that is `lockf` written literally, e.g.
  `lockf -k -t 3600 <lock-file> <command>`; the lead gives you the lock-file path. Client unit tests
  and builds do not need it.
- Never set `ALLOW_REMOTE_DB`, `ALLOW_DEMO_SEED` or `ALLOW_DEMO_SEED_DATABASE`. Never touch
  `accounter_prod_*` databases.

## Checks before you commit

Prefer the scripts, and fall back to the manual commands when a script does not exist
(`grep '"check:' package.json`).

- Client step: `yarn check:client` (summary output; `--related` for a quick run while iterating,
  `--build` before you commit). Manual: `yarn generate`, `yarn workspace @accounter/client build`
  (`tsc` over the tests too, then Vite), `yarn vitest run --project client`.
- Server step: `yarn check:server` if it exists. Manual: `yarn generate`, `yarn build:tools`,
  `yarn workspace @accounter/server typecheck`, `yarn vitest run --project unit`, and the
  integration tests of the module you changed (`yarn vitest run --project integration <path>`).
- Always: `yarn lint` (0 errors; warnings are fine) and `yarn prettier:check` (run
  `yarn prettier:fix` on your files if needed).
- If you touched an urql fragment that the Relay mirror copies:
  `yarn workspace @accounter/client mirror:expansion` and `yarn generate:relay`; the expansion and
  calibration tests must pass.
- **Browser tests.** If your step adds or changes a query or mutation in a user flow, search
  `packages/client/e2e/` for its operation name. Some tests assert the exact list of requests a flow
  sends (for example "a deleted charge stays out of the list…"), so an extra or renamed request
  breaks them. Update the test, or report it. Run the e2e suite only if the lead asked you to
  (`yarn test:e2e`).
- Self-review your full diff once before committing: correctness, the step's scope, conventions. Fix
  what you find.

## Commit

- Add `.changeset/{{FEATURE}}-<step-slug>.md` for `{{PACKAGE}}`, with the bump level the plan says.
- Exactly ONE commit on `{{STEP_BRANCH}}`. Message: the step title from the plan (conventional
  commit, e.g. `feat(client): ...`), then a short paragraph, then
  `Implements step {{STEP}} of docs/{{FEATURE}}/plan.md.`, then
  `Co-Authored-By: Claude {{BUILDER_MODEL}} <noreply@anthropic.com>`.
- Do NOT use `--no-verify`; the pre-commit hook runs prettier, let it.
- Do NOT push, do NOT open a PR, do NOT rebase or touch other branches. The lead does that.

## Report back (concise)

- Branch and commit sha.
- Files changed and line count (`git diff --stat` summary, excluding generated files).
- Tests added, and each check you ran with its pass counts.
- Any deviation from the plan or design, and why.
- Anything the plan missed.
- Anything you could not verify.
```

## 4. Verify the result

Treat the report as a claim, not a result. For each step:

1. **Shape.** `git log {{BASE_BRANCH}}..{{STEP_BRANCH}}` shows exactly one commit with the right
   message and trailer; `git show --stat` has a changeset and no generated files,
   `pgconfig.local.json`, or `.env*`.
2. **Scope.** Read the whole diff against the plan section you read in step 2. Look for work from a
   later step, an unrequested refactor, a deviation the report did not mention, and plan gaps that
   were silently filled. Check the repo conventions the package `CLAUDE.md` lists (mutation hooks,
   dedupe, no `@testing-library`, `.js` import suffixes) and that fixtures are generic.
3. **Tests.** Read the new tests: they must fail without the change, not merely pass with it.
   Compare the test count with the base: a dropped commit takes its tests with it and the suite
   still reports success.
4. **Browser tests.** If the step adds or changes a query or mutation in a user flow, grep
   `packages/client/e2e/` for its operation name and read what the tests assert. Some assert the
   exact requests a flow sends; this broke CI twice in one stack when the builder never looked.
5. **Sensitive steps** (migrations, RLS, auth, permissions, agent catalog): also check that policies
   cover every tenant-scoped table, the migration has no destructive default, and `@agent` marks are
   deliberate.
6. **Checks at the top of the stack, yourself.** Per-step checks the builder ran can pass on the
   step and fail once everything is stacked. After restacking onto the newest steps, run
   `yarn check:client` / `yarn check:server` (or the manual commands from the brief), `yarn lint`
   and `yarn prettier:check` on the top branch. For a step with a user-visible flow, run the e2e
   suite: `yarn test:e2e`. If a dev server already holds ports 4000 or 4183, set `E2E_SERVER_PORT`
   and `E2E_CLIENT_PORT` to free ones (see `packages/client/e2e/README.md`).

Do not mistake these for real failures: DB-backed tests run without the Postgres variables (they
fail on migrations), and a worktree whose `node_modules` predates `main`'s dependency changes (run
`yarn install && yarn build:tools`).

If something is wrong, send the builder the specific finding with `SendMessage` (it keeps its
context) rather than starting a new one, or fix a small miss yourself. Re-verify after.

## 5. Restack, push, open the PR

Only the lead pushes. Rebase each later step onto the corrected earlier branch in order, check the
test count did not drop, push with `--force-with-lease`, and never touch `main` (see root
`CLAUDE.md`). Then open the step's PR against **the previous step's branch**, assigned to yourself:

```bash
gh pr create --assignee @me --base <previous-step-branch> --head <step-branch> \
  --title "<step title from the plan>" --body-file <body.md>
```

After opening it, follow the repo's PR flow (`get_status`, `bind_pr` if needed, Auto-fix for CI).
Body template (end with the attribution line):

```markdown
Step N of `docs/<feature>/plan.md`.

**Stacked on** #<previous PR> (`<previous-step-branch>`). Merge that one first, then retarget this
PR to `main`.

## Why

<One short paragraph: the problem this step solves and where it sits in the feature.>

## What changes

- <Change, by area, in the words of the plan.>

## Tests

- <Tests added and the checks run on the top of the stack, with pass counts.>

## Not verified

- <What was not run or cannot be checked here, e.g. a flow only visible in a browser.>

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```
