---
'@accounter/server': minor
---

The GraphQL API is now the API agents use, with its safety in schema execution:

- **Schema search** at `GET|POST /graphql/schema`: plain-language intents or names in, a valid SDL
  slice of the schema under a character budget out, with ready-made operations and notes from a
  reviewed catalog (`src/agent/`). Lexical (BM25), in-process, deterministic.
- **`@agent` on mutations.** A request that carries `X-Agent-Client` may only call mutations marked
  `@agent`. `@agent(destructive: true)` is answered with a preview and a signed confirmation token
  instead of the change; `@agent(external: true)` cannot be dry-run.
- **`@dryRun` and `@atomic`** on a mutation operation, for every caller: run the whole operation in
  one transaction and roll it back, or commit it only if every field succeeded.
- **Operation limits** (depth, aliases, root fields, total fields) for every caller, configurable
  with `GRAPHQL_MAX_DEPTH`, `GRAPHQL_MAX_ALIASES`, `GRAPHQL_MAX_ROOT_FIELDS` and `GRAPHQL_MAX_FIELDS`.
- **`submitAgentFeedback`** (new `agent` module and `agent_feedback` table): agents report what the
  API lacked or got wrong. Members of the business read it (`agentFeedback`, closed to requests that
  declare an agent client) and super admins triage it.
- An agent is refused a move (`updateTransaction`, `updateTransactions`, `updateDocument`,
  `updateMiscExpense`) that would leave the former charge empty, because an emptied charge is
  deleted: it is sent to `mergeCharges`, which asks for a confirmation. Other callers are unchanged.
- `lockLedgerRecords` now fails with an error where it used to return `false`.
- `TenantAwareDBClient` refuses a write or a nested transaction that arrives after its transaction
  ended (`TRANSACTION_ENDED`), and no longer reports a commit when the connection was lost before it
  (`TRANSACTION_NOT_COMMITTED`).
- Descriptions across the schema were rewritten to say what a field holds and what a filter tests.
  `ChargeFilter.unbalanced` and `ChargeFilter.businessTrip`, which the server already ignored, are
  now marked `@deprecated`.

The design is in `docs/agent-api/README.md`.
