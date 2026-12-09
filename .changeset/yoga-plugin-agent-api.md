---
'@accounter/yoga-plugin-agent-api': minor
'@accounter/server': patch
---

New package `@accounter/yoga-plugin-agent-api`: the server half of the agent API as GraphQL Yoga
plugins that know nothing about Accounter. `useAgentApi` wires schema search over HTTP, the `@agent`
rule, `@dryRun` / `@atomic` and preview-then-confirm for destructive mutations; `useOperationLimits`
bounds every operation. An application supplies its catalog, the queries closed to agents, how to
open a transaction and who the caller is.

The server now uses the package instead of its own copies of that code (`src/agent/schema-search`,
`src/agent/confirmation.ts` and four plugins moved out). Its behaviour is the same. It is a sixth
sibling package the server resolves through `dist`, so it is part of `build:tools` and
`server:build:prod`.

The package is `private` for now, so it is not published to npm.
