# Tax Category Detail Page — Design

Status: proposal, for review. Scope: `packages/client`, small additive changes in `packages/server`.

## 0. Summary

Financial entities are either businesses or tax categories, but every financial-entity link in the
client is built with `ROUTES.BUSINESSES.DETAIL(id)`. A tax-category id at `/businesses/:id` fails in
the route loader and replaces the whole app shell with a 404 page. This design:

1. Adds a `/tax-categories/:taxCategoryId` page: a header plus `?tab=` tabs for Details (an edit
   form), Charges, Ledger, Balance and Businesses. It is built on the same shell as the business
   page.
2. Adds one type-aware link primitive, `ROUTES.FINANCIAL_ENTITIES.DETAIL(entity)` and
   `<FinancialEntityLink entity={{ id, __typename, name }} />`. Every link site that can hold a tax
   category adopts it, and those sites' fragments start selecting `__typename`.
3. Makes `/businesses/:id` and `/tax-categories/:id` redirect to each other when the id belongs to
   the other type. Both screens query the `financialEntity(id)` root, so this costs no extra
   request. It covers stale bookmarks and any link site that was missed. This is recommended over a
   new `/financial-entities/:id` route (§3.3).
4. Extracts the business page's shell (`?tab=` state, header layout) and its entity-agnostic
   sections (charges, ledger, balance) into `components/financial-entity/`. Both pages use them, so
   nothing is copied.
5. Needs only additive server changes: a `TaxCategory.hashavshevetName` field, `NOT_FOUND` codes on
   `taxCategory` and `financialEntity`, and an `isActive` fix in `updateTaxCategory`. Charges,
   ledger and balance reuse existing queries. A pre-existing SQL bug in the ledger-by-entity loader
   is called out for a separate PR because ledger generation depends on it.

## 1. Current state

### 1.1 How entities are modelled

- `interface FinancialEntity`
  (`packages/server/src/modules/financial-entities/typeDefs/financial-entities.graphql.ts`) has
  three implementations: `LtdFinancialEntity` and `PersonalFinancialEntity` (via
  `interface Business`, `businesses.graphql.ts`) and `TaxCategory` (`tax-categories.graphql.ts`).
  `sortCode` is added by `sort-codes.graphql.ts`.
- `FinancialEntity.__resolveType` (`resolvers/financial-entities.resolver.ts`) switches on the
  `financial_entities.type` column. `'business'` resolves to `LtdFinancialEntity`
  (`PersonalFinancialEntity` is never returned) and `'tax_category'` resolves to `TaxCategory`. The
  resolver merges the subtype row into the parent. Every counterparty-style field returns
  `FinancialEntity`: `Charge.counterparty`, `ForeignSecuritiesCharge.counterparties`,
  `Transaction.counterparty`, `FinancialDocument.creditor/debtor`,
  `DocumentSuggestions.counterparty/owner`, `LedgerRecord.{debit,credit}Account{1,2}`,
  `BusinessTransaction.business/counterAccount` and `VatReportRecord.business`.
- Selecting `__typename` costs nothing on the server, because the executor must run `__resolveType`
  for any selection on an interface field anyway.
- On the client, the generated types (client preset, `codegen.ts`) carry `__typename` only when a
  fragment selects it. urql adds `__typename` at runtime only inside `cacheExchange` or
  `ssrExchange` (`mapTypeNames` in `@urql/core`). This client installs neither
  (`providers/urql.tsx`), so **`__typename` is absent from payloads unless the fragment selects
  it.**

### 1.2 What breaks today, and why

Clicking a tax category named in any counterparty cell goes to `/businesses/<taxCategoryId>`:

1. `businessLoader` (`client/src/router/loaders/business-loader.ts`) runs `BusinessScreen` →
   `business(id: UUID!): Business!`.
2. `Query.business` (`businesses.resolver.ts`) calls `BusinessesProvider.getBusinessByIdLoader`,
   whose SQL is `FROM businesses b INNER JOIN financial_entities` (`businesses.provider.ts`). A tax
   category has no `businesses` row, so the resolver throws
   `GraphQLError('Business ID=… not found', { code: 'NOT_FOUND' })`.
3. The field is non-null, so `data` is `null`. `handleUrqlError` (`providers/urql-error-handler.ts`)
   shows an "Operation Error" toast, and the loader throws `Response('Business not found', 404)`.
4. The nearest `errorElement` is on the pathless protected layout route (`router/config.tsx`), so
   `<ErrorBoundary/>` replaces the whole dashboard, sidebar included, with "Page Not Found".

A successful query would not have helped either. The page's sections are business-only:
`BusinessHeader` renders `<div/>` for anything that is not `LtdFinancialEntity`, and the contact and
configuration forms call `updateBusiness`.

### 1.3 Link-site inventory

Sites that render a `FinancialEntity`, which can be a tax category:

| #   | Component                                                                   | Data (fragment)                                                                                                           | `__typename` today          | Change                                                                                 |
| --- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------- | -------------------------------------------------------------------------------------- |
| 1   | `charges/cells/counterparty.tsx` (`CounterpartyLink`, `MultipleSecurities`) | `ChargeForChargesTableFields.counterparty`, `… on ForeignSecuritiesCharge.counterparties` (`charges/charges-table.tsx`)   | no                          | select it; carry it through `convertChargeFragmentToTableRow` and `CounterpartyEntity` |
| 2   | `transactions-table/cells/counterparty.tsx`                                 | `TransactionForTransactionsTableFields.counterparty` (`transactions-table/columns.tsx`)                                   | no                          | select it                                                                              |
| 3   | `transactions-table/cells-legacy/counterparty.tsx`                          | `TransactionsTableEntityFields.counterparty` (same file)                                                                  | no                          | select it                                                                              |
| 4   | `documents-table/cells/creditor.tsx`, `debtor.tsx`                          | `TableDocumentsRowFields.creditor/debtor` and `missingInfoSuggestions.counterparty/owner` (`documents-table/columns.tsx`) | no                          | select it on all four; suggestions are rendered as links too                           |
| 5   | `ledger-table/counterparty-cell.tsx`                                        | `LedgerRecordsTableFields.{debit,credit}Account{1,2}` (`ledger-table/index.tsx`)                                          | **yes**, prop type drops it | widen `Props` to keep it                                                               |
| 6   | `business-ledger/cells/business-name-cell.tsx`                              | `BusinessLedgerInfo…businessTransactions.business` (`business-ledger/business-extended-info.tsx`)                         | no                          | select it                                                                              |
| 7   | `business-ledger/cells/counter-account-cell.tsx`                            | same query, `counterAccount`                                                                                              | **yes**                     | use the helper                                                                         |
| 8   | `charge-matches/cells/business.tsx`                                         | flattened `businessId/businessName` from `charge.counterparty` (`charge-matches/index.tsx`)                               | no                          | select it; add `businessTypename` to the row                                           |
| 9   | `reports/vat-monthly-report/{expenses,income}-section/columns.tsx`          | `VatReport{Expenses,Income}RowFields.business`                                                                            | no                          | select it                                                                              |

Sites 6 and 7 also render inside the trial-balance report (`trial-balance-report-account.tsx` embeds
`BusinessExtendedInfo`). Tax categories are a large share of the rows there.

Sites that only ever link a business keep `ROUTES.BUSINESSES.DETAIL*`: `businesses/columns.tsx`,
`contracts/cells/client.tsx` and `contracts/issue-documents-modal.tsx` (`Contract.client: Client!`),
`screens/documents/issue-documents/issue-documents-table.tsx`, `screens/securities/columns.tsx`,
`screens/reports/securities-semi-annual-report/sales-appendix.tsx`,
`charges/extended-info/foreign-securities-info.tsx`, `layout/user-nav.tsx`,
`manual-automations/index.tsx`, `tax-categories/tax-category-businesses.tsx` and
`business/balance-section.tsx`.

Tax category names that are not links today but should become entry points:
`tax-categories/cells/name.tsx` (list page), `charges/cells/tax-category.tsx`,
`charge-matches/cells/tax-category.tsx`, and `financial-accounts/financial-account-card.tsx`. The
last one links to `ROUTES.TAX_CATEGORIES` with a `// TODO: Link to specific tax category page`.

### 1.4 What can already be queried for a tax category

| Need                        | Existing query                                                                                                     | Works with a tax-category id?                                                                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entity fields               | `taxCategory(id)`: name, irsCode, isActive, taxExcluded, sortCode, createdAt, businesses                           | yes. **Missing:** `hashavshevetName` (it is in `UpdateTaxCategoryInput`/`InsertTaxCategoryInput` and selected by every provider query, but not exposed) |
| Charges                     | `allCharges(filters: { byBusinesses: [id] })`, the same as `business/charges-section.tsx`                          | yes. `business_array` in `ChargesProvider` takes the union of transaction, document, ledger (all four slots) and misc-expense entities                  |
| Ledger records              | `ledgerRecordsByFinancialEntity(id)` (business page) or `ledgerRecordsByFilters(financialEntityIds, dates, limit)` | the first is buggy (§1.5); the second is correct, date-bounded and limited (default 10 000, `ORDER BY invoice_date`)                                    |
| Running balance             | `businessTransactionsFromLedgerRecords(filters: { businessIDs: [id], fromDate, toDate })`                          | yes. It loads FEs through `FinancialEntitiesProvider` and already supports `type: TAX_CATEGORY` (`business-ledger-filters.tsx`)                         |
| Businesses defaulting to it | `TaxCategory.businesses`, or `allBusinesses(filters: { taxCategoryIds: [id] })`                                    | yes                                                                                                                                                     |
| Transactions / documents    | `transactionsByFinancialEntity(id)`, `recentDocumentsByBusiness(id)`                                               | technically yes. They are surfaced through the Charges tab rather than given their own tabs (§2.3)                                                      |

### 1.5 Pre-existing defects found along the way

- **Ledger-by-entity SQL** (`ledger/providers/ledger.provider.ts`,
  `getLedgerRecordsByFinancialEntityIds`):
  ```sql
  WHERE debit_entity1 IN $$ids OR debit_entity2 IN $$ids
     OR credit_entity1 IN $$ids OR credit_entity1 IN $$ids   -- credit_entity2 never matched
    AND owner_id = $ownerId;                                  -- binds to the last OR term only
  ```
  Tax categories such as VAT often sit in the `*_entity2` slots, so a `credit_entity2` posting is
  never returned. Owner scoping falls back to RLS only, which means the whole read scope in a
  multi-business session. The loader also feeds ledger generation (`recovery-reserve.helper.ts`,
  `vacation-reserve.helper.ts`, `foreign-securities-ledger-generation.resolver.ts`), so fixing it
  changes generated ledgers. It gets a **separate PR** (§7). The new page does not use it.
- **`updateTaxCategory` reactivates on edit** (`tax-categories.resolver.ts`): it passes
  `isActive: fields.isActive ?? true` to `updateFinancialEntity` (`COALESCE($isActive, is_active)`).
  Any name, sort code or IRS code edit on an inactive category therefore makes it active again. The
  fix is `?? null`.
- **The edit form misreports `taxExcluded`**: the `TaxCategoryToUpdate` query
  (`common/modals/edit-tax-category.tsx`) selects neither `taxExcluded` nor `isActive`, so the "Tax
  excluded" switch always opens unchecked.
- **The business screen keeps stale loader data**: `BusinessScreen` renders `loaderData || data`.
  `refetchBusiness` updates `data`, which the screen never shows while `loaderData` exists. Every
  `?tab=` click re-runs `businessLoader`, because React Router revalidates on search changes by
  default. That hides the staleness, at the cost of one query per tab switch.
- `Query.taxCategory` reports every failure, DB errors included, as "not found", and does so without
  a `NOT_FOUND` code. `Query.financialEntity` throws a plain `Error`, which Yoga masks as
  "Unexpected error.". `Query.business` handles both cases correctly and is the model to follow.

## 2. Target UX

### 2.1 Route and URL state

- `/tax-categories/:taxCategoryId` with `?tab=details|charges|ledger|balance|businesses`. The
  default is `details`. An unknown `tab` falls back to the default; the business page renders an
  empty body in that case today.
- The ledger and balance tabs take `?year=YYYY` (default: the current year, or `all`). Links can
  then reproduce a view.
- `/tax-categories/:taxCategoryId/ledger` is the full-screen ledger. A thin
  `TaxCategoryLedgerScreen` reads the param and renders
  `<BusinessLedgerRecordsSingle businessId={taxCategoryId} />`, mirroring
  `/businesses/:businessId/ledger`. The component already accepts a `businessId` prop, and its
  queries take any entity id.
- Tab changes push history entries, as on the business page. The shared hook merges `tab` into the
  existing params rather than replacing them all (`business/index.tsx` currently calls
  `setSearchParams({ tab })`).

### 2.2 Header (`TaxCategoryHeader`)

It has the same sticky layout as `BusinessHeader` and is rendered through the shared
`EntityPageHeader` (§5):

- Icon: `ArrowDown01`, the icon the sidebar uses for Tax Categories (`layout/sidelinks.tsx`).
- Title: the name. Badges: **Tax category** (so it is never mistaken for a business),
  Active/Inactive, and **Tax excluded** when set.
- Subtitle: `Tax category ID: <uuid>`.
- Facts on the right: Sort code (`key — name`), IRS code, Hashavshevet name (when set), Since
  (`createdAt`).

### 2.3 Tabs

| Tab          | Content                                                                                                                                                                                                                                                                                                                                                                                   | Data                                                                                     |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `details`    | An in-page edit form: name, sort code (`SortCodeSelect`, auto-fills IRS code), IRS code, Hashavshevet name, Tax excluded, Active. Read-only created and updated dates. Save is shown only to editor roles (`business_owner`, `accountant`; same pattern as `business/admin/securities-settings-section.tsx`).                                                                             | page fragment; `useUpdateTaxCategory`                                                    |
| `charges`    | Paginated charges table with merge, as on the business page. Description: "Charges whose transactions, documents or ledger records reference this tax category". An "Open in All Charges" link goes to `ROUTES.CHARGES.ALL({ byBusinesses: [id] })`. The all-charges filter already offers tax categories (`useGetFinancialEntities` in `charges-filters/sections/entities-section.tsx`). | `allCharges(filters: { byBusinesses: [id], byOwners: [adminBusinessId] })`               |
| `ledger`     | `LedgerTable` (client-paginated at 100 rows) with a year picker. When the result size equals the limit, a "showing the first N records, narrow the period" notice appears.                                                                                                                                                                                                                | `ledgerRecordsByFilters({ financialEntityIds: [id], fromAnyDate, toAnyDate, ownerIds })` |
| `balance`    | `BusinessExtendedInfo` (running ILS and per-currency balances), bounded by the same year, plus a full-screen button to `/tax-categories/:id/ledger`.                                                                                                                                                                                                                                      | `businessTransactionsFromLedgerRecords`                                                  |
| `businesses` | Businesses that use this category as their default, with the count in the tab label. Reuses `TaxCategoryBusinesses`, plus a link to the businesses directory filtered by `taxCategoryIds: [id]` (`businesses/businesses-filters/schema.ts`).                                                                                                                                              | `TaxCategory.businesses`                                                                 |

These tabs are deliberately left out:

- **Contact, Config (business), Security, Contracts, Integrations, Accounts, Admin.** They are
  business-only.
- **Transactions and Documents tabs.** A tax category is rarely a direct counterparty of
  transactions or documents. When it is, those charges already appear under Charges, because
  `business_array` includes transaction and document entities, and their rows expand from there.
  Revisit if users ask for them (§9).

Radix `TabsContent` unmounts inactive tabs, so each section's query runs only when its tab opens.
That matters for heavy categories such as Input VAT.

### 2.4 New entry points

- The Name cell on the tax-categories list (`tax-categories/cells/name.tsx`) links to the page.
- `charges/cells/tax-category.tsx` and `charge-matches/cells/tax-category.tsx` link to the page when
  an id is present.
- In `financial-accounts/financial-account-card.tsx`, each currency → tax category badge links to
  `ROUTES.TAX_CATEGORIES.DETAIL(taxCategory.id)`, which resolves the TODO.
- Every financial-entity link from §1.3, through `FinancialEntityLink`.

## 3. Routing and type-aware links

### 3.1 Routes (`client/src/router/routes.ts`, `router/config.tsx`, `router/types.ts`)

```ts
TAX_CATEGORIES: {
  ROOT: '/tax-categories',
  ALL: '/tax-categories',
  DETAIL: (taxCategoryId: string, tab?: TaxCategoryTab) =>
    `/tax-categories/${taxCategoryId}${tab ? `?tab=${tab}` : ''}`,
  DETAIL_LEDGER: (taxCategoryId: string) => `/tax-categories/${taxCategoryId}/ledger`,
},
FINANCIAL_ENTITIES: {
  DETAIL: (entity: FinancialEntityRef) => getFinancialEntityHref(entity),
},
```

`ROUTES.TAX_CATEGORIES` changes from a string to an object. Its only two consumers,
`layout/sidelinks.tsx` and `financial-accounts/financial-account-card.tsx`, move to
`ROUTES.TAX_CATEGORIES.ALL` or `.DETAIL`. `tsc` catches anything missed.

In `config.tsx`, the `tax-categories` leaf becomes a parent, mirroring `businesses`:

```ts
{ path: 'tax-categories', handle: { breadcrumb: 'Tax Categories' }, children: [
  { index: true, element: withSuspense(TaxCategories), handle: { title: 'Tax Categories' } },
  { path: ':taxCategoryId', loader: taxCategoryLoader, shouldRevalidate: shouldRevalidateEntityScreen,
    element: withSuspense(TaxCategoryScreen),
    handle: { title: (d?: TaxCategoryScreenQuery) => d?.financialEntity?.name ?? 'Tax Category', breadcrumb: 'Details' } },
  { path: ':taxCategoryId/ledger', element: withSuspense(TaxCategoryLedgerScreen, <TableSkeleton />),
    handle: { title: 'Tax Category Ledger', breadcrumb: 'Ledger' } },
]}
```

`router/types.ts` gains `TaxCategoryParams` and `validateTaxCategoryParams`. The
`shouldRevalidateEntityScreen` helper returns `false` when only the search string changed (a tab or
year switch) and `defaultShouldRevalidate` otherwise. A `useRevalidator().revalidate()` call after a
save still refetches, because the URL is unchanged in that case. The business route adopts the same
helper.

### 3.2 The link primitive

`client/src/router/routes.ts`:

```ts
export type FinancialEntityTypename =
  'LtdFinancialEntity' | 'PersonalFinancialEntity' | 'TaxCategory'
/** `__typename` is required-but-nullable on purpose: forgetting to select it is a type error. */
export type FinancialEntityRef = { id: string; __typename: FinancialEntityTypename | undefined }

export function getFinancialEntityHref({ id, __typename }: FinancialEntityRef): string {
  return __typename === 'TaxCategory'
    ? ROUTES.TAX_CATEGORIES.DETAIL(id)
    : ROUTES.BUSINESSES.DETAIL(id)
}
```

`client/src/components/common/financial-entity-link.tsx` (exported from `common/index.ts`):

```tsx
type Props = {
  entity: FinancialEntityRef & { name?: string | null }
  children?: ReactNode // defaults to entity.name
  className?: string // e.g. the ledger cell's `line-through`
  newTab?: boolean // default true: every current site opens a new tab
}
```

The component renders
`<Link to={getFinancialEntityHref(entity)} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} className={cn('inline-flex items-center font-semibold', className)}>`.
That attribute set is currently repeated at all nine sites, with inconsistent `rel` values.
Generated fragment types that select `__typename` are a union of
`{ __typename: 'LtdFinancialEntity' | …; id; name }`, which satisfies `FinancialEntityRef` directly.

### 3.3 Fallback when the type is unknown

| Option                                                                                                                                     | Pros                                                                                                                                      | Cons                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Typed hrefs only                                                                                                                        | canonical URL on hover, copy and middle-click; no extra request                                                                           | a missed site or a stale bookmark still lands on the 404                                                                                            |
| B. New `/financial-entities/:id` route whose loader queries `financialEntity(id) { __typename }` and redirects                             | neutral URL; works without the type                                                                                                       | an extra round trip per click; a new URL namespace; does nothing for existing `/businesses/<taxCategoryId>` URLs (bookmarks, history, shared links) |
| **C. Self-healing detail routes**: both screens query the `financialEntity` root, and each loader redirects when the type is the other one | fixes existing URLs; no extra request on the happy path (one query either way); a missed link costs one redirect instead of an error page | `/businesses/:id` doubles as the fallback URL, which reads oddly                                                                                    |

**Recommendation: A + C.** Typed links are the primary mechanism, so URLs are canonical and the
compiler enforces `__typename`. C is the safety net. B adds a request and a namespace and still does
not fix URLs that already exist. If a neutral URL is wanted later, B can reuse C's redirect helper,
which is a few lines.

C in detail:

```graphql
query BusinessScreen($businessId: UUID!) {
  financialEntity(id: $businessId) {
    __typename
    id
    ... on Business {
      ...BusinessPage
    }
  }
}
query TaxCategoryScreen($taxCategoryId: UUID!) {
  financialEntity(id: $taxCategoryId) {
    __typename
    id
    name
    ... on TaxCategory {
      ...TaxCategoryPage
    }
  }
}
```

A shared `redirectToEntityType(entity, expected, request)` helper in `router/loaders/` throws
`redirect(getFinancialEntityHref(entity) + tab)` when `entity.__typename` differs from `expected`.
It keeps `?tab=` only when that tab exists on the target page (`ledger`, `balance` and `charges`
exist on both). When the entity is missing it throws `Response(404)` as today. The components' own
`useQuery` fallback (used when no loader ran) renders `<Navigate replace>` under the same rule.
`financialEntity` already merges the subtype row in `__resolveType`, so `...BusinessPage` resolves
exactly as it does through `Charge.counterparty` today.

### 3.4 Adoption

Each site in §1.3 adds `__typename` next to `id name` and swaps its `<Link>` for
`<FinancialEntityLink>`. Data that is not passed as a fragment (`CounterpartyEntity`,
`ChargeMatchRow`, `CounterpartyCell`'s `Props`) gains a `__typename` field. No server change is
needed. Run `yarn generate` once afterwards.

## 4. Server and GraphQL changes

All of these are additive or bug fixes. No field is removed or renamed.

| Change                                                                                                                                                                                              | Where                                                                     | Compatibility                               |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------- |
| `TaxCategory.hashavshevetName: String` with resolver `parent => parent.hashavshevet_name ?? null`. Without it the default resolver serves `null`, the trap `tax-category-fields.test.ts` documents. | `tax-categories.graphql.ts`, `tax-categories.resolver.ts`                 | additive, nullable                          |
| `Query.taxCategory`: `GraphQLError(…, { extensions: { code: 'NOT_FOUND' } })` for a miss; a plain `Error` (masked) for a DB failure                                                                 | `tax-categories.resolver.ts`                                              | error shape only                            |
| `Query.financialEntity`: the same treatment                                                                                                                                                         | `financial-entities.resolver.ts`                                          | error shape only (masked → visible message) |
| `updateTaxCategory`: `isActive: fields.isActive ?? null`                                                                                                                                            | `tax-categories.resolver.ts`                                              | bug fix                                     |
| _(separate PR)_ `getLedgerRecordsByFinancialEntityIds`: match `credit_entity2` and parenthesise the ORs before `AND owner_id`                                                                       | `ledger.provider.ts`                                                      | changes ledger-generation inputs (§8)       |
| _(optional, see §9)_ `ChargeFilter.byTaxCategories: [UUID!]`, filtering `enriched_charges.tax_category_id`, which is already computed as `COALESCE(c.tax_category_id, tcm.tax_category_id)`         | `charges.graphql.ts`, `filtered-charges.helper.ts`, `charges.provider.ts` | additive input field                        |

Two existing behaviours are reused and documented rather than changed:

- `ChargeFilter.byBusinesses` already means "any financial entity on the charge", including ledger
  entities. Its description ("Include only charges including specific business") should say so.
- `ledgerRecordsByFinancialEntity` loses its only client consumer once the shared ledger section
  moves to `ledgerRecordsByFilters`. Mark it `@deprecated(reason: "use ledgerRecordsByFilters")`
  rather than removing it. The MCP server already uses `ledgerRecordsByFilters`.

Run `yarn generate` after the typeDefs changes. The schema check (`hive schema:check` in
`.github/workflows/graphql-schema-check.yml`) should pass, because nothing is removed or renamed.

## 5. Shared abstractions

New folder `client/src/components/financial-entity/`. It is named after the GraphQL interface, holds
what both detail pages use, and contains no business-only code.

| Extract                                                                                                                                                                                                                                                                                                                                                                                    | From                                                           | Consumers                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `use-entity-tab.ts`: `useEntityTab(tabs: readonly string[], defaultTab)` returns `[activeTab, setTab]`. It reads `?tab=`, falls back on unknown values, and merges into the existing search params.                                                                                                                                                                                        | `business/index.tsx`                                           | both pages                                                                                        |
| `entity-page-layout.tsx`: `EntityPageLayout({ header, tabs: EntityTab[], defaultTab })`, where `EntityTab = { value, label, icon: LucideIcon, content: ReactNode, hidden?: boolean }`. It renders `Tabs`/`TabsList`/`TabsContent` with the existing classes, derives the grid from the visible-tab count instead of the hard-coded `lg:grid-cols-8`, and clears `FiltersContext` on mount. | `business/index.tsx`                                           | both pages; `Business` becomes a list of tab configs with the same values and default (`contact`) |
| `entity-page-header.tsx`: presentational `EntityPageHeader({ icon, title, badges, subtitle, facts: { label, value }[] })`                                                                                                                                                                                                                                                                  | `business/business-header.tsx`                                 | `BusinessHeader` and `TaxCategoryHeader` both render through it                                   |
| `sections/charges-section.tsx`: `ChargesSection({ entityId, description })`. Operation renamed `FinancialEntityChargesSection`.                                                                                                                                                                                                                                                            | `business/charges-section.tsx`                                 | both                                                                                              |
| `sections/ledger-section.tsx`: `LedgerSection({ entityId, defaultYear })` on `ledgerRecordsByFilters`. Businesses default to `'all'` (today's behaviour, now including `credit_entity2` rows); tax categories default to the current year.                                                                                                                                                 | `business/ledger-section.tsx`                                  | both                                                                                              |
| `sections/balance-section.tsx`: `BalanceSection({ entityId, fullscreenHref, filter })`                                                                                                                                                                                                                                                                                                     | `business/balance-section.tsx`                                 | both                                                                                              |
| `common/financial-entity-link.tsx` and `getFinancialEntityHref` (§3.2)                                                                                                                                                                                                                                                                                                                     | nine inline `<Link>`s                                          | all financial-entity link sites                                                                   |
| `common/forms/tax-category-form.tsx`: `TaxCategoryForm({ taxCategory, onSaved, submitLabel })`, built on `ModifyTaxCategoryFields`, which gains `hashavshevetName` and `isActive` fields. Defaults now include `taxExcluded` and `isActive`.                                                                                                                                               | `EditTaxCategoryForm` in `common/modals/edit-tax-category.tsx` | the edit modal (list page) and the Details tab                                                    |

These stay where they are. `business/transactions-section.tsx` and `documents-section.tsx` already
take any entity id but have a single consumer, so they move only when a second one appears. Contact,
configurations, security, client and admin sections are business-only.

The new page lives in `client/src/components/tax-category/`, beside `tax-categories/` (the list),
the same way `business/` sits beside `businesses/`:

- `index.tsx`: `TaxCategoryPage` with fragment
  `TaxCategoryPage on TaxCategory { id ...TaxCategoryHeader ...TaxCategoryDetailsSection businesses { id name } }`.
- `tax-category-header.tsx` (fragment `TaxCategoryHeader`), `details-section.tsx` (fragment
  `TaxCategoryDetailsSection`), and `businesses-section.tsx`.
- The screen is `components/screens/tax-categories/tax-category.tsx` (`TaxCategoryScreen`) and the
  loader is `router/loaders/tax-category-loader.ts`, both modelled on the business ones. The screen
  takes loader data as the source of truth and refreshes with `useRevalidator()` after a save. It
  does not use `loaderData || data` (§1.5). The business screen gets the same fix in the extraction
  PR.

## 6. Testing strategy

The client conventions apply (`packages/client/CLAUDE.md`). **The package has no
`@testing-library`**: tests render with `createRoot` and `act` in happy-dom and mock `urql` with
`vi.mock` (see `tax-categories/__tests__/index.test.tsx`). Run `yarn generate` first, and run
`tsc --noEmit` alongside the suite.

**Client unit tests**

- `router/__tests__/financial-entity-routes.test.ts`: `getFinancialEntityHref` for each typename and
  for `undefined`; `ROUTES.TAX_CATEGORIES.DETAIL` with and without a tab.
- `components/common/__tests__/financial-entity-link.test.tsx`: the href for each type; that
  `target`, `rel` and `className` merge; that a click does not reach a parent `onClick` (charge rows
  toggle on click).
- `components/financial-entity/__tests__/use-entity-tab.test.tsx`: the default tab, fallback on an
  unknown tab, and that `setTab` keeps unrelated params (via a `useLocation` probe, as in the
  tax-categories test).
- `router/loaders/__tests__/business-loader.test.ts` and `tax-category-loader.test.ts`, mocking
  `getUrqlClient` as `all-charges-loader.test.ts` does: data is returned for the matching type, the
  redirect goes to the other page, `?tab=` is kept only when valid, and a missing entity gives 404.
- `components/tax-category/__tests__/tax-category-page.test.tsx`: the tabs render; the header shows
  sort code, IRS code and badges; an inactive category shows "Inactive"; the businesses tab label
  shows the count. Section components are mocked.
- `components/tax-category/__tests__/details-section.test.tsx`: the form opens with `taxExcluded`
  and `isActive` from the data (the regression from §1.5); submit calls `updateTaxCategory`; Save is
  hidden for non-editor roles.
- Representative link sites: `ledger-table` `CounterpartyCell` and `documents-table` `Creditor` get
  a tax-category href. Existing tests that assert business hrefs
  (`foreign-securities-info.test.tsx`, `screens/securities/__tests__/index.test.tsx`,
  `tax-categories/__tests__/index.test.tsx`, `manual-automations.test.tsx`) must pass unchanged.

**Storybook.** `src/__tests__/stories.test.tsx` mounts every story in CI, so stories must render
without a backend. New stories:

- `common/financial-entity-link.stories.tsx`: Business, TaxCategory, and Unknown type.
- `financial-entity/entity-page-header.stories.tsx`: presentational, with and without facts and
  badges.
- `tax-category/tax-category-header.stories.tsx` and `tax-category/tax-category-page.stories.tsx`:
  fragment data built with `makeFragmentData` from `gql/index.js`. The page story opens on
  `details`, which needs no section query. For manual checks against data, `yarn mock:server`
  auto-mocks the schema, as `screens/charges/all-charges.stories.tsx` describes.

**Server**

- `resolvers/__tests__/tax-category-fields.test.ts`: add a `hashavshevetName` row, including the
  `null` case.
- New `tax-category-query.test.ts` and `financial-entity-query.test.ts`, mirroring
  `business-query.test.ts`: `NOT_FOUND` on a miss, and a masked error on a loader failure.
- An `updateTaxCategory` unit test: omitting `isActive` passes `null` to `updateFinancialEntity`.
- In the separate ledger PR: an integration test in the style of
  `businesses-filters.integration.test.ts` that seeds records with the entity in each of the four
  slots and for two owners. The ledger scenario integration tests must stay green.

## 7. Delivery plan (small PRs, squash-merged)

1. **Server**: `hashavshevetName`, the `NOT_FOUND` codes, the `isActive` fix, and the `byBusinesses`
   description (no client change).
2. **Client, refactor only**: the `financial-entity/` shell, header and sections. The business page
   moves onto them, `BusinessScreen` stops showing stale loader data, and `shouldRevalidate` is
   added. Business tab URLs stay the same.
3. **Client, the page**: the tax-category route, screen, loader and page, `ROUTES.TAX_CATEGORIES` as
   an object, `TaxCategoryForm`, and the new entry points from §2.4.
4. **Client, the links**: `FinancialEntityLink`, `__typename` in the §1.3 fragments, and the
   self-healing loaders from §3.3. This PR closes the bug.
5. **Server, separate**: the ledger-by-entity SQL fix (§1.5), after an accountant reviews its effect
   on reserve and securities ledgers.
6. _Optional_: `ChargeFilter.byTaxCategories` and a charges-tab toggle (§9).

PR 3 has to land before PR 4. Otherwise tax-category links would point at a route that does not
exist yet. If the bug fix is wanted first, PR 4's loader redirect can ship alone once PR 3 is in.

## 8. Risks

- **Heavy categories.** Input VAT, Output VAT and general income are referenced by most charges:
  - The Charges tab is server-paginated (limit 10), and its cost equals today's business tab,
    because `byBusinesses` is applied after the same enrichment.
  - `businessTransactionsFromLedgerRecords` (Balance) loads every matching charge and then its
    ledger, so it must be year-bounded by default.
  - The Ledger tab caps at the `limit` with ascending order, so an unbounded query would drop the
    newest records. It is year-bounded and shows the truncation notice.
- **Ledger SQL fix side effects.** Recovery-reserve, vacation-reserve and foreign-securities ledger
  generation will start seeing `credit_entity2` rows, and owner scoping will tighten. That is
  correct, but it can change regenerated ledgers. Hence the separate PR, the review, and locked
  periods (`lockLedgerRecords`) as the guard.
- **Missed `__typename`.** The required `__typename` key on `FinancialEntityRef` makes an omission a
  compile error. The self-healing loaders cover runtime gaps.
- **Business page regressions from the extraction.** Tab values and the default stay unchanged. The
  extraction PR changes no behaviour other than the unknown-tab fallback, merged search params, and
  the ledger section now including `credit_entity2` rows (a fix).
- **Edit permissions.** `updateTaxCategory` requires `business_owner` or `accountant`. Other roles
  see a read-only Details tab instead of an error toast.

## 9. Open questions for the product owner

1. **Default tab.** This design uses `details` because it is cheap and mirrors the business page's
   `contact`. A user who clicks "Input VAT" in a ledger row may expect `ledger` or `balance`
   instead.
2. **Charges tab semantics.** It currently means "charges that touch this category in transactions,
   documents or ledger", which needs no server change. Should it also, or instead, offer "charges
   assigned this tax category" (`charges.tax_category_id` or the business default)? That needs the
   additive `byTaxCategories` filter.
3. **Is the Hashavshevet name still relevant?** The frozen `hashavshevet-mesh` package has no
   consumers. If the name is not needed, drop it from the header and form, and the server field with
   it.
4. **System roles.** Should the page show which admin-context roles this category fills? There are
   about 40 `AdminContextInfo.*TaxCategory` fields (Input VAT, Fee, Exchange rate, and others). This
   is useful context, but it needs either a large client query or a new `TaxCategory.systemRoles`
   server field. It is proposed for a follow-up.
5. **Transactions and Documents tabs** for categories that are direct counterparties. They are left
   out for now (§2.3). Are there real cases?
6. **Default period** for ledger and balance: the current calendar year, or the last 12 months?

## 10. Out of scope

- Creating, deleting or merging tax categories from the page.
  `FinancialEntitiesProvider.deleteFinancialEntityById` and `replaceFinancialEntity` handle the tax
  category type, but no tax-category mutation reaches them. Only `mergeBusinesses` calls
  `replaceFinancialEntity`.
- Financial accounts mapped to the category (via `financial_accounts_tax_categories`), a possible
  follow-up tab.
- The `PersonalFinancialEntity` page (that type is never resolved today; the helper routes it to the
  business page).
- Linking entity names on screens that show them as plain text, such as the misc-expenses extended
  info and the trial-balance name column. These can adopt `FinancialEntityLink` later with no design
  change.
- The MCP server and other packages build no client URLs and are unaffected.
