# A public "try the demo" door: proposal

**Status**: proposal. Step 1 of the recommendation, the read-only role, is built (see "Step 1 as
built"). Nothing else described here is.  
**Written**: 2026-12-24. Section 3 was updated when signing in moved from Auth0 into Accounter.

The landing page now shows pictures of the app holding the books of an invented company. This
document asks what it would take to let a visitor open that company themselves, without an
invitation and without being able to change anything, on a deployed service. It lists the options
for each part, what each costs, one recommendation, and the decisions that are the owner's.

## What exists today

Facts the design has to start from, as the code stands at the time of writing.

**The demo company.** `packages/server/src/demo-fixtures/company` generates a year of invented books
(see "The demo company" in `packages/server/docs/demo-staging-guide.md`). `yarn seed:staging-demo`
loads it. Its dates are fixed: the books end on 16 December 2026.

**The seed resets a whole database.** It starts with `TRUNCATE ... CASCADE` over the domain tables
(`DEMO_SEED_TABLES` in `scripts/demo-seed-guard.ts`), which ignores row-level security and removes
every tenant's rows. Its guard refuses a database whose name looks like production. It cannot reset
a single tenant.

**The seed writes no ledger.** The server writes a charge's ledger the first time the charge is
opened (`ledger(generateIfMissing: true)`, a query that writes). `generateDemoLedger()` asks a
running server to do it for every charge, as an owner.

**Signing in.** People sign in with Google, a passkey or an emailed link, and the server keeps a
session for them ([how](../architecture/authentication.md)). Programs bring an API key, or an access
token that a person made. A person becomes a member of a business through an invitation that an
owner creates. API keys carry the `scraper` or `gmail_listener` role only. Dev auth (`X-Dev-Auth`)
is for local development: it makes the caller whichever user the header names, so a demo must not be
built on it.

**Roles.** `business_owner`, `accountant`, `employee`, `scraper`, `gmail_listener`. A role is
checked by a directive on each schema field (`@requiresAuth`, `@requiresRole`, `@requiresAnyRole`),
and almost every mutation names the owner or the accountant. None of the five is meant for a
visitor: the demo needs a role that may read and may not write.

**Reads that write or call out.** A read-only role has to account for the queries that do more than
read:

| Query                                                | What it does besides reading                              |
| ---------------------------------------------------- | --------------------------------------------------------- |
| `ledger(generateIfMissing: true)`                    | Writes the charge's ledger records                        |
| `pcnFile`, `pcnByDate`                               | Inserts the VAT report record when it is missing          |
| Exchange rates of a crypto currency with no rate yet | Fetches it from a price service and stores it             |
| Validating the ledger of a salary charge             | Attaches the month's payroll when it matches the payments |
| `myPayroll` of an invited employee                   | Links their worker record to their login                  |
| Green Invoice fields of a document or a business     | Call Green Invoice                                        |
| The business page's company lookup                   | Calls the Israeli Corporations Registry                   |

**Agents.** The MCP server forwards the user's own token, so the same roles apply. On top of them a
mutation is closed to an agent until its field is marked `@agent`, and the MCP server limits each
user to 60 calls a minute.

**Limits.** Every operation is held to a depth of 16, 30 aliases, 20 root fields and 1,500 fields,
and a statement may run for 120 seconds. These are sized for signed-in members; a public door needs
limits of its own (section 5).

**Isolation.** Tenants are kept apart by row-level security on `owner_id`: the policies decide by
the business a request is for. Roles are checked above the database, in the schema.

## The decisions, one at a time

### 1. Where the demo lives

- **A. A demo tenant inside the production service.** No new hosting, and one address. But every
  mistake in the read-only rule is a mistake next to customers' books; it needs a new reset that
  deletes one tenant's rows in the production database; and demo traffic shares the customers'
  server, connection pool and database.
- **B. A demo deployment of its own** (server, client, database). A mistake reaches invented data
  only. The existing seed is the reset. Integrations are simply not configured, so nothing can be
  issued, uploaded or paid for. It costs another server and a small Postgres to pay for and keep
  deployed, and a second address.
- **C. Staging doubles as the demo.** It exists already and is seeded on every deploy. But staging
  runs unreleased code, is reset whenever someone deploys, and testers write to it: a visitor would
  meet half-finished features, and a tester would meet a visitor's limits.

**Recommended: B.** The read-only rule below is new code in the part of the server that decides who
may do what. Its first version should not be able to hurt a customer.

### 2. Read-only, and where writes are refused

One layer is not enough for a public door: roles are declared field by field, and some queries
write. The proposal is a new role, `demo_viewer`, refused in two places and kept away from a third.

**a. At the schema: refuse every mutation in one place.** A plugin that runs before execution and
refuses any operation of type `mutation` from a `demo_viewer`, with its own error code. The agent
rule (`useAgentRules` in `packages/yoga-plugin-agent-api`) is the same shape and can be the model.
One rule instead of 240 edits, and a new mutation is refused without anyone remembering to mark it.
For reading, the directive check treats `demo_viewer` as it treats `accountant`, on `Query` and type
fields only. A test walks the schema and asserts that every mutation field is refused; another runs
the client's own documents as the viewer.

Cost: small. The risk is in the reading half: letting the viewer read what an accountant reads means
the viewer sees everything in the tenant, which is the point of a demo and a reason to keep the
tenant invented.

**b. At the database: a read-only transaction.** `TenantAwareDBClient` already does this for access
tokens and assistants that may only read: it opens their queries' transaction as `READ ONLY`, so
Postgres refuses any write the first layer missed. The queries in the table above cope with it
(`isReadOnlyAccess`): they answer without storing anything, and `generateIfMissing` is refused. A
`demo_viewer` needs the same, decided by its role, except that `generateIfMissing` has to be ignored
instead of refused: the app sends it with every charge it opens. The reset generates the ledger
beforehand.

Cost: small. It does not cover the few writes that bypass this client, such as bookkeeping done
while authenticating. In option A a stronger form would be wanted: a separate database role with
`SELECT` only and its own pool.

**c. Outside the database: nothing to call.** In a deployment of its own, the demo has no Green
Invoice key, no Anthropic key, no file storage, no scraper and no email gateway. The code paths that
would call them fail closed. In option A each of those calls would need its own role check,
including the ones reached from a query.

**d. Agents.** The mutation rule in (a) is keyed on the role, not on the agent header, so it covers
an assistant connected with a viewer's credentials. The simplest first version runs no MCP server
beside the demo at all. A read-only assistant over the demo books would be a good showcase later,
and nothing here prevents it.

**e. The client.** The server is what enforces. The client adds a banner that says this is a demo
company with invented books and that nothing can be changed, turns a refusal into one plain
sentence, and offers "Request access" from inside the app. Hiding every write control is a much
larger job and can follow use: start with the banner and the refusal.

### 3. How a visitor gets in without an invitation

- **1. A shared account.** No code. But Accounter has no passwords, so it would mean publishing the
  way into a mailbox. Rejected.
- **2. A demo session the server opens.** The demo server opens a short session for one seeded
  `demo_viewer` user, without a sign-in. The visitor needs no account, and the session ends on its
  own. The user is an ordinary member and the session an ordinary session, so the rest of the server
  sees nothing new. The cost is a way in that asks for nothing, in the most sensitive code of the
  server: it must be impossible to switch on by accident.
- **3. An API key for the viewer role, shipped in the demo's client build.** It reuses a credential
  the server already verifies. But an API key is not a user, so screens that ask who is signed in
  need work, and the key is public by design, so visitors cannot be told apart.
- **4. Dev auth on the demo server.** It is a local development tool, and it grants whichever user
  the header names, the owner included. Rejected.

**Recommended: 2.** Guard it the way the seed is guarded: the server refuses to start in demo mode
unless its database's name passes the demo-name check, the session can only ever be that of the one
seeded viewer, and it lives for an hour or two. The client gets a `/demo` address that asks for a
session and opens All Charges; the landing page gets a "Try the demo" link next to "Request access".

Cost: small to medium. The server keeps sessions already, and the client only has to ask for one.

### 4. Resetting the demo

If nothing can be written, the books do not drift, and a reset on each deploy (what staging does
today) is enough to begin with. A nightly reset earns its place for two other reasons: it erases
whatever got through if a rule turns out to have a gap, and it is where the books can be moved
forward so that "the VAT report is due in 7 days" stays true after December 2026.

- **On each deploy only** (the seed in the build command, as staging does). Nothing new. Not
  nightly, and the dates age.
- **The server's own daily schedule** (`scheduleDailyAtUtc`), in demo mode only. No new
  infrastructure, and it can generate the ledger in-process. But the server truncates its own
  database while it serves, so the routine has to hold visitors off for the minute it takes.
- **A scheduled job outside the server** (a cron job at the host, or a scheduled GitHub workflow).
  It runs the seed command as it is and keeps the server simple. But it holds the demo database's
  credentials, has to set the seed's opt-in variables in its command (a person's decision to make),
  and needs a way to generate the ledger without being an owner.

Either way the reset has three steps the seed does not do today: generate the ledger of every charge
(the viewer cannot), check the result (`yarn validate:demo`), and, if the dates are to move, build
the company as of today. The last one is real work: `buildDemoCompany` takes its year from
constants, and the payroll rules, the VAT rate and the invented exchange rates are per year. The
screenshots must keep their fixed date either way.

In option A none of this applies: a reset there would be new code that deletes one tenant's rows
from the production database.

### 5. Abuse limits

A door with no invitation will be found by crawlers, by scripts in a loop, and by someone curious
about what a year of joined reports costs to compute. The demo needs limits of its own, in front of
the server and inside it.

| Limit                                                                                                       | Stops                                              | Cost                                                                                              |
| ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **A deployment of its own, on a small instance with a spending cap**                                        | The demo hurting customers, whatever happens to it | Decided in 1.                                                                                     |
| **A rate limit at the edge**, per address, on `/graphql` and on the session door                            | Loops and floods before they reach the server      | A proxy in front of the demo host. Configuration outside the repository.                          |
| **A rate limit in the server**, per session and per address (the MCP server's in-memory limiter is a model) | The same, when there is no edge or it is bypassed  | Small. Needs the visitor's real address from the host's proxy header. Counts are lost on restart. |
| **Tighter settings in demo mode**: a statement timeout of seconds, a body limit of a megabyte, a small pool | One visitor's heavy query holding the database     | Small: they are settings already.                                                                 |
| **Only the client's own operations** (an allowlist of the documents the client ships)                       | Hand-written expensive queries                     | Medium to large. The strongest of these, and the one to leave for later.                          |
| **Short sessions, and a cap on sessions issued per address**                                                | Hoarding and sharing tokens                        | Part of 3.                                                                                        |
| **A switch that closes the door** and shows "the demo is resting"                                           | Everything else, while someone looks               | Small.                                                                                            |

## Recommendation

Build the demo as a small deployment of its own, enter it through a session its server issues for
one seeded read-only user, and refuse writes twice: every mutation at the schema, and every write at
the database. In order:

1. **The read-only role** (2a, 2b), with the tests that walk the schema. It is useful on its own: it
   is also what an auditor or an investor would need. Built: see "Step 1 as built".
2. **The demo deployment** (1B): server, client and a database with `demo` in its name, with no
   integration keys and no MCP server, seeded on each deploy with the ledger generated.
3. **The door** (3, option 2) and the client's banner, behind a demo-mode setting the server refuses
   to honour on any other database.
4. **Limits** (5): the tighter settings and the in-server limit first, an edge limit when the
   address is public, the switch from the start.
5. **The link on the landing page**, once 1 to 4 have run privately for a while.
6. **Later**: a nightly reset with moving dates, the operation allowlist, a read-only assistant.

Until then, the pictures on the landing page are the demo that cannot be abused.

## Step 1 as built

The role `demo_viewer` exists, and the server enforces it in the two places of section 2. Nothing
signs anyone in with it: a membership with this role is written by a seed or a test, and the
application refuses to grant it (an invitation, a change of a member's role, an API key, the
bootstrap of a new tenant, and an invitation row that already carries it).

How it is enforced:

- **Every mutation is refused in one place**, before execution, with the error code
  `READ_ONLY_ROLE`: the plugin `useReadOnlyRoles`. No resolver runs, no variable is read and no
  transaction is opened. A new mutation needs nothing.
- **Reads.** The auth directives check the member as an accountant on `Query` and type fields, and
  as itself on `Mutation` fields.
- **The database.** `TenantAwareDBClient` opens the member's transactions `READ ONLY`, as it does
  for credentials that only read. Postgres refuses whatever writes (a statement, a row lock, a
  function that writes), and the caller gets `READ_ONLY_ROLE`.
- **Reads that store skip that step for the member**, and do not run into the refusal, which would
  roll back the request's read transaction. `isReadOnlyAccess` answers for the role and for the
  credentials alike, so a query that asks it covers both. `ledger(generateIfMissing: true)` answers
  the stored records, `pcnFile` and `pcnByDate` return the generated file without saving it, and a
  crypto rate that is not stored is reported as missing.
- **One predicate.** `packages/server/src/shared/helpers/read-only-role.ts` is the only place that
  names the role. Do not compare a role with it elsewhere, and do not add it to a list of roles.
- **Tests.** One walks the schema and sends every `Mutation` field as the member. One runs every
  query document of the web client as the member, against a tenant the test creates, and fails if
  the database had to refuse a write. One writes inside the member's transaction and expects the
  refusal.

What the code asked for beyond sections 2a and 2b:

- **Role checks written in code.** The directives are not the only place a role is checked: the
  report-owner helper (the annual reports, tax incentives, Form 901a, the annual audit, the
  spreadsheet downloads, the members of a discussion), payroll and the discussion counts compare
  roles themselves. Where such a check gates a read, the member now passes as an accountant; where
  it gates a write (approving or commenting on a payroll run, attaching a run to a charge), it does
  not.
- **Two more reads that store.** A security's end-of-day price that is not stored is fetched and
  stored on a read, and a first `myPayroll` links the worker a member was invited as. The member's
  read does neither. The ledger of a salary charge with no salary records shows the payroll that
  would be attached to it, as it does for an accountant, and attaches nothing.
- **The new tenant's owner role is free text** (`bootstrapNewClient`), so the refusal to grant the
  role is in the providers that write a membership or an invitation, not only in the list of roles
  an invitation accepts.

What step 1 does not cover:

- Writes that bypass `TenantAwareDBClient`. Reachable without a mutation: storing fetched end-of-day
  prices (kept from the member by a role check, not by the database), and the sign-in's own records:
  a session's or a token's last use, signing in and out, and connecting an AI assistant. Those
  belong to the person and not to a business's books, and an assistant connected this way acts with
  the same role.
- Calls to outside services from a query: the last three rows of the table in "What exists today",
  as far as an accountant can reach them (`listBusinessUsers` is the owner's). Section 2c is the
  answer to those, and it is step 2.
- Row-level security is unchanged: the member sees its tenant as an accountant does.
- The role is the one of the membership a request acts in, as for the directives. A user who is a
  read-only member of one business and an accountant of another is read-only while acting in the
  first.
- Anything about the visitor: no door, no session, no banner, no limits.

## What the owner has to decide

- **Whether a read-only tour is the goal.** A visitor who cannot change anything cannot try matching
  a document or running payroll. The alternative, a private writable copy for each visitor, is a
  different and much larger project.
- **Where it lives, and what it may cost each month**: a deployment of its own is recommended. Its
  address.
- **Whether the server may open a session for someone who has not signed in** (the demo session).
- **Whether the demo's read-only role is a new role**, or a change to an existing one.
- **The reset**: on each deploy or nightly, by which mechanism, and who puts the seed's opt-in
  variables in that job's command.
- **Fixed or moving dates.** Fixed is free and ages after December 2026. Moving is real work.
- **What the demo database holds.** The seed still loads the three older use-case scenarios beside
  the company; a visitor would see them as stray charges. And the company's names exist in English
  and in Hebrew, but a database holds one wording (`--he`): one language, or a tenant for each.
- **Abuse**: whether a proxy goes in front of the demo host, the numbers for the limits, and who may
  close the door.
- **Agents**: no assistant access to the demo at first, or a read-only one as a showcase.
- **What it says**: the banner's words in both languages, and whether demo visits are measured.
