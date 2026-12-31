---
'@accounter/yoga-plugin-agent-api': minor
---

`closedFields`: fields that an agent may not select, as schema coordinates such as `Customer.notes`.
`closedQueries` closes root fields only, so the text a query was closed for could still be read
through another query, or in what a mutation returns.

- `useAgentRules` refuses an operation that selects a closed field, at any depth, with
  `AGENT_FORBIDDEN` and the coordinate. Nothing runs, so a mutation is not applied and then reported
  as failed. Subscriptions are held to the same rules.
- Schema search does not offer a closed field, nor a type that only closed fields lead to, and
  leaves out a catalog operation that selects one.
- A coordinate that the schema does not have is an error when the server starts.
- `agentAccess` is exported: whether a field is open to agents, as the rules and the search see it.
