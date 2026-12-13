---
'@accounter/mcp-server': minor
---

Four schema-native tools now lead the server: `accounter_search` (find the part of the GraphQL schema
a task needs, with ready-made operations), `accounter_query`, `accounter_mutate` (with `dryRun`,
`atomic`, `each` and two-step confirmation of destructive changes) and `accounter_feedback`. Results
come back as compact text tables with `reduce` for totals, and a result too large for one answer is
cut at a row and says how to get the rest. The tools hold no rule of their own: what an agent may
call is decided by the GraphQL server.

The 44 per-capability tools remain callable. `MCP_LEGACY_TOOLS` decides what becomes of them:
`listed` (default: in `tools/list` as one-line stubs that point at the new tools), `callable` (out of
the list, still callable by name) or `off`.

They now declare an agent client to the GraphQL server, so they are held to its rules for agents:

- `accounter_merge_charges`, `accounter_delete_document` and `accounter_delete_misc_expense` take two
  calls. The first answers with what would change and a token; the same arguments plus `confirm`
  apply it.
- A move (`accounter_update_transactions`, `accounter_update_document`,
  `accounter_update_misc_expense`) that would leave the former charge empty is refused, where it used
  to delete that charge: merge the charges instead.

`yarn workspace @accounter/mcp-server bench:agent` measures both surfaces on the same tasks; see
`bench/agent/README.md`.
