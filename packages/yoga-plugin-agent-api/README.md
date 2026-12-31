# @accounter/yoga-plugin-agent-api

GraphQL Yoga plugins that make a GraphQL API usable by AI agents as it is.

An agent does not need one tool per capability. It needs to find the part of the schema that covers
its task, write an operation, and be held to the rules where the operation runs. This package is the
server half of that: nothing in it knows about a particular schema.

It was built for [Accounter](../../docs/agent-api/README.md), whose server uses it through
`packages/server/src/plugins/agent-plugins.ts`. The design, the comparison with other approaches and
the benchmark are in that document.

> Not published to npm yet: the package is `private` in this repository. Inside the monorepo, depend
> on it with `workspace:^`.

## What it adds to a server

| Plugin                      | What a caller gets                                                                                                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useSchemaSearch`           | `GET /graphql/schema?q=<intent>`: the slice of the schema that covers a task, as SDL, with ready-made operations and domain notes. No intent: the whole SDL                                       |
| `useAgentRules`             | For requests with an `X-Agent-Client` header: only mutations marked `@agent` run, the queries and fields you close are refused, and an input error carries the definition of the type it is about |
| `useTransactionalMutations` | `mutation @dryRun { … }` runs and rolls back. `mutation @atomic { … }` commits only if no field failed                                                                                            |
| preview, then confirm       | A mutation marked `@agent(destructive: true)` sent by an agent returns a preview and a token. The same operation with the token is applied                                                        |
| `useOperationLimits`        | An operation that is too deep or too large is rejected in validation, before anything is authenticated or resolved                                                                                |

`useAgentApi` is the first four wired together. `useOperationLimits` stands on its own, because it
applies to every caller.

## Use

Declare the directives and mark the mutations agents may call:

```ts
import { agentApiDirectives } from '@accounter/yoga-plugin-agent-api'

const typeDefs = /* GraphQL */ `
  ${agentApiDirectives}

  type Mutation {
    renameProject(id: ID!, name: String!): Project! @agent
    deleteProject(id: ID!): Boolean! @agent(destructive: true)
    sendInvoice(id: ID!): Invoice! @agent(external: true)
    rotateApiKey: ApiKey!
  }
`
```

- No mark: an agent cannot call it. Marking is the review: read the resolver end to end first.
- `destructive`: removes something the API cannot put back. An agent gets a preview and a token.
- `external`: has effects a database rollback cannot undo (another system, email, file storage). It
  cannot be previewed or made atomic.

Then add the plugins:

```ts
import { createYoga } from 'graphql-yoga'
import {
  DEFAULT_OPERATION_LIMITS,
  useAgentApi,
  useOperationLimits
} from '@accounter/yoga-plugin-agent-api'

const yoga = createYoga({
  schema,
  plugins: [
    useOperationLimits(DEFAULT_OPERATION_LIMITS),
    useAgentApi<Context>({
      schema,
      transactions: {
        // One transaction around everything the operation's resolvers write.
        run: (context, fn) => context.db.transaction(fn),
        errorTypeNames: ['UserError']
      },
      confirmation: {
        secret: process.env.CONFIRMATION_SECRET,
        principalOf: context => `${context.user.id}|${context.tenant.id}`
      },
      catalog: { operations, notes, synonyms },
      closedQueries: new Set(['agentFeedback']),
      closedFields: new Set(['Customer.notes'])
    })
    // ...the plugins that build per-operation state (useGraphQLModules, your database plugin)
  ]
})
```

Put `useAgentApi` before the plugin that sets up per-operation state. Envelop hands a later plugin's
`execute` to an earlier one to call, so only then do `transactions.run` and `principalOf` see the
context the resolvers run with.

### What the application supplies

- **`transactions.run`**: how to put an operation in one transaction. The resolvers must write
  through the connection it opens, or a dry run is not one. Without it `@dryRun` and `@atomic` are
  refused, and a destructive mutation is confirmed without a preview.
- **`confirmation.principalOf`**: who is asking, as one string. A token confirms only for the
  principal it was issued to, so include the tenant in a multi-tenant application.
- **`confirmation.secret`**: key material shared by every instance of the server.
- **`catalog`**: what a schema cannot say. `operations` are named, reviewed documents for the common
  tasks; `notes` are short pieces of domain knowledge; `synonyms` are the words callers use for
  something the schema names differently. Operations are validated against the schema, and one that
  no longer validates is left out and reported to `onInvalidOperation`.
- **`closedQueries`**: queries an agent may not run. Every other query is open: what a caller may
  read is decided by authentication, the same for an agent as for the user it acts for. Close a
  query that returns text other agents or outsiders wrote.
- **`closedFields`**: fields an agent may not select, as schema coordinates (`Customer.notes`),
  whatever leads to them. Use it for such text on a type that open queries and mutations return as
  well. An operation that selects one is refused before anything runs, and search does not offer the
  field. A coordinate the schema does not have is an error when the server starts, so a renamed
  field does not open unnoticed. To close a whole type, close the fields that return it. An agent
  cannot send back what it may not read: let a mutation that replaces a record keep such a field
  when the input leaves it out.

## What a client does

A client is usually an MCP server with a handful of tools in front of the API. It:

1. Sends `X-Agent-Client: <name>/<version>` on every request. The header only narrows what a request
   may do, so there is nothing to gain by leaving it out.
2. Searches: `GET /graphql/schema?q=charges%20without%20documents`. `Accept: application/json` adds
   the matching operations and notes to the SDL. `coordinate=Type.field` looks a definition up.
3. Runs the operation it wrote, or a catalog operation by name.
4. For a destructive mutation, shows the preview from the first response, then sends the same
   operation again with `X-Agent-Confirm: <token>`.

The token is a MAC over the caller, the document, the operation name and the variables, with an
expiry. It proves that a preview was produced and that what runs is what was previewed. It does not
prove that a person saw it: that is up to the client.

## Parts on their own

Everything `useAgentApi` uses is exported: `useSchemaSearch`, `useAgentRules`,
`useTransactionalMutations`, `createAgentSupport`, `createConfirmations`, `SchemaSearch`,
`agentAccess` (whether a field is open to agents, as the rules and the search see it),
`agentApiPlugins` (the list `useAgentApi` adds, for a server that wants to place or replace one),
`measureOperation` and `operationLimitsRule`.

`useTransactionalMutations` and `useOperationLimits` use only Envelop's hooks (`onExecute`,
`onValidate`) and nothing of Yoga's HTTP layer. `useSchemaSearch` and `useAgentRules` use Yoga's
request hooks.

## Limits

- **GraphQL Yoga 5.24 or 6.** The tests run on 6, which Accounter's server uses.
- **Node only.** Confirmation tokens and the SDL's `ETag` use `node:crypto`. Running on a runtime
  without it needs a port to Web Crypto, which makes token checks asynchronous.
- **`@atomic` sees errors, not `false`.** A mutation that reports failure by returning `false` looks
  like success to it. Fail by throwing or by returning a type listed in `errorTypeNames`.
- **The limits bound an operation's shape, not its cost.** A list field still returns as many rows
  as its resolver allows.
- **Search is lexical** (BM25 over names and descriptions, plus synonyms), not embeddings. It ranks
  by the words in the schema, so descriptions written in the words users ask in matter.
- With `graphql-modules`, a plugin is not handed the operation's injector. Accounter reaches it with
  a small helper (`packages/server/src/agent/operation-injector.ts`) that relies on a
  graphql-modules internal.

## Development

```bash
yarn workspace @accounter/yoga-plugin-agent-api test
yarn workspace @accounter/yoga-plugin-agent-api typecheck
yarn workspace @accounter/yoga-plugin-agent-api build
```

The search tests also run against a large real schema when one is there: this repository's
`schema.graphql` after `yarn generate`, or the file `SCHEMA_SEARCH_TEST_SCHEMA` names.
