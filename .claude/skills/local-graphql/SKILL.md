---
name: local-graphql
description: >-
  Query and change data in a LOCAL Accounter stack (local Postgres + the dev server on
  http://localhost:4000/graphql) with direct GraphQL requests, using the schema of the local code.
  Takes the user's token (Auth0 JWT, local API key or dev-auth user id). Use for dev work: checking
  what a local change does, reading or fixing local data, trying a new query or mutation before it
  is deployed (e.g. "query my local server", "run this against localhost", "check the charge in my
  local DB", "/local-graphql <token> …"). For the deployed Accounter use the Accounter MCP connector
  instead.
argument-hint: '[token] [task]'
---

Work against the local Accounter GraphQL server for: $ARGUMENTS

The deployed Accounter is reached through the Accounter MCP connector. A local stack cannot be added
as a custom connector, so this skill sends the same GraphQL requests directly, through
`.claude/skills/local-graphql/scripts/gql.mjs` (no dependencies beyond the repo's `graphql`). It
gives the same safety as the connector: requests declare an agent client, so the server applies the
`@agent` rule, `@dryRun` and preview-then-confirm (see `docs/agent-api/README.md`).

Run every command from the repo root. Below, `gql` stands for
`node .claude/skills/local-graphql/scripts/gql.mjs` (shell state does not persist between calls, so
write the full command each time).

## 1. Local only

- The script sends requests to `http://localhost:4000/graphql` (override with `--url` or
  `ACCOUNTER_LOCAL_URL`) and refuses any host that is not this machine. Do not work around that:
  production data goes through the MCP connector.
- The server answers from whatever database it was started against. If the user started it on a
  local copy of production (`accounter_prod_*`), its data is real customer and bank data: say so and
  ask before reading it into the conversation.
- If nothing answers, ask the user to start the stack (`yarn workspace @accounter/server dev`), or
  start it yourself only if they ask, with the `POSTGRES_*` variables given explicitly on the
  command, as printed by `yarn local:tenant`. Do not read `.env` files.

## 2. The token

If `$ARGUMENTS` starts with a token, store it before anything else, then carry on with the rest as
the task. If no token is stored (`gql token show`), ask the user for one. Three kinds work, detected
automatically (override with `--kind jwt|api-key|dev`):

| Kind      | Where the user gets it                                                                                                                        | Sent as         |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| `jwt`     | The local client, signed in: browser devtools → Network → a `graphql` request → the `authorization` header (`Bearer eyJ…`). Expires in hours. | `Authorization` |
| `api-key` | `yarn local:tenant` (printed once), or `generateApiKey`. Its role limits what it can do (the local-tenant key is a scraper key).              | `X-API-Key`     |
| `dev`     | A `business_users.user_id`, e.g. the owner id `yarn local:tenant` prints. Only for a server started with `ALLOW_DEV_AUTH=1`.                  | `X-Dev-Auth`    |

```bash
node .claude/skills/local-graphql/scripts/gql.mjs token set '<token>' # pasted header lines are fine too
node .claude/skills/local-graphql/scripts/gql.mjs whoami
```

`token set` saves it to `~/.config/accounter/local-graphql-token.json` (mode 600, outside the repo).
`ACCOUNTER_LOCAL_TOKEN` overrides the file for one command. `whoami` shows who the token is, when a
JWT expires, and the caller's businesses with their ids: run it first, it is also the check that the
server is up. Treat the token as a secret: do not repeat it in replies, and never put it in a file
in the repo, a commit or a PR. When a JWT has expired, ask for a fresh one.

## 3. Find, then act

Never guess a field name. Three ways to find one:

```bash
gql search "charges of a month missing an invoice" ["another intent"...] # running server's search
gql search --coordinate Charge --coordinate Query.allCharges             # open what a slice left out
gql sdl Query.allCharges ChargeFilter [--expand]                         # local schema.graphql
gql sdl --find 'businessTrip' [--in-descriptions]                        # root fields and types by name
gql validate query.graphql                                               # check without sending
```

- `search` is the same schema search the MCP connector uses: a slice of SDL, ready-made operations
  from the catalog (run one by copying its document) and notes on how the data fits together. Prefer
  it for "how do I…".
- `sdl`, `validate` and the check that `run` does first read `schema.graphql`, generated from the
  local code. After changing any `typeDefs`, run `yarn generate`; the script warns when a typeDefs
  file is newer than `schema.graphql`. `--find` marks each mutation `@agent`,
  `@agent(destructive: true)` or `(not @agent)`.
- When a field validates locally but the server says it does not exist, the server is behind the
  code: `yarn workspace @accounter/server dev` rebuilds on save, so wait for it or ask the user to
  restart it.

## 4. Read

Write the operation to a file in your scratchpad (or pass `--doc '…'` for a short one) and run it:

```bash
gql run "$SCRATCH/q.graphql" --vars '{"filters":{"fromDate":"2026-01-01"}}'
gql run --doc '{ allTags { id name } }'
```

- Select only the fields you need. A response over 30,000 characters is written to a temp file and
  its path printed; read it with `jq` rather than printing it whole. `--out <file>` does the same on
  purpose.
- Several businesses: `whoami` lists them. Without `X-Business-Scope` a read covers all of them;
  `--scope <id>[,<id>]` narrows it. A write goes to the caller's primary business; to write to
  another, pass `--scope` with that business's id alone.
- `--operation-name` picks one operation from a document that holds several.

## 5. Change

Requests are sent as an agent's (`X-Agent-Client: claude-code-local`), so the server enforces the
same rules as for the MCP connector:

- **Only `@agent` mutations run.** Others fail with `AGENT_FORBIDDEN`.
- **`--dry-run`** adds `@dryRun`: the mutation runs, returns its result and is rolled back. Use it
  before any change you are unsure of. It works only for `@agent` mutations without
  `external: true`.
- **`--atomic`** adds `@atomic`: all root fields of the operation succeed or nothing is saved.
- **Destructive mutations** (`@agent(destructive: true)`: deletes, merges, locks) return a preview
  and a confirmation token instead of running (exit code 3). Show the user what it will do. Only
  when they agree, send the same operation and variables again with `--confirm <token>`. The token
  expires in a few minutes.
- `--no-agent` drops the agent header: the request is then the user's own, with no `@agent` rule and
  no confirmation step. Use it only when the user asks for it for a specific operation, e.g. to test
  a mutation they are developing that is not marked `@agent` yet. Name the mutation and what it will
  change, and get their OK each time; never use it to get past a refusal on your own. If the
  mutation should be open to agents, suggest marking it `@agent` instead (see "Agent surface" in
  `packages/server/CLAUDE.md`).
- After changing a charge's transactions, documents or misc expenses, regenerate its ledger
  (`regenerateLedger`), as the app does.
- File uploads (`Upload` variables) are not supported here; do those in the app.

Exit codes: `0` ok, `1` invalid operation or nothing found, `2` GraphQL or HTTP error (the server's
message and a hint are printed), `3` destructive preview awaiting `--confirm`, `64` usage error or
no server.

## 6. Report

Say what you read and what you changed in the local database (operation, ids, counts), and anything
in the schema or its descriptions that misled you, so it can be fixed in the code.

This repository is public. Keep the token, names, account numbers and amounts from the local data
out of commits, branch names, PRs and docs.
