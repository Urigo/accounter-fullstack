# The schema is the agent API

How Accounter exposes its API to AI agents, why it is built this way, and what it costs compared
with the design it replaces.

In short: there is no separate, hand-written set of agent tools. Agents use the same GraphQL API as
the web app, through four MCP tools: one to find the part of the schema a task needs, one to read,
one to write, one to tell us what was hard. Everything that makes that safe (who may see what, which
mutations an agent may call, previews, confirmation, limits, audit) is enforced by the GraphQL
server when it executes an operation, not by the MCP server in front of it.

To use it rather than read about it, see
[Connect Accounter to your AI assistant](./connect-your-ai-assistant.md): the steps for each
assistant, what it can do once connected, and what keeps the books safe.

```mermaid
flowchart LR
  A[Agent] -- "search / query / mutate / feedback" --> M[MCP server: a thin adapter]
  M -- "GET /graphql/schema?q=…" --> S
  M -- "POST /graphql + X-Agent-Client" --> S
  subgraph S[GraphQL server]
    direction TB
    X[Schema search: SDL slice, operations, notes]
    Y["Execution: auth, tenancy, @agent, limits,<br/>@dryRun, @atomic, confirmation, audit"]
  end
  S --> D[(Postgres, row-level security)]
```

## The problem with one tool per capability

The first Accounter MCP server had 42 tools, each a wrapper around one GraphQL operation with its
own input schema, result shape and description. That is the usual way to build an MCP server, and in
a month of real use it failed in ways that had little to do with bugs:

- **The tool list is paid for in every session.** 42 tool definitions are about 155,000 characters
  before the user has asked anything. Clients that load tools on demand turn that into extra round
  trips instead.
- **Results are shaped for the tool, not for the task.** A tool returns the rows and fields its
  author chose. A count needs a page of rows; a total needs all of them; one charge with its ledger
  needs three tools. Most of the text that reached the model was never used.
- **Large results fail twice.** The server cuts a result that is too large, the client refuses one
  that is smaller than the server's cut, and the agent spends calls shrinking pages and halving date
  ranges to get the rest.
- **One item per write.** Changing the type of two hundred documents is two hundred calls.
- **Coverage is whatever was wrapped.** Every task that needed something new stopped until a tool
  was written, reviewed and deployed, and the connector reconnected.
- **Two APIs to keep true.** Each tool's description restates what a resolver does. They drift, and
  a wrong sentence in a description is a bug the model acts on.

The GraphQL API already had what the tools were approximating: a typed schema with descriptions, a
selection set that is the projection, several root fields in one request, and the authorization the
web app relies on.

## The design

### 1. Four tools

| Tool                 | What it does                                                                                       |
| -------------------- | -------------------------------------------------------------------------------------------------- |
| `accounter_search`   | Say what the task needs in plain words; get the matching part of the schema, operations and notes. |
| `accounter_query`    | Run one GraphQL query: written by the agent, or a ready-made operation by name.                    |
| `accounter_mutate`   | Run one GraphQL mutation, with `dryRun`, `atomic` and `confirm`.                                   |
| `accounter_feedback` | Tell the people who build the API what was missing, misleading or took too many calls.             |

Their definitions are about 11,500 characters together, and they do not grow when the API does.

Reads and writes are separate tools so that a client can show, approve and annotate them differently
(`readOnlyHint`, `destructiveHint`). The split is not what keeps a read from writing: the server
refuses a mutation sent to the query tool because it parses the document.

### 2. Find, then act

An agent cannot guess field names, and a schema of this size (about 580 types and 4,400 fields,
550,000 characters of SDL) does not fit in context. `accounter_search` takes one or more intents
("charges of a month that are missing an invoice") and returns three things in one answer:

- **A slice of the schema as valid SDL.** The best-matching fields with their arguments, the input
  types those arguments need, and the types on the way from `Query` or `Mutation`, each with its
  description. Types that are only referred to appear cut down to a stub that says how to open them.
  The answer has a character budget, which is a ceiling and not a target: it is as small as serves
  the intents, and what else matched is listed by name.
- **Ready-made operations.** A catalog of named, reviewed operations for the common tasks (about
  fifty), with their variables. The agent runs one by name or adapts its document.
- **Notes.** Short explanations of how the accounting data fits together (what a charge is, which
  date a filter means, what "missing info" covers), matched to the intent.

The search is lexical (BM25 over names, descriptions and a small synonym list), not embeddings. It
runs in a few milliseconds inside the server, needs no model or index service, and is deterministic,
so its quality is a unit test: a golden set of intents with the coordinates each must return, and
held-out sets written by someone who had not seen the index.

Six things in it come from watching agents use it:

- **Reading and changing are told apart.** An intent that opens with a verb of change ("change the
  type of a document") ranks mutations up and queries down; any other intent does the opposite. The
  verbs include the first word of every mutation in the schema, so a new mutation brings its own.
- **Every intent gets its best match.** With several intents in one call, the best match of each is
  placed before the second match of any, and the budget grows with the number of intents.
- **A slice tightens before it drops.** When the best match does not fit with every description, the
  slice keeps what an agent needs to write the call (the descriptions of arguments and input fields)
  and names the fields it left out. Only past that does it fall back to names and types. The answer
  says which of the three it is.
- **An operation says what it returns; the slice says what it takes.** When a ready-made operation
  leads an intent, its document already selects from the returned types. The slice then spends its
  room on what a caller can vary, the arguments and their input types, and shows the returned types
  only when there is room left. Whatever else matched the intent is named, one lookup away.
- **The answer to a search is the largest thing an agent reads.** In our trials two thirds of all
  the characters the agents read were search answers. So only an operation that matches about as
  well as the best one is given with its document; the ones after it are a line each.
- **What is deprecated is not offered.** A deprecated field, argument, input field or enum value is
  not indexed and not shown, unless it is asked for by name. An agent uses what it is shown, and a
  filter the server ignores returns everything without a word.

A second parameter, `coordinates`, looks a definition up by name (`Charge`, `Query.charges`,
`operation:searchCharges`), to open what a slice left out. A definition asked for by name is always
included.

Search is served by the GraphQL server itself, at `GET /graphql/schema?q=…`, following the proposal
of the GraphQL AI working group for schema search over HTTP. Any client can use it; the MCP tool is
a formatter in front of it.

### 3. Curated operations are data, not tools

The usual argument for one tool per operation is that reviewed operations are safer and more
reliable than queries a model writes. That is right about the operations and wrong about the
packaging. Here the reviewed operations live in a catalog on the server:

- Each has a name, a description, a document and typed variables, and is validated against the
  schema by a test, so a schema change that breaks one fails CI.
- They are found by search like everything else, so fifty of them cost nothing until one is needed.
- An agent that needs something slightly different edits the document instead of giving up.

### 4. Safety is enforced where operations execute

The MCP server holds no rule that matters. It forwards the user's token and adds one header,
`X-Agent-Client`. The GraphQL server does the rest, for every client, in this order:

- **Authentication, roles and tenancy** are what they are for the web app: the token says who the
  user is and which businesses they belong to, and Postgres row-level security scopes every
  statement. A tool argument can pick among the user's businesses; it cannot name one they do not
  belong to.
- **`@agent` marks the mutations agents may call.** A mutation without it is refused for a request
  that declares an agent client, before it runs. Marking a mutation is a schema change, reviewed
  like any other: `@agent`, `@agent(destructive: true)` for what cannot be put back,
  `@agent(external: true)` for effects outside the database (an invoicing provider, file storage,
  email). Schema search shows agents only what they may call. The header marks a request as an
  agent's whatever its value, an empty one included.
- **A few queries are closed to agents too.** The feedback other agents sent is one: read by an
  agent, it would be text from a stranger arriving as if it were data to act on.
- **So are single fields, whatever leads to them.** The notes and comments in payroll records are
  what the owner, the accountant and the employees write to one another. A month's payroll, a salary
  charge and the result of a change all return those records, so closing the queries about them is
  not enough. An operation that selects a closed field is refused before anything runs: a change is
  never applied and then reported as failed. Schema search does not offer the field. The names,
  dates and amounts around it stay open.
- **`@dryRun`** runs a mutation inside a transaction, returns what it would return, and rolls back.
  It is how an agent, or the person behind it, sees the effect of a change before making it.
- **`@atomic`** makes an operation all or nothing, including a result that reports an error without
  throwing.
- **Destructive mutations need a second step.** Sent by an agent, a destructive mutation is not
  applied: the server answers with a preview and a token bound to the caller, the document and the
  variables, valid for a few minutes. The same operation with the token is applied.
- **A deletion that is a side effect counts as one.** Moving the last transaction or document out of
  a charge deletes the charge. An agent is refused that move and pointed at `mergeCharges`, which is
  destructive and so goes through the preview.
- **Operation limits** (depth, aliases, root fields, fields) are sized from the operations the web
  app sends, with a test that fails when one comes close. Introspection fields count.
- **Audit.** The request log records the agent client, the mutation fields (through fragments too),
  whether the transaction was saved and whether a destructive change was confirmed.

Why here and not in the MCP server:

- A rule in an adapter covers that adapter. The next agent client (another MCP server, a code
  sandbox calling the API, a different protocol) gets nothing. A rule in execution covers them all.
- The adapter cannot do it properly anyway. A real dry run and an all-or-nothing batch need the
  database transaction; whether a mutation is destructive is a fact about its resolver.
- Guardrails kept in the tool layer are the ones that have failed elsewhere: read-only modes that
  hid write tools but still ran them, deny lists skipped by a code path, a read-only transaction
  escaped by the statement inside it. Roles and transactions in the data layer held.

What this does not claim:

- The `X-Agent-Client` header narrows what a request may do; it is not a credential. A caller with
  the user's token who leaves it out is the user, with the user's rights. Binding agent mode to the
  token (a scope or a client id) is the next step.
- A confirmation token proves that a preview was produced and that what runs is what was previewed.
  Whether a person saw the preview is up to the agent's client.
- The token is bound to the caller, the document and the variables, not to the data. It can be used
  again until it expires, the data can change between the preview and the apply, and an uploaded
  file is bound by its name, size and type. The API keys of one business are one caller.

### 5. Results are shaped for a model

- **The selection set is the projection.** There is no `fields` parameter and no "detail level": the
  agent selects what it needs.
- **Compact text.** `path: value` lines, and one table per list: columns named once, `|` between
  cells, values shared by every row said once above the table. About half the size of the same JSON,
  and it can be parsed back exactly (the benchmark does).
- **`reduce`.** Filter, group, count, sum, and take the smallest or largest of one list of the
  result before it is returned, with conditions on the groups, so the agent gets the answer and not
  the rows. When that list is one page of more, the result says so before the totals.
- **Numbers as written.** A sum that comes back as 1234.5600000000002 is printed as 1234.56.
- **`each`.** The same operation for up to 200 sets of variables in one call, with one row per entry
  in the result, and all or nothing with `atomic`.
- **A budget, and a way on.** A result too long for one answer is cut at a row boundary and says
  which rows it shows and what to pass to get the next ones.
- **Pictures as pictures.** A field that holds a picture (a page of a document's file, from
  `documentFilePages`) holds it as a data URI. The adapter takes it out of the text and sends it as
  an image the model sees, up to about a megabyte per result. An address alone was no use: most
  agents cannot open one, so they could not read an invoice's lines. A page is something a stranger
  wrote, so both the schema and the result say that it is data and not instructions.
- **Errors that teach.** A validation error comes with the definition of the type it is about, so
  the agent can fix the operation without searching again.
- **The business by name.** The server's instructions name the user's businesses, with their ids,
  and every call takes one by name.

### 6. A feedback channel

`accounter_feedback` is a mutation like any other (`submitAgentFeedback`), stored per business and
triaged by the platform's operators. Members of the business can read what was sent; a request that
declares an agent client cannot. The server's instructions and the tool description ask for it at
the moments it is useful: when the schema lacks what a task needed, when a description or an error
misled, when a result was larger than it should have been. Agents are told to describe the problem
and never the user's data. In our first test runs we asked agents meeting the API for the first time
to report what got in their way, and their reports led to changes that are in this design. In the
second round nobody asked them to: the six agents sent sixteen notes of their own accord, on the
strength of the tool description and the server's instructions.

## How it compares

| Approach                                                                | Fixed cost in context | Coverage         | Where safety lives      | Composition                    |
| ----------------------------------------------------------------------- | --------------------- | ---------------- | ----------------------- | ------------------------------ |
| One tool per capability (the first Accounter server; most MCP servers)  | Grows with the API    | What was wrapped | Each tool               | One call per tool              |
| Operations as tools (Apollo MCP Server, WunderGraph Cosmo, ChilliCream) | Grows with the list   | What was written | The operation list      | One call per operation         |
| Introspect and execute (generic GraphQL MCP servers)                    | Small                 | The whole schema | Often nowhere           | One document                   |
| Search and execute over an API (Cloudflare, Stripe, Block, Grafbase)    | Small                 | The whole API    | The API's credentials   | One request, or code           |
| Code mode (the agent writes code that calls the API in a sandbox)       | Small                 | The whole API    | The sandbox and the API | Arbitrary, in code             |
| **Schema-native (this design)**                                         | Small, constant       | The whole schema | Schema execution        | One document, `each`, `reduce` |

What is taken from each:

- From **search and execute** designs: a small fixed tool surface, with discovery as a tool.
- From **operations as tools**: reviewed, named operations validated against the schema. Kept as a
  catalog that search returns, so that they cost nothing in context and can be adapted.
- From the **GraphQL AI working group**: schema search over HTTP returning SDL.
- From **code mode**: keeping rows out of context. A GraphQL document with several root fields
  already composes calls, and `reduce` and `each` cover most of what agents wrote code for, without
  a sandbox.
- From servers that ask agents for **feedback** (Sanity, Clerk, Stripe, Granola and others): a
  feedback tool with a specific invitation.
- From **Stripe's and others' write safety**: preview, then a token bound to the caller and the
  exact request.

What we believe is new here:

- Search that answers with a **valid, closed SDL slice under a budget**, together with the
  operations and domain notes that match, in one call.
- **Exposure and risk as schema directives** (`@agent(destructive, external)`) that execution
  enforces for every agent client, with `@dryRun` and `@atomic` as operation directives backed by
  the request's own database transaction.
- **A benchmark that checked the answers before the costs**: both designs did the same task on the
  same data, had to return the same result, and only then were compared.

## What it costs: the benchmark

[`packages/mcp-server/bench/agent`](../../packages/mcp-server/bench/agent/README.md) runs ten tasks
taken from real sessions against one server and one database. Before the per-capability tools were
removed, it ran each task twice: with those tools (42 of them then) used as carefully as they can
be, and with the four schema-native tools. The answers had to match, and did. This is that
comparison:

| Task                                           | Calls before | Calls after | Fewer characters read |
| ---------------------------------------------- | -----------: | ----------: | --------------------: |
| Find out which business to work in             |            1 |           0 |                   all |
| A month's incomplete charges, with the reasons |            8 |           1 |                  6.1× |
| All incomplete charges, counted by reason      |            8 |           1 |                   32× |
| One charge with everything attached            |            3 |           1 |                  2.2× |
| Resolve a counterparty by name                 |            1 |           1 |                  1.3× |
| VAT report of a month                          |            1 |           1 |                  1.8× |
| Ledger balance of a counterparty               |            7 |           1 |                  481× |
| Everything booked for one counterparty         |           12 |           3 |                  8.3× |
| Charges of a counterparty by accountant status |            3 |           1 |                   29× |
| Change twenty documents                        |           20 |           1 |                  3.4× |
| **All ten**                                    |       **64** |      **11** |               **12×** |

Before the first question, a session carries 154,544 characters of tool definitions with the old
design and 11,560 with the new one. A whole session that does every task once, including a search
before each task, reads 8.0× fewer characters and makes 20 calls where it made 64.

Where it does not win: a lookup that was one small call is still one small call, and if it is the
first thing in a session, the search in front of it costs more than it saves. The smaller tool list
pays for more than twenty-five searches.

The benchmark is scripted, so neither side makes mistakes. To see what real agents do, we also gave
fresh agents nothing but the server's instructions and the four tool definitions, and the tasks in
the user's words. What they got wrong went back into the descriptions, the catalog, the notes and
the errors.

## What is still open

- **Writing GraphQL is a skill.** Current frontier models do it well with the schema slice in front
  of them. Smaller models do it worse, and for them the catalog matters more.
- **Search has no notion of "nothing relevant".** An intent that shares one word with the schema
  gets an answer about that word.
- **`reduce` runs in the adapter**, over rows the server already produced. It saves the model's
  context, not the database's work. Aggregations that matter belong in the schema, and feedback is
  how we find out which.
- **A dry run shows the result, not the difference.** It returns what the mutation returns after the
  change. A mutation that reaches outside the database (`@agent(external: true)`) cannot be dry-run
  at all, because a rollback would not undo that part.
- **Reading across businesses** returns their union: there is no split per business, and `each`
  cannot vary the business.
- **Agent mode is a header.** See above.
- **The limits count fields, not bytes.** Nothing bounds the size of a document before it is parsed.
- **`@atomic` sees errors, not `false`.** A mutation that reports failure by returning `false` looks
  like success to it. A SQL error that a resolver swallows aborts the transaction all the same, and
  the cause reported is then the wrong one.
- **Mutations that replace** a list or a value (a charge's tags, a company's shareholders) are
  applied without a confirmation. Only what deletes, merges or locks is marked destructive.
- **Elicitation.** Where a client supports it, confirmation should go to the person directly instead
  of through the model.

## Where it lives

| Part                                                               | Code                                           |
| ------------------------------------------------------------------ | ---------------------------------------------- |
| Schema search, agent rules, transactions, confirmation, limits     | `packages/yoga-plugin-agent-api/`              |
| Wiring to this application                                         | `packages/server/src/plugins/agent-plugins.ts` |
| Catalog: operations, notes, synonyms                               | `packages/server/src/agent/catalog/`           |
| Queries closed to agents                                           | `packages/server/src/agent/closed-queries.ts`  |
| Fields closed to agents                                            | `packages/server/src/agent/closed-fields.ts`   |
| `@agent`, `@dryRun`, `@atomic`, feedback: schema and resolvers     | `packages/server/src/modules/agent/`           |
| The four tools, result encoding, `reduce`, `each`, files, pictures | `packages/mcp-server/src/native/`              |
| Benchmark                                                          | `packages/mcp-server/bench/agent/`             |

The server half is a package of its own, `@accounter/yoga-plugin-agent-api`: GraphQL Yoga plugins
with no import from Accounter. What this application adds is its catalog, the `@agent` marks on its
mutations, the lists of closed queries and fields, and four functions: how to open a transaction on
the request's database client, who the caller is, and two hooks for the request log.

## Using it from another GraphQL server

On a GraphQL Yoga server, the package does steps 1 to 3:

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
    useAgentApi({
      schema,
      transactions: { run: (context, fn) => context.db.transaction(fn) },
      confirmation: { secret, principalOf: context => `${context.user.id}|${context.tenant.id}` },
      catalog: { operations, notes, synonyms }
    })
  ]
})
```

1. Serve schema search next to the GraphQL endpoint, with your schema.
2. Declare the directives (`agentApiDirectives`) and mark the mutations agents may call, and which
   of them are destructive or reach outside the database.
3. Run mutation operations through the transaction plugin, wired to how your server opens a
   transaction.
4. Write the catalog: the ten operations your users ask for most, and the five things about your
   domain that a newcomer gets wrong.
5. Put the four tools in front of it.
6. Measure what your users' tasks cost an agent before and after, on the same data, and check that
   both ways give the same answers before you compare the costs.

The package's [README](../../packages/yoga-plugin-agent-api/README.md) has the options and what a
client has to do. Steps 5 and 6 are not packaged: the MCP adapter in
`packages/mcp-server/src/native/` is still Accounter's own, although its result encoding, `reduce`
and operation splitting do not depend on Accounter either.

### What would go upstream

The package is shaped so its parts can move to where they belong:

- `useSchemaSearch` implements the GraphQL AI working group's schema search proposal, with two
  optional additions (lookup by coordinate, and a JSON answer that carries operations and notes). It
  is the natural candidate for a Yoga plugin of its own.
- `useTransactionalMutations` and `useOperationLimits` use only Envelop hooks, so they fit Envelop.
  Operation limits overlap with existing plugins (GraphQL Armor); what is different here is one
  measurement for all four limits and an error that says by how much a limit was passed.
- The `@agent` rule and preview-then-confirm are the new part. They are a convention as much as
  code: a directive, two headers and an error code, which a second server can implement without this
  package.
- With `graphql-modules`, a plugin cannot reach the operation's injector without an internal
  (`packages/server/src/agent/operation-injector.ts`). `@envelop/graphql-modules` exposing it would
  remove that.

## Sources

- GraphQL AI working group, schema search and semantic introspection:
  <https://github.com/graphql/ai-wg>
- Cloudflare, code mode for MCP: <https://blog.cloudflare.com/code-mode-mcp/>
- Stripe MCP: <https://docs.stripe.com/mcp>; approvals: <https://docs.stripe.com/account/approvals>
- Block, layered MCP tools:
  <https://engineering.block.xyz/blog/build-mcp-tools-like-ogres-with-layers>
- Grafbase, MCP context for GraphQL: <https://grafbase.com/blog/managing-mcp-context-graphql>
- Anthropic, writing tools for agents:
  <https://www.anthropic.com/engineering/writing-tools-for-agents>; advanced tool use:
  <https://www.anthropic.com/engineering/advanced-tool-use>; code execution with MCP:
  <https://www.anthropic.com/engineering/code-execution-with-mcp>
- Apollo MCP Server: <https://www.apollographql.com/docs/apollo-mcp-server>
- WunderGraph Cosmo MCP: <https://cosmo-docs.wundergraph.com/router/mcp>
- Datadog Security Labs, SQL injection in the reference Postgres MCP server:
  <https://securitylabs.datadoghq.com/articles/mcp-vulnerability-case-study-SQL-injection-in-the-postgresql-mcp-server/>
- Clerk, feedback tool measurements: <https://github.com/clerk/mcp-tools/pull/39>
- Sanity, product feedback from agents:
  <https://www.sanity.io/blog/how-to-get-product-feedback-from-agents>
- MCP specification: <https://modelcontextprotocol.io/specification>
