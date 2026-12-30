# Relay in the client

All Charges, the business page, the tax category page, the contracts page, every report under
`/reports`, the payroll screens (payroll, workers, pensions, salaries, an employee's own payroll),
the annual audit and the year-end prices read the server through [Relay](https://relay.dev). So do
the accountant approvals, the app around every screen (the user context, the header's counts), the
lists the pickers offer (see "Picker lists and the user context" below) and the edit dialogs (see
"Edit dialogs"). Everything else uses urql, as described in `packages/client/CLAUDE.md`. The two
live side by side: each has its own documents, its own compiler and its own store, and they share
the endpoint, the session and the business scope.

The Relay runtime pieces live in this folder. A screen's documents live with its components: the
business page's in `components/business`, the tax category page's in `components/tax-category`, the
sections they share in `components/financial-entity`, the VAT report's in
`components/reports/vat-monthly-report`.

```
src/relay/
  network.ts             one POST per operation; reads @defer responses part by part
  use-store-fragment.ts  reads fragments from the store without suspending
  use-store-query.ts     reads a query that way
  environment.ts         the store and its record keys
  relay-provider.tsx     <RelayProvider>, for a screen that reads fragments
  section-query.ts       a query a page section sends on its own, read in the shape urql's
                         useQuery gives
  lookup-query.ts        a list or a setting many components read: one copy, shared and kept
  form-query.ts          what an edit dialog's form starts from
  fetch-complete-answer.ts  a query sent on a click whose answer is no use in part: a file
  fetch-of-business.ts   a question about one business, whatever the app is scoped to
  use-mutation.ts        how every save is sent, on every screen
  shared-fragments.ts    Relay copies of the urql fragments shared components read (written by a
                         command)
  all-charges/           the All Charges screen, and its list (filtered-charges.tsx), which the
                         Charges tab of the business and tax category pages shows too; the rows of
                         a given list of charges (charge-rows-table.tsx), which the VAT report shows
  __generated__/         compiled artifacts of every Relay document in src (git-ignored)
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

The Relay compiler reads all of `src`, and a document is Relay's by how it is written: a `graphql`
tag. A urql document is marked with a `/* GraphQL */` comment instead, and the tools that read urql
documents read nothing else: `graphql-codegen` (`codegen.ts`), the Oxlint GraphQL plugin
(`.graphqlrc.yml`) and `yarn graphql:validate` (`scripts/graphql-inspector-urql-only.mjs`). So a
component can hold both, and neither side sees the other's documents.

## Rules

1. **Names start with the file's name**, as the compiler requires: `charges-list.tsx` holds
   `ChargesList_query` and `ChargesListPaginationQuery`; an `index.tsx` takes its folder's name
   (`Business_entity`). Names are global.
2. **A component declares the data it reads**, in a fragment in its own file, and reads it with
   `useFragment`. Its parent spreads the fragment and passes the key on, without reading those
   fields itself. The business page's query selects nothing but what the page itself decides on
   (which tabs show) and the page's fragment; the header, contact, configuration and admin sections
   each add their own. A fragment spread on a narrower type than where it is spread needs an alias
   (`...Business_entity @alias(as: "business")`), which is null when the object is not of that type.
3. **A section that loads on its own keeps its query in its file** (`useSectionQuery`): the tabs
   that page through a ledger, a year or a security, and the admin cards, each of which is fetched
   only when its tab opens.
4. **A screen is one query.** Its route loader starts the query (`startQuery`, below) and the screen
   reads the same one with the same variables, so it joins that request. Build the variables with
   one shared function. The screen reads it without suspending (`useChargesQuery`): a subscription
   to the request that sets state on the first payload. React shows a suspended component again only
   through a Suspense retry, which it holds back until 300 ms after the last fallback it showed, so
   a suspending read (`useLazyLoadQuery`) kept the rows off screen for up to 300 ms after their data
   was in. The same reason has the router load screens with `lazyScreen` rather than `React.lazy`
   (`router/lazy-screen.tsx`).
5. **A list is a connection**: `usePaginationFragment` on a `Query` fragment with `@connection` and
   `@refetchable`. Ask for `__id` on the connection when a row can be removed from it.
6. **Slow fields are deferred.** Put them in a fragment of their own and spread it with `@defer`.
   `useFragment` on a deferred fragment suspends until it arrives; read it from the store instead
   (`useStoreFragments`), which gives null until it is there and never holds the rest back.
7. **An object that is fetched again by id implements `Node`** on the server, and is fetched with
   `node(id:)`: charges, businesses and tax categories. Relay files a `Node` under its id, so the
   same business is one record on every screen. Any other object with an `id` is filed under its
   type and id (`getDataID` in `environment.ts`): several types share the id of the business they
   describe (`Client`, `AdminBusiness`, `SecurityBusiness`), and under the bare id they would
   overwrite the business and each other. `NODE_TYPES` lists the types that are nodes;
   `node-types.test.ts` checks it against the schema. An `id` must name one content: a report whose
   reference years are part of what it holds has them in its id, or the next choice of years
   overwrites this one. Where the same `id` is right in several parents (a row of a dynamic report,
   in the draft and in each saved baseline; an asset, in every year's report), the type goes in
   `OWNED_BY_PARENT` and is filed by its place instead.
8. **Wrap the screen in `<RelayProvider>`**, not the app. The store follows the user and the
   business scope: it is replaced whenever urql's client is. **Keep Relay out of the entry chunk**:
   nothing the root layout or the router imports statically may import it. The user context is read
   by a chunk of its own (`providers/signed-in-user-provider.tsx`), which the page preloads
   everywhere but on the landing and sign-in pages (`preloadRouteChunks` in `vite.config.ts`).
9. **Types come from the artifacts** (`__generated__/X.graphql.js`). Relay data is read-only.

## Starting a screen's query in its route loader

`startQuery` (`router/loaders/start-query.ts`) sends a query as soon as the router matches the URL,
beside the screen's code. It waits for the code the query needs and for a session, starts it, and
returns null at once, so the page never waits for the data. A screen that reads with
`useSectionQuery` needs only this:

```ts
export function thingLoader({ params }: LoaderFunctionArgs): null {
  return startQuery(
    Promise.all([
      import('../../relay/__generated__/ThingQuery.graphql.js'),
      import('../../relay/section-query.js')
    ]),
    ([{ default: query }, { prefetchSectionQuery }]) =>
      prefetchSectionQuery(query, { id: params.thingId })
  )
}
```

- Import inside the loader. The router is in the first chunk of every screen, and a static import
  would put Relay there too.
- `startQueryForUser` also hands over the user context, for variables such as the admin business. It
  uses the context remembered from the last visit, so the query does not wait for a new one.
- Build the variables with the function the screen uses, or the screen sends a second request.
- A screen that follows the URL itself needs `shouldRevalidate: () => false` on its route, or every
  filter change runs the loader again.
- Wait for the answer in the loader only when it decides the route: the business and tax category
  pages do (`loadFinancialEntity`), for their 404 and for the redirect between them. Navigation then
  waits for it.

## Picker lists and the user context

`useLookupQuery` (`lookup-query.ts`) reads what many components share and few people change: tags,
tax categories, businesses, countries, the user context. Each has one hook in `src/hooks`
(`useGetTags`, …); use that hook rather than a query of your own.

- **One copy per query and variables**, however many pickers show it. It is kept for the life of the
  store, and is there on a component's first render.
- **An answer is reused for five minutes**, and until anything is saved: any mutation's answer
  (`helpers/mutation-generation.ts`) makes the next reader ask again. An old answer shows while the
  new one is on its way.
- An answer that came with errors is shown, and never reused.
- A route loader reads one with `readLookup`, or starts it with `prefetchLookup`.

`e2e/relay-pages.e2e.ts` loads each Relay page, opens a charge and the dialogs of its actions menu,
and fails when anything there, the header included, reads through urql.

## Sections that load on their own

`useSectionQuery` reads a query the way urql's `useQuery` does (`[result, refetch]`), without a
`<RelayProvider>`. What the store has shows at once: as it is when it was fetched in the last 30
seconds (by a route loader, say) and nothing was saved since, through either client; else while a
request brings it up to date. A route loader fetches the page's query with `fetchSectionQuery`,
which keeps the result in the store until the screen reads it; `loadFinancialEntity` adds the 404
and the error page. A save refetches the page's query, and every component reading it follows the
store.

The options a report uses:

- **`keepPreviousData`**: the last year's figures stay while another year loads. A read that fails
  shows its error, not the last read's data.
- **`asAnswered`**: each answer as the server gave it, and nothing from the store before or after
  it. For a screen that copies the data into a draft the user edits: the dynamic report rebuilds its
  trees from its template's answer, and a business renamed elsewhere must not undo unsaved drags.
- **`quiet`**: a failure shows in `error`, with no toast, for a screen that says it in the page.
  `requestErrorMessage(error)` (`helpers/response-error.ts`) gives the server's own words, and
  `graphQLErrorsOf(error)` its codes.
- **`hasNext`** in the result says whether deferred or streamed parts are still to come.

**Errors beside data.** A nullable field that fails (`worker`, `payrollRun`) comes back as null,
with its error beside the data, and Relay does not tell the reader. `useSectionQuery` with `quiet`
and `useFormQuery` do: their `error` is set, so "it could not be read" is not taken for "there is
none". An answer that brought errors is also not taken for fresh: a section that opens after a route
loader got one asks again.

A question about one business, whatever the app is scoped to, goes through `fetchOfBusiness`
(`fetch-of-business.ts`). Its answer stays out of the store, whose data is of the whole scope.

A file to download, and anything else that is no use in part, is fetched on the click with
`fetchCompleteAnswer`, which throws when any part of the answer failed.

Code that is not a component (a CSV, a form's cell map) reads its data from an `@inline` fragment
with `readInlineData`, so the screen's query need not list the fields it uses.

### Fetched before the tab is opened

A tab of the business or tax category page that loads data of its own exports a prefetch
(`prefetchLedgerSection`, …) that builds the same variables as the section, and the page gives it to
the tab (`EntityTab.prefetch`). `use-prefetch-tabs.ts` calls it when the pointer heads for the tab's
trigger from anywhere on the page, rests on it, presses it or focuses it; a fast sweep across the
tab bar fetches nothing, and at most two tab prefetches wait at once. `prefetchSectionQuery` sends
nothing for what went out in the last 30 seconds, and the section then reads the result from the
store without a request. The aim is the one the charge rows use (`helpers/pointer-aim.ts`), on both
axes. Tabs that read the page's query (Contact, Config) have nothing to prefetch; the admin cards
(shown by role) and the Green Invoice lookup are not prefetched.

## Edit dialogs

The dialogs that edit a charge, a document, a transaction, a salary record, a tax category and a
sort code (`components/common/forms` and `components/common/modals`) load what they edit with
`useFormQuery`. They open on urql screens too, so they need no `<RelayProvider>`.

- **It asks the server on every opening**, and shows nothing until the answer is in. A form takes
  its values once, and the store does not know of an edit saved through urql: `useSectionQuery`
  would open the form on the values from before the last save.
- **The form does not follow the store.** A row read again behind an open dialog must not reset what
  the user is typing.
- **The answer does go into the store** the rows read. Select an object they show too (a tag, a
  debtor, an amount) with the fields they read of it, or a row can be left with a hole.
- **Saving** goes through the shared hooks of `src/hooks`, as the table cells do, and the screen is
  told with `onChange`. Edit Charge takes its hook from `useChargeHooks()`, so on the VAT report it
  saves through Relay. A save through either client makes the picker lists ask again.

## Other dialogs

A dialog that shows or confirms something reads it through Relay as well, on every screen:

- **`useFormQuery` when the answer must be the current one**: how many discussions a delete takes
  along, the similar charges to update, the draft of a document to issue. It asks on each opening. A
  component that stays mounted while its dialog is closed passes `pause: !open`. A dialog that shows
  the failure itself passes `quiet`, and no toast repeats it.
- **`useSectionQuery` when the content follows the store**: a list of discussions that is written in
  while it is open.
- **`fetchSectionQuery` outside a component**: the charges of a CSV export. Relay hands over what
  arrived when only a part of an answer failed; pass `metadata.onErrors` where a part is no use.
- A component in it that reads a fragment needs a `<RelayProvider>`, which the dialog puts around
  it: the dialog opens on urql screens too.

In a unit test, `mockedSectionQuery` and `mockedFormQuery` (`testing.ts`) turn one mock into either
hook.

## Components shared with urql screens

Some components the business page shows are shared with urql screens and read a urql fragment: the
transactions, documents and ledger tables, the security tables, the document drafts and a
discussion. So is the table of a charge's salary records, which a Relay query reads again after a
payroll was attached to the charge (`salaries-info.tsx`). A Relay query reads their fields through a
copy of the urql fragment, spread with `@relay(mask: false)`, and hands the data over with
`asUrqlFragment`. `shared-fragments.ts` holds the copies, written by a command:

```bash
yarn workspace @accounter/client mirror:fragments
```

```bash
yarn generate:relay
```

Run both after changing one of those fragments; `shared-fragments.test.ts` fails while a copy is out
of date. The list of fragments copied is `SHARED_FRAGMENTS` in `mirror-shared-fragments.ts`. When a
component stops being shared, give it a fragment of its own and take it off the list.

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
- Sections that not every charge has fetch their own data by charge id, each with a query in its own
  file: discussions, depreciation, asset disposals, the bank deposit, the charge matches and the
  explanation of a year-end charge, and the payroll and refunds of a salary charge.

### Fetched before the row is opened

`prefetch-on-approach.ts` fetches a charge's details when the pointer heads for its row: it looks
150 ms ahead along the pointer's motion, and treats a pointer that stopped for 80 ms as resting on
the row under it. A press on the row (touch) and focus moving into it (keyboard) count too. A
pointer moving faster than 1.2 px per ms is crossing the list, and fetches nothing. At most two
prefetches wait for their first part at a time, and a charge is not fetched again within 30 seconds.
A prefetch that fails raises no toast; opening the row asks again and reports. A section that joins
a prefetch still on its way gets the toast from that request (`reportFailureOf`), unless it is
`quiet` and shows the failure itself.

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
- The mutation hooks in `src/hooks` (see below).
- The sections of the expanded details (see above).

## Saves

Every mutation of the app is a Relay document, on the screens that still read through urql too. The
one exception is the streamed automations run (`use-run-manual-automations.ts`), which moves with
its screen.

- **One hook per save in `src/hooks`**, over `useApiMutation`, which owns the toasts, the server's
  refusals and the dedupe. A hook that needs none of those uses `useMutation` (`use-mutation.ts`).
- Type the document as `MutationNode<UseXMutation>`: the variables and the answer follow from it.
  Relay names an operation after its file, so `use-update-charge.ts` holds
  `UseUpdateChargeMutation`.
- **Neither rejects.** An execution resolves to `{ data }` or `{ error }`, or to both, when the
  server sent errors beside data. The error has the server's messages in `graphQLErrors`, with their
  `extensions`, or a `networkError`.
- **What the store learns.** An object the answer returns with its `id` is filed by itself, and
  everything on screen that reads it repaints. So a mutation that hands back a charge selects its
  row (`...ChargeRows_charges`) and nothing is read again. One that hands back a bare value sets it
  with an `updater` (see `use-update-charge-accountant-approval.ts`). One that hands back an item a
  list on screen may not have yet adds it to that list (`file-step-status.ts`, for the steps of an
  annual audit). After any other edit, the row reads its charge again by id
  (`ChargeRowsRefetchQuery`).
- Do not write an object into the store by hand. Relay keeps "is this type a Charge" per type, and a
  write without its marker makes `node(id:)` read every charge of the type as not being one.
- **Variables are plain JSON.** `use-mutation.ts` puts a `Date`, `URL` or `bigint` in its text form,
  and takes a `File` out to send it beside the operation. A hook whose callers hold such values says
  so with `WithVariables`.
- `execute(variables, { businessId })` sends one call to a business other than the ones in scope.

## The network layer

`network.ts` sends what urql sends: the same URL, the same session cookie, `Authorization` or
dev-auth header, the same `x-business-scope`. A request refused because nobody is signed in any more
goes through the same code path as urql's (`refreshAuth`) and is sent once more after it. A query
that got no answer is sent again twice; a mutation never is.

The server answers an operation with deferred parts as `multipart/mixed`. Relay takes each deferred
fragment as a response of its own, with a `path` and a `label`, which is how it knows which fragment
of which object it fills. GraphQL Yoga 6 does not send a fragment that way: it leaves out the fields
the response already has, and sends the fragment's fields inside an object already sent as separate
entries at the deeper path, which Relay would drop. So `network.ts` asks for the newer incremental
format (`incrementalSpec=v0.2`), in which every fragment and every piece of one is announced with an
id and closed when it is complete, and `incremental-delivery.ts` keeps the response as merged so far
and hands Relay each fragment, whole, once all its pieces are complete. A server on GraphQL Yoga 5
answers in the older format, which is passed through as it is.
