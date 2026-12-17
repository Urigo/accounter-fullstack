# Relay in the client

Three screens read the server through [Relay](https://relay.dev): All Charges, the business page and
the tax category page. Every other screen uses urql, as described in `packages/client/CLAUDE.md`.
The two live side by side: each has its own documents, its own compiler and its own store, and they
share the endpoint, the session and the business scope.

Everything Relay lives in this folder.

```
src/relay/
  network.ts             one POST per operation; reads @defer responses part by part
  use-store-fragment.ts  reads fragments from the store without suspending
  use-store-query.ts     reads a query that way
  environment.tsx        the store, and <RelayProvider> for a screen that uses it
  mirrored-query.ts      reads a Relay copy of a urql query, in the shape urql's useQuery gives
  all-charges/           the All Charges screen, and its list (filtered-charges.tsx), which the
                         Charges tab of the business and tax category pages shows too
  mirrored/              Relay copies of urql queries (written by a command)
  __generated__/         compiled artifacts (git-ignored)
```

## Compiling

A `graphql` tag (from `react-relay`) is compiled by the Relay compiler into an artifact under
`__generated__/`, which holds the operation and its TypeScript types. The compiler reads
`relay.config.json` and the root `schema.graphql`, so the schema is printed first.

```bash
yarn generate       # repo root: GraphQL codegen, then the Relay compiler
yarn generate:relay # the Relay compiler alone (the schema must already be printed)
```

The dev server recompiles when a file with a `graphql` tag changes (`relay-compiler-plugin.ts`). A
build and the tests read the artifacts that `yarn generate` wrote.

`graphql-codegen` skips this folder (`codegen.ts`), and the Relay compiler reads nothing outside it.
Keep it that way: a Relay document outside `src/relay` is not compiled, and one that codegen picks
up fails its validation on Relay's own directives.

## Rules

1. **Names start with the file's name**, as the compiler requires: `charges-list.tsx` holds
   `ChargesList_query` and `ChargesListPaginationQuery`. Names are global.
2. **A screen is one query.** Its route loader starts the query (`preloadAllCharges`) and the screen
   reads the same one with the same variables, so it joins that request. Build the variables with
   one shared function. The screen reads it without suspending (`useChargesQuery`): a subscription
   to the request that sets state on the first payload. React shows a suspended component again only
   through a Suspense retry, which it holds back until 300 ms after the last fallback it showed, so
   a suspending read (`useLazyLoadQuery`) kept the rows off screen for up to 300 ms after their data
   was in. The same reason has the router load screens with `lazyScreen` rather than `React.lazy`
   (`router/lazy-screen.tsx`).
3. **A list is a connection**: `usePaginationFragment` on a `Query` fragment with `@connection` and
   `@refetchable`. Ask for `__id` on the connection when a row can be removed from it.
4. **Slow fields are deferred.** Put them in a fragment of their own and spread it with `@defer`.
   `useFragment` on a deferred fragment suspends until it arrives; read it from the store instead
   (`useStoreFragments`), which gives null until it is there and never holds the rest back.
5. **An object that is fetched again by id implements `Node`** on the server, and is fetched with
   `node(id:)`. Only charges do today. Relay still files every object that has an `id` under that
   id, `Node` or not, so the same tag or business is one record wherever it appears.
6. **Wrap the screen in `<RelayProvider>`**, not the app. Relay then ships in the chunks of the
   screens that use it, and the store follows the user and the business scope: it is replaced
   whenever urql's client is.
7. **Types come from the artifacts** (`__generated__/X.graphql.js`). Relay data is read-only.

## Copies of urql queries

The business page and the tax category page send their queries through Relay, but the queries are
written as urql queries beside the components that read them, with those components' fragments.
`src/relay/mirrored/` holds a Relay copy of each, written by a command:

```bash
yarn workspace @accounter/client mirror:relay
```

```bash
yarn generate:relay
```

Run both after changing one of those queries or a fragment it spreads; `mirrored-documents.test.ts`
fails while a copy is out of date. The list of queries copied is `MIRRORED_QUERIES` in
`mirror-relay-documents.ts`, which also says what the copy changes (fragments inlined, `@defer`
dropped, the name).

- The components keep reading the urql query's types and fields: the copy selects the same fields,
  and the data has the same shape.
- `useMirroredQuery` reads a copy the way urql's `useQuery` reads the query (`[result, refetch]`),
  without a `<RelayProvider>`. What the store has shows at once: as it is when it was fetched in the
  last 30 seconds (by a route loader, say), else while a request brings it up to date.
- A route loader fetches the page's copy with `fetchMirroredQuery`, which keeps the result in the
  store until the screen reads it. `loadFinancialEntity` adds the 404 and the error page.
- A save refetches the page's query; every component reading it follows the store.

## The expanded details of a charge

The details under an expanded row are fetched through Relay (`ChargeExpansionQuery`, one charge by
`node(id:)`, every section deferred) and shown by the section components the other screens use
(`ChargeExtendedInfoView`). Those components read the fields the urql fragment
`ChargeExpansionFields` names, so the Relay fragments must select exactly those fields.

They are not written by hand. `all-charges/charge-expansion.ts` is a copy of that urql fragment,
written by a command:

```bash
yarn workspace @accounter/client mirror:expansion
```

```bash
yarn generate:relay
```

Run both after adding a field to a section, or removing one. `charge-expansion.test.ts` fails while
the copy is out of date, and says so. `mirror-charge-expansion.ts` explains what the copy changes
and why.

- **Each deferred fragment is a "part"**, read from the store as it arrives, without suspending
  (`charge-expansion-panel.tsx`). `expansion-data.ts` merges the parts read so far into the one
  growing object the sections expect. The query itself is read the same way (`useStoreQuery`), so
  the details show as soon as they are in, not after React's Suspense throttle.
- **With every row expanded**, one `ChargeExpansionBatchQuery` (`nodes(ids:)`) brings the details of
  a whole window of the list, and each row reads its charge from that.
- **After an action in the details**, the charge is read again with its row in one request
  (`ChargeRowsRefetchQuery` with `withDetails`). The store takes the answer; the open details follow
  the store, with no spinner and no section collapsing while the new data arrives.
- Four sections fetch their own data by charge id and still do so through urql: depreciation, asset
  disposals, the bank deposit and the charge matches.

### Fetched before the row is opened

`prefetch-on-approach.ts` fetches a charge's details when the pointer heads for its row: it looks
150 ms ahead along the pointer's motion, and treats a pointer that stopped for 80 ms as resting on
the row under it. A press on the row (touch) and focus moving into it (keyboard) count too. A
pointer moving faster than 1.2 px per ms is crossing the list, and fetches nothing. At most two
prefetches wait for their first part at a time, and a charge is not fetched again within 30 seconds.
A prefetch that fails raises no toast; opening the row asks again and reports.

The row then opens from the store. Details fetched less than 30 seconds ago are shown as they are (a
request still in flight is joined); older ones show at once while a request brings them up to date.

Those thresholds were reasoned, not measured. To see what real use says about them, work on the
screen for a while and run `accounterPrefetchStats()` in the browser console (`prefetch-stats.ts`).
It reports how many opened rows had been prefetched (`hitRate`), how many prefetches were for rows
nobody opened (`wasteRate`), and how long before the opening the prefetches started
(`medianHeadStartMs`). A low hit rate or a head start of a few tens of milliseconds says the
approach is seen too late: raise `LOOK_AHEAD_MS` or `TOO_FAST`. A high waste rate says the opposite.

## An id must be an object's own

Relay keeps one record per `id`, so an object that carries another object's id overwrites it in the
store. The API had one such case: `LedgerValidation.differences` gives each proposed record the id
of the stored record it would replace, and every new one the same all-zero id. The schema now has
`proposedRecords` for that list, of a type with no `id` (the stored record is named by
`replacesRecordId`), which the store files by its place. `ledger-proposals.test.ts` runs both
through Relay's store. Before selecting a field here, check that its objects have ids of their own
or none.

## What is shared with the urql screens

- The table cells and columns of `components/charges`. They take plain props, so the Relay list
  builds the same `ChargeRow` objects from its own fragment (`all-charges/charge-rows.ts`).
- The mutation hooks in `src/hooks`. Every edit still saves through urql. What happens next depends
  on what the mutation hands back:
  - **The row's fields** (`UpdateCharge`, used by the tags cell): the cell passes the charge to
    `onSaved`, and `writeSavedCharge` files it into the store. No request. A test checks that the
    mutation returns every field the row fragment reads. The payload must also say that the charge
    is a `Charge` (`__isCharge`): Relay keeps that per type, and a write without it makes
    `node(id:)` read every charge of the type as not being one.
  - **The new accountant status**: `writeAccountantApproval` sets it on the charge. No request.
  - **Anything else**: the row reads its charge again by id (`ChargeRowsRefetchQuery`).
- The sections of the expanded details (see above).

## The network layer

`network.ts` sends what urql sends: the same URL, the same `Authorization` or dev-auth header, the
same `x-business-scope`. A refused token is refreshed once through the same code path as urql's
(`refreshAuth`), and a query that got no answer is sent again twice; a mutation never is.

The server answers an operation with deferred parts as `multipart/mixed`. Relay takes each deferred
fragment as a response of its own, with a `path` and a `label`, which is how it knows which fragment
of which object it fills. GraphQL Yoga 6 does not send a fragment that way: it leaves out the fields
the response already has, and sends the fragment's fields inside an object already sent as separate
entries at the deeper path, which Relay would drop. So `network.ts` asks for the newer incremental
format (`incrementalSpec=v0.2`), in which every fragment and every piece of one is announced with an
id and closed when it is complete, and `incremental-delivery.ts` keeps the response as merged so far
and hands Relay each fragment, whole, once all its pieces are complete. A server on GraphQL Yoga 5
answers in the older format, which is passed through as it is.
