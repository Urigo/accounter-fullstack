# @accounter/yoga-plugin-agent-api

## 0.1.0

### Minor Changes

- [#5465](https://github.com/Urigo/accounter-fullstack/pull/5465) [`65ee95a`](https://github.com/Urigo/accounter-fullstack/commit/65ee95a9d402e5b4cd66b224483d96ab3c680fb4) Thanks [@Urigo](https://github.com/Urigo)! - New package `@accounter/yoga-plugin-agent-api`: the server half of the agent API as GraphQL Yoga
  plugins that know nothing about Accounter. `useAgentApi` wires schema search over HTTP, the `@agent`
  rule, `@dryRun` / `@atomic` and preview-then-confirm for destructive mutations; `useOperationLimits`
  bounds every operation. An application supplies its catalog, the queries closed to agents, how to
  open a transaction and who the caller is.
  
  The server now uses the package instead of its own copies of that code (`src/agent/schema-search`,
  `src/agent/confirmation.ts` and four plugins moved out). Its behaviour is the same. It is a sixth
  sibling package the server resolves through `dist`, so it is part of `build:tools` and
  `server:build:prod`.
  
  The package is `private` for now, so it is not published to npm.
