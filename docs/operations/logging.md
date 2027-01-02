# Server Logging

The server writes one JSON object per line, every level to stdout:
`{"msg": …, "level": …, "time": …, …fields}`. `msg` is a stable identifier to filter on. Values are
in fields, never spliced into `msg`. `time` is ISO 8601.

`SERVER_LOG_LEVEL` (`debug` | `info` | `warn` | `error` | `silent`, default `info`) sets the minimum
level for the server's own records, Yoga and Hive (Hive forwards its logs to Yoga's logger).
`DEBUG=1` has no effect. `fatal` (the process is going down) is always written, even at `silent`.

`SERVER_LOG_LEVEL_OVERRIDES` sets a level per `module` (see [Origin tags](#origin-tags)), over
`SERVER_LOG_LEVEL`: `deel=debug,db=warn`. A malformed pair or an unknown level fails startup; a
module that matches nothing (not a `src/modules` directory, a top-level `src` directory or file, or
a `LOG_SCOPES` scope) logs `log-level-override-unknown-module` at startup and is otherwise ignored.
Yoga's and Hive's lines follow `SERVER_LOG_LEVEL` only.

## Origin tags

Every line says where it came from:

| Field       | Value                                                                                                                                                                                                                           |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `module`    | `src/modules/<dir>/…` → `<dir>` (`charges`, `deel`, `app-providers`); any other nested file → its top-level directory (`plugins`, `observability`, `jobs`, …); `src/index.ts` → `startup`. Same in `dist`, which mirrors `src`. |
| `component` | The file name without its extension (`tenant-db-client`, `charges.resolver`).                                                                                                                                                   |
| `service`   | `accounter-server`.                                                                                                                                                                                                             |
| `env`       | `OTEL_DEPLOYMENT_ENV`, else `NODE_ENV`, else `development`.                                                                                                                                                                     |
| `release`   | `RELEASE` (e.g. the deployed git sha or tag), else `RENDER_GIT_COMMIT` (set by Render on every deploy); omitted when neither is set.                                                                                            |

`module` / `component` come from `getLogger(import.meta.url)` (see below). Infra scopes that cut
across files replace the derived module with a `LOG_SCOPES` constant:
`getLogger(import.meta.url, { module: LOG_SCOPES.db })` for the DB client, pool monitor and pool
errors, `shutdown` for process shutdown in `index.ts`, `jobs` for the scheduled jobs (invitation
cleanup, price-index sync); `service` / `env` / `release` are set once at startup. A module's
directory name **is** its log module: a test walks `src/modules` to keep it that way. Lines still
written with `console.*`, and Yoga's own lines (`source: "yoga"`), carry no `module` / `component`
yet.

Levels: `fatal` the process is going down · `error` a server fault someone should look at · `warn`
handled, degraded, or the user's data needs fixing · `info` lifecycle and one line per operation ·
`debug` detail.

## Per-operation lines

Every GraphQL operation writes exactly one `graphql-operation` line when it ends:

```json
{
  "msg": "graphql-operation",
  "level": "info",
  "operationName": "ChargesScreen",
  "operationType": "query",
  "durationMs": 184,
  "errorCount": 0,
  "errorCodes": [],
  "aborted": false,
  "userId": "…",
  "businessId": "…",
  "requestId": "…",
  "correlationId": null
}
```

- An operation rejected before execution (parse or validation errors, or a failure while building
  the context) gets a line too, with its error codes.
- A streamed (`@defer`) operation is logged when the stream ends, so `durationMs` covers all of it.
- `aborted` means the caller hung up before the response was sent. The operation may still have run
  to completion.
- `userId` and `businessId` are internal IDs, set once authentication resolves. `businessId` is the
  business the operation ran as. Neither is ever an email or a token.

Each distinct error an execution returned gets one `graphql-error` line, written before Yoga masks
it:

```json
{
  "msg": "graphql-error",
  "level": "error",
  "operationName": "VatReport",
  "message": "Amount missing for invoice ID=…",
  "code": "INTERNAL_SERVER_ERROR",
  "path": "vatReport.income",
  "error": { "name": "Error", "message": "…", "stack": "at … | at …", "cause": { … } },
  "requestId": "…"
}
```

- `level` is `error` for an unexpected error and `warn` for an expected one (`FORBIDDEN`,
  `NOT_FOUND`, …). Unexpected means Yoga masks it (the client sees `Unexpected error.`) or it was
  thrown on purpose with `code: 'INTERNAL_SERVER_ERROR'` (`isUnexpectedGraphQLError` in
  `observability/graphql-errors.ts`, the one predicate an alert must use too). Only an unexpected
  error carries `error`, with the stack and `cause` chain.
- Errors with the same code and message are logged once per operation, with `count` and the first
  few `paths`. A rejected token failing every guarded field is one line.
- Yoga's own log of the errors it masks is skipped for these, so each error is logged once.
- An error whose cause a lower boundary already logged in full (`green-invoice-call-failed`) gets
  `detailLogged: true` and no `error`: the line still ties it to the operation and request.
- Errors are grouped across the whole operation, `@defer` chunks included, and written when it ends.

## Request IDs

`requestId` ties a request's lines together: `graphql-operation`, `graphql-error`, the DB lines
(`db-leaked-connection-reclaimed`, `db-checked-out-client-error`, …) and
`green-invoice-call-failed`. It is the OpenTelemetry trace ID when there is one (so it pivots to the
trace, and a client can't override it), else the `X-Request-Id` header, else a random UUID.

`correlationId` on the `graphql-operation` line is the inbound `X-Correlation-Id`, or `null`. It is
not a request ID: the MCP server sends the same one on every upstream call of a tool run, retries
included, so it groups those requests while `requestId` still tells them apart.

An inbound id is used only if it matches `^[A-Za-z0-9._:-]{8,64}$`; otherwise the request id is
minted and `correlationId` is `null` (the OTel span attribute follows the same rule). That keeps
arbitrary text off every line of a request. It bounds only length and characters: it doesn't make an
inbound id unique (a client can send the same one on several requests) or prove where it came from.

## Request context

Every line written while handling a request carries that request's ids, wherever it is written (a
resolver, a provider, a free helper, a DataLoader batch), with no call-site changes:

| Field           | From                                                       |
| --------------- | ---------------------------------------------------------- |
| `requestId`     | always (see above)                                         |
| `correlationId` | a valid inbound `X-Correlation-Id`                         |
| `operationName` | the operation's name, once known                           |
| `userId`        | the authenticated caller, once auth has resolved           |
| `businessId`    | the business the operation runs as, once auth has resolved |

A field that isn't known yet is left off the line (unlike `graphql-operation`, which writes `null`).

How: `index.ts` runs each HTTP request in its own `AsyncLocalStorage` store (`withLogContext`,
`observability/log-context.ts`); `requestLogPlugin` attaches the operation's state to it, and the
logger's context provider reads it. A field the call site passes still wins.

- The context follows the request through `await`s and into `@defer`red fields after the first
  payload (covered by `log-context.test.ts`).
- Lines outside a request (startup, jobs, the pool monitor) carry none of these.
- A long-lived emitter's events run in the context of whichever request created it, so a handler of
  one must not inherit it: wrap it in `withoutLogContext` (the pool's idle-client `'error'`), or
  bind it to the right request with `AsyncLocalStorage.bind` (a checked-out client's `'error'`).
- A server built on `yoga.fetch()` (tests) has no store, so its lines carry only what the call site
  passes.

## Who came in

These lines say who came in and who was refused:

| `msg`                                | Meaning                                                                                                                                                                                                                                                                                                     |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `access-event`                       | Someone signed in or out, downloaded the backup of a business, or who may come in changed: a member, an invitation, a key, a token, a connected app, a way to sign in. `action`, `entityId`, `userId` and `businessId` are those of the entry in the audit trail (`audit_logs`), which has the details too. |
| `second-step-asked`                  | Someone proved a login, and the account also takes a second step. `userId` says whose it is. `isSetUp` is `false` when they have none yet and have to set one up. An `access-event` follows once they are signed in.                                                                                        |
| `sign-in-refused`                    | A sign-in, or a change to how someone signs in, was refused: `code` says why. `userId` is there when the browser was signed in, and when a code was wrong.                                                                                                                                                  |
| `credentials-refused`                | A request came with a session, token or key that opens nothing: unknown, expired or revoked. `authType` says which kind. `unknown` is a token that Accounter did not give out, and `mcp` can be an assistant's that did not come through the MCP server.                                                    |
| `oauth-request-refused`              | An assistant was refused, with the `route`, the `code` and the `reason`.                                                                                                                                                                                                                                    |
| `backup-refused`                     | Someone who is signed in asked for the backup of a business that they are neither an owner nor an accountant of.                                                                                                                                                                                            |
| `file-opened`, `file-link-made`      | Someone opened the file of a document or a receipt, or a picture of one of its pages, or asked for a link to it. `userId` of a file that was opened with a link (`via` is `link`) says for whom the link was made.                                                                                          |
| `file-refused`                       | Someone who is signed in asked for a file that does not exist, or that they may not open.                                                                                                                                                                                                                   |
| `file-uploaded`                      | A program sent a new file, at an address that was made for it (`createDocumentUploadTarget`). `userId` says for whom.                                                                                                                                                                                       |
| `business-scope-outside-memberships` | Someone who is signed in asked for a business they do not belong to.                                                                                                                                                                                                                                        |

Together with the `graphql-operation` lines, which name the caller of every request and the errors
it got, they are a record of who used Accounter, when and for what. Whoever can change the database
can change `audit_logs`, but not a log that is kept somewhere else.

- They are written at `info`, so a higher `SERVER_LOG_LEVEL` leaves them out.
- `ipAddress` says where it came from. It is `null` when a member, an invitation or an API key
  changed, as in the entry. An address is personal data: keep these lines where few people can read
  them, and only for as long as you have to.
- An `access-event` is written when its entry is stored. If the rest of the change fails after that,
  the entry is undone and the line stays.
- Entries about the books, such as a ledger lock, are only in `audit_logs`.

## Safety

Every record goes through the same checks, whatever the call site passed:

- A field whose key names a credential (`authorization`, `cookie`, `set-cookie`, `x-api-key`,
  `x-gateway-cp-token`, `x-dev-auth`, `x-business-scope`, `connectionString`, and any key ending in
  `token`, `secret`, `password` or `apiKey`) is written as `[REDACTED]`, at any depth.
- Every string is scrubbed of JWTs, `Bearer`/`Basic` credentials, Slack webhook URLs and email
  addresses (`[jwt]`, `Bearer [redacted]`, `[slack-webhook]`, `[email]`), and capped at 2000
  characters.
- Errors keep an allowlist: name, message (capped at 500 characters), code, path, 8 stack frames and
  the `cause` chain. A `GraphQLError`'s `extensions` never get past `code`; a thrown plain object
  keeps only its name, message, code and status.
- Green Invoice's own `upstreamMessage` can echo the client's data, so digit runs (tax ids, phone
  numbers) are masked as `[number]` too, and it is capped at 200 characters, in the log line and in
  the message thrown to the user.

## Other records

| `msg`                                                | Level        | Meaning                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `db-pool-heartbeat`                                  | info / error | Pool health. Every `POSTGRES_MONITOR_INTERVAL_MS` (30s by default) while the pool is busy, every 5 minutes while idle, and once when it turns idle again. See [the DB pool runbook](./db-connection-pool.md).                                                                                                                                                              |
| `db-leaked-connection-reclaimed`                     | error        | The watchdog reclaimed a request-scoped connection nothing disposed.                                                                                                                                                                                                                                                                                                       |
| `db-checked-out-client-error`                        | error        | A checked-out connection failed (e.g. Postgres killed an idle-in-transaction session).                                                                                                                                                                                                                                                                                     |
| `db-client-outside-live-request`                     | warn         | Work outlived its request and built a DB client; it runs in autoRelease mode.                                                                                                                                                                                                                                                                                              |
| `db-pool-read-retry` / `db-tenant-transaction-retry` | warn         | Email ingestion retried a read or a tenant transaction on a fresh connection after a connection-level failure.                                                                                                                                                                                                                                                             |
| `green-invoice-call-failed`                          | error        | A Green Invoice call failed: `greenInvoiceCall` (the SDK call), upstream `status`, Green Invoice's own `upstreamCode` / `upstreamMessage`, and the GraphQL `operationName` / `requestId`.                                                                                                                                                                                  |
| `document-issue-unconfirmed`                         | error        | A document was sent to Green Invoice, and no answer said whether it was issued. `attemptId` is its row in `document_issue_attempts`. It is not sent again before it was looked for in Green Invoice.                                                                                                                                                                       |
| `issued-document-not-saved`                          | error        | Green Invoice issued a document (`externalId` there), and storing it here failed. Trying again, or "Look in Green Invoice" on the Issue Monthly Documents page, stores it and issues nothing.                                                                                                                                                                              |
| `vat-report-records-failed`                          | warn         | Building VAT report records failed: `failedRecordCount`, the failing `failedRecords` (document ID and message), the first error's stack. `warn` because most such failures are a document missing an amount, currency or date (#4946). The `graphql-error` line for it is a `warn` too, because the resolver rethrows a plain `GraphQLError` so the user sees the message. |
| `backup-made` / `backup-cancelled`                   | info         | The [backup of a business](./business-backup.md) was sent whole, with how many `tables`, `rows`, `files` and `bytes`, or its reader left before the end, or took nothing for a minute.                                                                                                                                                                                     |
| `backup-failed` / `backup-not-started`               | error        | The backup of a business broke off, before or after its first bytes (`backup-failed`), or the server could not tell who asked for it. Nobody has a whole file then.                                                                                                                                                                                                        |
| `file-missing` / `file-not-opened`                   | error        | A file (`fileId`) could not be opened. `file-missing`: the file storage does not have it, though it is on the list of files. `file-not-opened`: the storage or the database did not answer, or broke off; `error` says why.                                                                                                                                                |
| `file-not-received`                                  | error        | A program sent a new file, and the storage or the database did not take it. `error` says why. The program can send it again.                                                                                                                                                                                                                                               |
| `picture-not-drawn`                                  | warn         | The picture of a photo could not be drawn, because the service for that or the storage did not answer. The photo was shown instead. `error` says why.                                                                                                                                                                                                                      |
| `files-moving` / `files-moved`                       | info / error | The server moves files from Cloudinary to its own storage (`MOVE_FILES_FROM_CLOUDINARY`): that it begins, how many so far, and how it ended. An error when it had to stop before the end. What each number says: [Document files](./document-files.md#moving-the-files-from-cloudinary).                                                                                   |
| `file-not-moved` / `files-move-failed`               | warn / error | One file (`fileId`), or the whole run, did not work. `error` says why. The files are at Cloudinary as before. The next try is in an hour, unless Cloudinary does not have the file (`not at Cloudinary`).                                                                                                                                                                  |
| `files-not-listed`                                   | info         | At the end of such a run: how many files (`files`) there are in a `folder` at Cloudinary that Accounter does not know.                                                                                                                                                                                                                                                     |
| `document-without-file`                              | warn         | At the end of such a run: a document (`documentId`) or an expense (`expenseId`) knows only an address at Cloudinary, so its file did not move.                                                                                                                                                                                                                             |
| `page-not-drawn`                                     | error        | The same for a page that an AI assistant asked for. It was told that it cannot see the page right now.                                                                                                                                                                                                                                                                     |
| `picture-not-kept`                                   | warn         | The picture of a page was drawn and shown, but the storage did not take it. It is drawn again each time, until it does.                                                                                                                                                                                                                                                    |
| `server-shutting-down`                               | fatal / info | The process is stopping: `fatal` with the `error` after a crash (`uncaughtException`, `unhandledRejection`), `info` on a signal. Then `server-shutdown-timed-out` / `server-shutdown-failed` (`fatal`) if it doesn't stop cleanly.                                                                                                                                         |
| `vat-report-unexpected-vat-rate`                     | info         | A document's VAT amount doesn't match the VAT rate for its date (the user's data, not a fault).                                                                                                                                                                                                                                                                            |

## Writing logs

Use a file-scoped logger from `packages/server/src/observability/log.ts`, not `console.*`:

```ts
import { getLogger, serializeError } from '../../observability/log.js'

const { log } = getLogger(import.meta.url)

log('error', 'thing-failed', { thingId, error: serializeError(error) })
```

`getLogger` returns `log` and `debug` / `info` / `warn` / `error` / `fatal`, with the same
signatures as the unscoped `log` / `logger`, adding the file's `module` and `component`. A call-site
field overrides a bound one. `log(level, msg, fields)` is the stable call-site API. Behind it,
`setLogContextProvider` merges fields into every record (the seam for ambient request context via
`AsyncLocalStorage`) and `setLogWriter` decides where a finished line goes (the seam for tests and
another sink), so neither needs call sites to change. The default writer swallows a failed write
(`EPIPE`), as `console.*` does.

- Internal IDs only. Never emails, names, tokens, request bodies or upstream response bodies. The
  safety checks above are a backstop, not a licence.
- **Log once, at the boundary.** Don't log an error and rethrow it: a fan-out turns that into dozens
  of copies of one failure. Throw with `cause` and let the boundary log it. Every error that reaches
  the GraphQL response is already logged by `requestLogPlugin`, with its operation. Log where an
  error _stops_ (a catch that swallows it, returns a `CommonError`, or retries), or where only that
  site has the detail (e.g. the upstream status of a third-party call).
- Findings about the user's own data are `info`. `error` is for server faults someone should act on.

### Field dictionary

Use these names for the same things everywhere, so one query finds them across modules:

| Field                                                   | Meaning                                                                         |
| ------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `chargeId`, `businessId`, `transactionId`, `documentId` | Internal UUIDs of the record the line is about.                                 |
| `userId`                                                | Internal user id (never the id that Google has for the person).                 |
| `ipAddress`                                             | Where a request came from. Only on the lines about [who came in](#who-came-in). |
| `count`                                                 | How many items the line covers (records processed, failures, retries).          |
| `durationMs`                                            | Elapsed milliseconds, as a number.                                              |
| `error`                                                 | `serializeError(error)`: never the raw error, never under another name.         |

- camelCase ids, one per field: `chargeId`, not `charge: { id }` and never the whole domain object.
- Never emails, people's or businesses' names, amounts, a person's id at Google, tokens, or request
  / upstream bodies. Log the id and look the rest up.
- `module`, `component`, `service`, `env`, `release` and `msg` / `level` / `time` are set by the
  logger; don't pass them as fields.
- Inside a request, `requestId`, `correlationId`, `operationName`, `userId` and `businessId` are
  added for you (see [Request context](#request-context)); pass them only outside one.
