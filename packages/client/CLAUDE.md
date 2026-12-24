# Client Package

React SPA built with Vite, urql (GraphQL), shadcn/ui, and Tailwind CSS. All Charges, the business
page, the tax category page, every report, the app's header and the picker lists read through Relay
instead of urql, and the rest is moving there: see
[Relay](#relay-all-charges-business-tax-category-and-report-pages) below.

## Directory Structure

- `src/components/` — UI components (shadcn/ui components in `src/components/ui/`)
- `src/hooks/` — custom React hooks (including GraphQL mutation hooks)
- `src/providers/` — React context providers
- `src/router/` — routing configuration
- `src/gql/` — generated GraphQL types (git-ignored)
- `src/relay/` — the Relay runtime and the All Charges screen, with the compiled artifacts of every
  Relay document in `__generated__/` (git-ignored)
- `src/helpers/` — utility functions
- `src/lib/` — shared library code

## Routing

- React Router 8, as a data router (`createBrowserRouter`, routes in `src/router/config.tsx`).
  Import from `react-router`, and `RouterProvider` from `react-router/dom`; there is no
  `react-router-dom`.
- A match from `useMatches()` carries its route's data as `loaderData` (undefined when the loader
  threw). Page titles and breadcrumbs read it through the route's `handle`.
- A Relay screen's loader starts its query with `startQuery` / `startQueryForUser`
  (`src/router/loaders/start-query.ts`) and does not wait for it: see "Starting a screen's query in
  its route loader" in `src/relay/README.md`.

## Signing in

- How people sign in is decided when the app is built (`src/lib/auth-mode.ts`): Accounter's own
  sessions (`AUTH_SESSIONS=1`), Auth0, or dev auth. A screen does not ask which one it is: it uses
  `useSession`, `useLogin` and `useLogout`. What the server says about the person is
  `useSessionViewer`.
- With sessions, no code holds a credential: the session is a cookie that only the server reads.
  Every `fetch` of the API adds `API_FETCH_OPTIONS`, or the server takes it for nobody's.
- Where a build must not carry the code of another way in, write the `import.meta.env.VITE_…`
  condition out in that module. The bundler does not see through `authMode`.
- "Nobody is signed in" (`UNAUTHENTICATED`) and "the server cannot tell" (`AUTH_UNAVAILABLE`, or no
  answer at all) are different. Only the first may lead to the sign-in screen or the "Session
  expired" dialog.
- The site runs under a Content Security Policy, written at build time (`security-headers.ts`). To
  show or call something on another host, add the host there. Do not load code from another host:
  bundle it.

## GraphQL

- Types are generated to `src/gql/` — never edit these files.
- `gql/graphql.js` has the types that urql documents use. The schema's enums and input types are all
  in `gql/schema-types.js`; take one from there when `graphql.js` lacks it.
- Mark a urql document with a `/* GraphQL */` comment. A `graphql` tag is a Relay document: codegen,
  the Oxlint GraphQL rules and `yarn graphql:validate` skip it, and the Relay compiler reads it.
- Import documents by name from `gql/graphql.js` (`import { FooDocument } from …`). A production
  build rewrites those imports so each document ships with the screen that uses it
  (`split-graphql-documents.ts`, a Vite plugin). A namespace import (`import * as types from …`) is
  not rewritten and would put every document back in the entry chunk.
- New queries go through Relay (below), not urql. On a screen that is still on urql, a query uses
  `useQuery` directly in the component.
- Mutations go through Relay on every screen. Wrap each in a custom hook under `src/hooks/` over
  `useApiMutation`, which handles the errors, the server's refusals and the toasts. Components
  consume the simplified return value. See "Saves" in `src/relay/README.md`.
- urql has no cache: a query on it always goes to the network, and its screen refetches after its
  own mutations. (Relay has a normalized store: see below.)
- Mutation dedupe: a mutation that creates records, reaches an external service (Green Invoice,
  Auth0, Cloudinary) or costs money (OCR) passes `dedupe: { windowMs: MUTATION_DEDUPE_WINDOW_MS }`
  to `useApiMutation` (constant from `src/helpers/mutation-dedupe.ts`), so an accidental repeat with
  identical variables is blocked. Leave it off for updates, toggles and deletes: they are safe to
  repeat, and the guard would block a deliberate A → B → A. Hooks that call `useMutation` directly
  use `claimMutationCall` from the same module.

## Relay (All Charges, business, tax category and report pages)

- All Charges (`src/relay/all-charges`), the business page, the tax category page and every report
  read the server through Relay. Every other screen uses urql as described above.
  `src/relay/README.md` has the rules; read it before touching any of them.
- A Relay document is a `graphql` tag from `react-relay`, in the file of the component that reads
  it: a fragment per component (`useFragment`), and a query per screen or per section that loads on
  its own (`useSectionQuery`). The Relay compiler reads all of `src`.
- The user context, the header's counts and the lists the pickers offer are read through Relay on
  every screen. A list has one hook in `src/hooks` (`useGetTags`, …) over `useLookupQuery`, which
  keeps one shared copy; do not query such a list yourself.
- `src/relay` and `react-relay` stay out of the entry chunk: nothing the root layout or the router
  imports statically may import them.
- `yarn generate` runs the Relay compiler after the GraphQL codegen. Its artifacts are imported by
  source files, so without them `tsc`, the tests and the build all fail to resolve
  `__generated__/*.graphql.js`.
- The edit dialogs (charge, document, transaction, salary record, tax category, sort code) load what
  they edit with `useFormQuery` (`src/relay/form-query.ts`), on every screen. So do the dialogs that
  confirm or draft something (delete, similar charges, issue a document): see "Edit dialogs" and
  "Other dialogs" in `src/relay/README.md`.
- The list loads a window of charges at a time as it is scrolled (`Query.charges`, a cursor
  connection). There is no page number, in the screen or in the URL.
- The expanded details of a charge are fetched through Relay too and shown by the shared section
  components. Their Relay fragments (`charge-expansion.ts`) are a generated copy of the urql
  fragment `ChargeExpansionFields`: after changing the fields of a section, run
  `yarn workspace @accounter/client mirror:expansion` and `yarn generate:relay`, or
  `charge-expansion.test.ts` fails.
- Components the business page shares with urql screens (tables, document drafts) keep their urql
  fragments. Relay queries read those fields through generated copies
  (`src/relay/shared-fragments.ts`). After changing one of those fragments, run
  `yarn workspace @accounter/client mirror:fragments` and `yarn generate:relay`, or
  `shared-fragments.test.ts` fails.
- Unit tests of a component that reads a fragment mock `useFragment` to return its key and pass
  plain data (`src/relay/testing.ts`).
- A charge mutation that hands back the charge selects its row fragment (`...ChargeRows_charges`),
  so Relay's store has the new row and nothing is read again; the new accountant status is set by an
  `updater`. After any other edit the row reads its charge again by id (`node(id:)`). A cell that
  saves through `useUpdateCharge` should pass the charge it gets back to `onSaved`.

## Tables (TanStack Table v9)

- Build tables with `useTable` from `@tanstack/react-table` (v9) — `useReactTable` and the
  `get*RowModel()` options no longer exist.
- Always pass a shared feature set from `src/lib/table-features.ts`. Features and row models are
  registered there; a table API that seems to be missing usually means its feature is not registered
  yet.
- **Pagination is opt-in.** Default to `features: tableFeaturesConfig`, which registers no paginated
  row model, so `getRowModel()` returns every row. Reach for `paginatedTableFeaturesConfig` only
  when the table also renders a pagination control
  (`src/components/common/data-table-pagination.tsx` or `src/components/common/pagination.tsx`) —
  never one without the other. A page size with no control to change it is how tables silently
  truncated at ten rows.
- Column definitions and `Row`/`Table`/`Column` annotations name a **concrete** feature set:
  `ColumnDef<PaginatedTableFeaturesConfig, TData>` for a paginated table's columns,
  `ColumnDef<TableFeaturesConfig, TData>` otherwise. These types are invariant in the feature set,
  so the two are not interchangeable and a `TFeatures` type parameter does not work either — v9
  leaves its conditional types unresolved on a generic parameter, and the table API disappears. For
  a component shared by both kinds of table, take the `AnyColumn` / `AnyTable` unions from
  `src/lib/table-features.ts`.
- Core types take the feature set first: `ColumnDef<TableFeaturesConfig, TData>`,
  `Row<TableFeaturesConfig, TData>`, `Table<TableFeaturesConfig, TData>`, and
  `createColumnHelper<TableFeaturesConfig, TData>()`.
- Read state via `table.state.<slice>` (components holding the hook's table) or
  `table.store.state.<slice>` (components receiving a core `Table`) — `table.getState()` is gone.
- Column-def sorting option is `sortFn` (was `sortingFn`); column visibility state is
  `ColumnVisibilityState` (was `VisibilityState`).
- Column arrays built with a column helper should be wrapped in `columnHelper.columns([...])` so
  each column keeps its own value type.

## Interface language (English and Hebrew)

- Every piece of text a person reads goes through `t('…')` from `src/i18n/index.js`. The English is
  its own key; the Hebrew is in `src/i18n/he/*.json`. `src/i18n/README.md` has the rules, what not
  to wrap, and the glossary of accounting terms: read it before adding or changing text.
- A new or changed sentence needs its Hebrew in the same PR, or
  `src/i18n/__tests__/dictionary.test.ts` fails.
- The server writes its errors and warnings in English. GraphQL errors are translated on arrival;
  text inside the data goes through `serverText()` from `src/i18n/server-text.js` where it is shown.
  The Hebrew is in `src/i18n/server-he/*.json`, and `src/i18n/__tests__/server-text.test.ts` fails
  when the server has a message without it.
- Hebrew is right-to-left: use direction-aware classes (`ms-*`, `pe-*`, `start-*`, `text-end`,
  `border-s`), not `ml-*`, `pr-*`, `left-*`, `text-right`.
- The Israeli tax forms and payslips are Hebrew in both languages and are not translated.

## Component Conventions

- Functional components with named exports.
- Return type: `ReactElement`.
- shadcn/ui components imported from `./ui/<component>.js`.
- Prefer core Tailwind utility classes over arbitrary values.
- A form with more than a few fields opens in the side panel of `src/components/common/form-panel`:
  `FormPanel` in the modal, `FormPanelForm` around the fields, and `FormSection` for each group. The
  panel owns Cancel, Save, the ⌘/Ctrl+Enter shortcut and the question about unsaved changes. The
  submit handler closes it only after the save succeeded. A form of a few fields stays a `Dialog`.

## Testing

- Primary test directory: `src/__tests__/`
- Colocated tests also exist (e.g. `src/components/__tests__/`)
- Uses the happy-dom environment (the vitest `client` project sets it, so the per-file
  `// @vitest-environment happy-dom` pragmas are redundant).
- There is no `@testing-library` in this package — tests render by hand with `createRoot` + `act`.
- Run `yarn generate` first. `src/gql/` and `src/relay/__generated__/` are git-ignored, and every
  test that imports a generated document or a Relay artifact fails to resolve without them.
- **A green `yarn test:client` does not mean the package builds.** `build` is `tsc && vite build`,
  and `tsc` type-checks tests that vitest runs happily — an untyped `vi.fn()` factory makes
  `.mock.calls[0][0]` an empty tuple, which vitest ignores and `tsc` rejects. A failing `tsc` also
  skips `vite build` silently, leaving a stale `dist` behind for anything that inspects the bundle.
  Run `tsc --noEmit` alongside the suite.
- **Run `yarn check:client` from the repo root before committing.** It runs `yarn generate:graphql`
  (no database needed), `tsc --noEmit` on this package,
  `yarn workspace @accounter/client e2e:typecheck`, the client vitest project, then Oxlint and
  `prettier --check` on the files changed against `origin/main`, and prints one line per step. Full
  output is in `node_modules/.cache/check/client/<step>.log`, whose path is printed only for a
  failing step, with the failing test names and assertion diffs. Use `--related` (or
  `--changed <base>`) to run only the tests related to your changes while iterating, `--build` to
  add `yarn workspace @accounter/client build`, and `--keep-going` to see every failure. The e2e
  typecheck needs `yarn build:tools` and the SQL types from `yarn generate` (a database); the step
  says so when they are missing. It regenerates only the GraphQL and Relay output, so after a server
  query change run `yarn generate` too. Do not run it in parallel with `yarn check:server`: both
  rewrite the generated files.
- Browser end-to-end tests live in `e2e/` (Playwright, `*.e2e.ts`): a production build against the
  real server and a seeded local database. Run them with `yarn test:e2e`; they need the server built
  and ports 4000, 4183 and 4184 free. See `e2e/README.md`.
  `E2E_SERVER_PORT=4100 E2E_CLIENT_PORT=4283 yarn test:e2e` runs them beside a dev server on 4000.
- **A green run does not prove a test still exists.** When rebasing or restacking, check that the
  test count did not drop: a dropped commit takes its tests with it and the suite still reports
  success.

## Commands

```bash
yarn workspace @accounter/client dev   # Vite dev server
yarn workspace @accounter/client build # Production build
```
