# Yoga Agent API plugin

GraphQL Yoga plugins that make a GraphQL API usable by AI agents: schema search, the `@agent` rule,
`@dryRun` / `@atomic`, preview-then-confirm for destructive mutations, operation limits. See
`README.md` for the API and `docs/agent-api/README.md` for the design.

- **Nothing here may know about Accounter.** No import from another workspace package, no name of a
  charge, a business or a provider in code, messages or defaults. What an application decides
  (catalog, closed queries and fields, how to open a transaction, who the caller is, wording of
  advice) is an option. The server wires its own in `packages/server/src/plugins/agent-plugins.ts`.
- `graphql` and `graphql-yoga` are peer dependencies. Do not add a runtime dependency without a
  reason a user of the package would accept.
- Tests live in `tests/`, outside `src`, so the build does not emit them. They use the fixture
  schema in `tests/schema-search/fixture-schema.ts`, never the repository's own schema, except the
  one suite that runs against a large real schema when a file is there.
- The server resolves this package through `dist`, like the generators: after a change, run
  `yarn workspace @accounter/yoga-plugin-agent-api build` before the server's `build` or
  `typecheck`. Tests resolve it to `src` through the vitest aliases.
- A message an agent reads is part of the API. Changing the text of an error, a hint or a directive
  description changes what agents do: check the tests that pin the wording.

```bash
yarn workspace @accounter/yoga-plugin-agent-api test
yarn workspace @accounter/yoga-plugin-agent-api typecheck
yarn workspace @accounter/yoga-plugin-agent-api build
```
