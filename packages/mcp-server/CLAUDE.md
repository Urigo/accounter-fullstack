# MCP Server Package

Remote MCP server that gives AI assistants Accounter's GraphQL API through four tools:
`accounter_search`, `accounter_query`, `accounter_mutate`, `accounter_feedback`. The design is in
`docs/agent-api/README.md`; `README.md` is the long-form reference for this package.

**There is no tool per capability, and there must not be one again.** A new capability is added to
the GraphQL schema (and, if it is a common task, to the server's operation catalog in
`packages/server/src/agent/catalog/`), and the four tools reach it without a change here. This
server had 44 per-capability tools until they were removed; `docs/spec.md`, `docs/todo.md` and the
other design docs that describe them are kept as history and say so at their top.

## Layout

- `src/native/tools.ts` — the four tools and their registry (`nativeToolRegistry`).
  `instructions.ts` builds the per-caller server instructions.
- `src/native/upstream.ts` — the GraphQL server as the tools use it: search (`/graphql/schema`), the
  operation catalog, execution with the `X-Agent-Client` header.
- `src/native/document.ts` (parsing, `each`), `encode.ts` (compact text, the result budget),
  `reduce.ts`, `files.ts` (files going in), `images.ts` (pictures coming out), `business.ts`,
  `render.ts` (errors, previews, confirmations).
- `src/tools/` — what runs around every tool: `execute.ts` (validation → business → policy → rate
  limit → audit → handler, and the usage log), `policy.ts`, `registry.ts`, `allowlist.ts`.
- `src/auth/verifier.ts` — which tokens are taken: those of Accounter's own authorization server,
  access tokens that a person made, and those of Auth0 while it is configured. The GraphQL server
  checks each one again.
- `src/upstream/` — the membership lookup every authenticated request starts with
  (`memberships.ts`), through a small read-only client (`graphql-client.ts`). `fetch.ts` adds the
  secret that proves to the GraphQL server that a request comes from here: every call to it goes
  through that.
- `src/mcp/` — the transport: JSON-RPC dispatch for both protocol eras (`handler.ts`, `modern.ts`).

## Rules

- **No rule here.** Which mutations an agent may call, dry runs, atomic batches, confirmations and
  limits are enforced by the GraphQL server: the generic rules are the plugins of
  `packages/yoga-plugin-agent-api`, and `packages/server` wires them to Accounter
  (`packages/server/src/plugins/agent-plugins.ts`, `packages/server/src/agent/`,
  `packages/server/src/modules/agent/`). If a change needs a safety rule, it goes there, where every
  agent client is held to it.
- **What a mutation does is told to agents by the server**: its schema descriptions and the
  catalog's operations and notes. Read the resolver end to end before you write one of those (see
  `packages/server/CLAUDE.md`, "Agent surface"); this package describes the tools, not the data.
- **Connecting an assistant** is documented twice, and the two must agree:
  `docs/agent-api/connect-your-ai-assistant.md` for users and `docs/connecting-clients.md` for
  operators. The authorization server itself is `packages/server/src/auth/oauth/`.
- The text these tools return is read by a model and parsed back by the benchmark
  (`bench/agent/table.ts`): a change to `encode.ts` must keep both true. Run
  `yarn workspace @accounter/mcp-server bench:agent` (see `bench/agent/README.md`) after changing
  result shaping.
- The four tool descriptions and the instructions are in a model's context for the whole session.
  Keep them short: `native-surface.test.ts` holds the size of the four definitions, and
  `instructions.test.ts` the lengths a client may cut the instructions at.
- `tsconfig.json` leaves tests out, so `tsc --noEmit` does not see a broken test: run vitest.

## Before opening a PR

1. `tsc --noEmit` (and `tsc -p tsconfig.bench.json`), `oxlint`, `prettier --check`, `vitest run` in
   this package.
2. Add a changeset under `.changeset/` (`'@accounter/mcp-server': minor|patch`).
3. Re-read every tool description and instruction you changed against what the tools and the server
   actually do.
