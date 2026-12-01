# Tax Category Detail Page — Implementation Plan

This plan implements [design.md](./design.md) as a stack of small PRs. Each PR branches from the one
before it and is squash-merged in order.

## Ground rules (every step)

- **Branches and PRs.**
  - Branch name: `tax-category-page/step-NN-<slug>`, with a two-digit step number, for example
    `tax-category-page/step-08-read-only-page`.
  - The PR's base is the previous step's branch; step 1's base is `main`.
  - The PR description names the step it implements and links this plan, for example "Implements
    step 8 of `docs/tax-category-page/plan.md`" (linked).
- **Tests first.** Write the listed test cases before the code. For refactor steps, the
  characterization test is written against the current component and committed in the same PR, where
  it must pass both before and after the change. A step is done only when the suite's test count has
  not dropped.
- **No orphan code.** Everything a step adds is used by the running app by the end of that step.
  Shared pieces are extracted by moving an existing consumer onto them.
- **Stories** are required for new presentational components only. CI mounts every story
  (`src/__tests__/stories.test.tsx`), so a story must render without a backend: pass plain props, or
  fragment data built with `makeFragmentData`.
- **Checks before pushing:**
  - `yarn generate`, `yarn lint`, `yarn test`.
  - For the client, `yarn workspace @accounter/client build` (runs `tsc`, which type-checks the
    tests too).
  - For the server, `yarn workspace @accounter/server typecheck`.
- **Changeset.** Every PR adds `.changeset/<slug>.md`. The `require-changeset` workflow ignores file
  names that start with `@accounter`, so the slug must not. Bumps: `patch` for fixes and refactors,
  `minor` for user-visible features. Each step names the packages it bumps.
- **Size.** Roughly 100–400 changed lines per step, excluding generated files and stories. The
  estimates below include tests.

## Step overview

| #   | Title                                                                                     | Packages       | Size |
| --- | ----------------------------------------------------------------------------------------- | -------------- | ---- |
| 1   | `fix(server): return NOT_FOUND from the taxCategory and financialEntity queries`          | server         | ~120 |
| 2   | `fix(server): keep a tax category's active flag when an update omits it`                  | server         | ~110 |
| 3   | `fix(client): tax category edit form opens with its stored tax-excluded and active state` | client         | ~260 |
| 4   | `fix(client): business page shows saved changes and stops reloading on tab switches`      | client         | ~170 |
| 5   | `refactor(client): extract useEntityTab for detail-page tab state`                        | client         | ~280 |
| 6   | `refactor(client): extract EntityPageLayout from the business page`                       | client         | ~330 |
| 7   | `refactor(client): render BusinessHeader through a presentational EntityPageHeader`       | client         | ~230 |
| 8   | `feat(client): read-only tax category detail page`                                        | client         | ~330 |
| 9   | `feat(client): edit a tax category from its details tab`                                  | client         | ~170 |
| 10  | `fix(client): send tax-category ids opened as businesses to the tax category page`        | client         | ~320 |
| 11  | `feat(client): type-aware FinancialEntityLink in the charges and ledger tables`           | client         | ~320 |
| 12  | `fix(client): type-aware counterparty links in the transactions and documents tables`     | client         | ~330 |
| 13  | `fix(client): type-aware links in the business ledger, charge matches and VAT report`     | client         | ~280 |
| 14  | `feat(client): charges tab on the tax category page`                                      | client, server | ~250 |
| 15  | `refactor(client): business ledger tab reads ledgerRecordsByFilters`                      | client, server | ~200 |
| 16  | `feat(client): ledger tab with a year filter on the tax category page`                    | client         | ~350 |
| 17  | `feat(client): balance tab and full-screen ledger for tax categories`                     | client         | ~230 |
| 18  | `feat(client): businesses tab on the tax category page`                                   | client         | ~200 |
| 19  | `feat(client): link tax category names to their page`                                     | client         | ~180 |

Milestones:

- **Step 8** ships a usable, read-only page, reachable from the tax-categories list.
- **Step 10 fixes the reported bug.** From then on, every tax-category link lands on the tax
  category page, by one redirect for now.
- **Step 13** makes every link canonical, with no redirect hop.
- **Step 18** completes the page.

The bug fix cannot come before step 8, because tax-category links must not point at a route that
does not exist yet. Step 8 needs steps 3, 4, 6 and 7. Steps 1 and 2 are independent and cheap, so
they go first. If the fix becomes urgent, there are two ways to land it sooner: swap steps 9 and 10
(they do not depend on each other), or move step 2 after step 10.

Real dependencies, beyond stack order:

- 8 needs 3, 4, 6 and 7.
- 9 needs 2 and 8.
- 10 needs 1 and 8.
- 11 needs 10 (for `getFinancialEntityHref`), and 12, 13 and 19 need 11 (for `FinancialEntityLink`).
- 14, 16, 17 and 18 need 8.
- 16 needs 15, and 17 needs 16.

Steps 1–4 have no dependencies on each other.

Outside this stack: the ledger-by-entity SQL fix (design §1.5 and §10).

---

## Step 1 — `fix(server): return NOT_FOUND from the taxCategory and financialEntity queries`

- **Goal:** `taxCategory(id)` and `financialEntity(id)` report a missing id as a visible
  `NOT_FOUND`, and report a failed load as a masked server error. This is what `business(id)`
  already does. The loaders in steps 8 and 10 rely on it.
- **Depends on:** nothing.
- **Changeset:** `@accounter/server: patch`.
- **Files:** `packages/server/src/modules/financial-entities/resolvers/tax-categories.resolver.ts`,
  `…/resolvers/financial-entities.resolver.ts`. New tests in `…/resolvers/__tests__/`.
- **In scope:**
  - A miss throws `GraphQLError('… ID="<id>" not found', { extensions: { code: 'NOT_FOUND' } })`.
  - A loader rejection is rethrown as a plain `Error`, which Yoga masks, instead of being reported
    as "not found".
- **Out of scope:** schema changes and client changes.
- **Tests** (`tax-category-query.test.ts` and `financial-entity-query.test.ts`, in the style of
  `business-query.test.ts`):
  - It resolves the row when the loader returns one.
  - On a miss it throws a `GraphQLError` with `extensions.code === 'NOT_FOUND'`, and the message
    contains the id.
  - When the loader rejects, the error is not a `GraphQLError` (so Yoga masks it), and its message
    does not say "not found".
- **Stories:** none.
- **Acceptance:** server unit tests are green, and `hive schema:check` reports no change.

## Step 2 — `fix(server): keep a tax category's active flag when an update omits it`

- **Goal:** editing a tax category's name, sort code or IRS code no longer reactivates an inactive
  category (design §1.5).
- **Depends on:** nothing.
- **Changeset:** `@accounter/server: patch`.
- **Files:** `…/financial-entities/resolvers/tax-categories.resolver.ts`, plus a new test
  `…/resolvers/__tests__/update-tax-category.test.ts`.
- **In scope:** `isActive: fields.isActive ?? null` in `updateTaxCategory`.
- **Out of scope:** `irsCode` clearing semantics (`COALESCE` keeps the old value) and
  `insertTaxCategory`.
- **Tests:**
  - A name-only update calls `updateFinancialEntity` with `isActive: null`.
  - `isActive: false` is passed through as `false`, and `true` as `true`.
  - A `taxExcluded`-only update does not call `updateFinancialEntity`, and does call
    `TaxCategoriesProvider.updateTaxCategory` with `taxExcluded`.
  - On success it returns the reloaded category. When the provider rejects, it returns a
    `CommonError`.
- **Stories:** none.
- **Acceptance:** server unit tests are green.

## Step 3 — `fix(client): tax category edit form opens with its stored tax-excluded and active state`

- **Goal:**
  - Fix the edit modal on the list page: its "Tax excluded" switch always opens unchecked.
  - Add an Active switch to the modal.
  - Extract the form so the Details tab (step 8) can reuse it.
- **Depends on:** nothing. Pairs naturally with step 2.
- **Changeset:** `@accounter/client: patch`.
- **Files:**
  - New `packages/client/src/components/common/forms/tax-category-form.tsx`: `TaxCategoryForm` and
    fragment
    `TaxCategoryFormFields on TaxCategory { id ownerId name sortCode { id key name } irsCode taxExcluded isActive }`.
  - `common/modals/edit-tax-category.tsx`: `TaxCategoryToUpdate` spreads the fragment, and the modal
    renders `TaxCategoryForm`.
  - `common/forms/modify-tax-category-fields.tsx`: an Active switch in edit mode only, and
    `checked={!!field.value}`.
- **In scope:**
  - `TaxCategoryForm({ data, onSaved })`, holding the submit logic moved from `EditTaxCategoryForm`
    unchanged.
  - Default values that include `taxExcluded` and `isActive`.
- **Out of scope:** the insert modal's fields (the Active switch is hidden there), and a read-only
  mode (that comes in step 8).
- **Tests** (`common/forms/__tests__/tax-category-form.test.tsx`; mock `use-update-tax-category.js`
  and `SortCodeSelect`, and wrap in `UserContext`):
  - The "Tax excluded" switch is checked when `taxExcluded: true` (the regression) and unchecked
    when it is false.
  - The "Active" switch is unchecked when `isActive: false`.
  - `ModifyTaxCategoryFields` with `isInsert` renders no Active switch.
  - Submit calls `updateTaxCategory({ taxCategoryId, fields })`. The fields include the numeric
    `sortCode`, `irsCode`, `taxExcluded` and `isActive`.
  - `onSaved(id)` runs after a successful save, and not when the hook resolves `void`.
- **Stories:** none. The form is a container with a mutation hook.
- **Acceptance:**
  - On the list page, editing a tax-excluded category shows the switch on.
  - Toggling Active off and saving persists; with step 2, it stays off after a later name edit.

## Step 4 — `fix(client): business page shows saved changes and stops reloading on tab switches`

- **Goal:** fix the business screen's stale loader data (design §1.5), and add the revalidation rule
  that step 8 reuses.
- **Depends on:** nothing.
- **Changeset:** `@accounter/client: patch`.
- **Files:**
  - New `client/src/router/loaders/should-revalidate-entity-screen.ts`, exported from
    `loaders/index.ts`.
  - `router/config.tsx`: `shouldRevalidate` on `businesses/:businessId`.
  - `components/screens/businesses/business.tsx`.
- **In scope:**
  - `shouldRevalidateEntityScreen` returns `false` when only the search string changed on the same
    pathname. Otherwise it returns `defaultShouldRevalidate`.
  - `refetchBusiness` calls `useRevalidator().revalidate()` when loader data exists. Otherwise it
    calls the urql refetch with `requestPolicy: 'network-only'`.
- **Out of scope:** the business sections themselves.
- **Tests:**
  - `router/loaders/__tests__/should-revalidate-entity-screen.test.ts`:
    - A search-only change returns `false`.
    - A pathname change returns `defaultShouldRevalidate`, for both `true` and `false`.
    - Identical URLs (a revalidator call) return `defaultShouldRevalidate`.
  - `screens/businesses/__tests__/business-screen.test.tsx` (mock `@/components/business/index.js`
    to capture props, and mock `useLoaderData` and `useRevalidator`):
    - With loader data, the `refetchBusiness` it passes calls `revalidate()` and not urql.
    - Without loader data, it refetches through urql with `network-only`.
- **Stories:** none.
- **Acceptance:**
  - Saving contact info updates the header without navigating away.
  - Switching tabs issues no `BusinessScreen` request (check the network panel).

## Step 5 — `refactor(client): extract useEntityTab for detail-page tab state`

- **Goal:** move `?tab=` handling out of `business/index.tsx` into a shared hook.
- **Depends on:** nothing (stacked on 4).
- **Changeset:** `@accounter/client: patch`.
- **Files:** new `client/src/components/financial-entity/use-entity-tab.ts`, and
  `components/business/index.tsx`.
- **In scope:**
  - `useEntityTab(allowedTabs, defaultTab)` returns `[activeTab, setTab]`.
  - An unknown or disallowed tab falls back to the default without rewriting the URL.
  - `setTab` merges into the existing params and pushes a history entry, as today.
  - The business page computes `allowedTabs` from its client, admin and security flags.
- **Out of scope:** the tabs markup (step 6).
- **Tests:**
  - **First**, `business/__tests__/business-page.test.tsx` (characterization; the sections are
    mocked):
    - The default tab is `contact`, and `?tab=ledger` shows the ledger section.
    - Client flags add Contracts and Integrations; admin flags add Accounts, Admin and Admin Config;
      the security flag adds Security.
    - On a client, `?tab=charts` shows the charts content even though it has no trigger.
    - New case: `?tab=bogus` shows the contact content.
  - `financial-entity/__tests__/use-entity-tab.test.tsx`, using a `MemoryRouter` and a `useLocation`
    probe:
    - With no `tab`, it returns the default; with a valid tab, that tab.
    - An unknown tab gives the default, and the URL is left unchanged.
    - A disallowed tab gives the default.
    - `setTab('ledger')` keeps `year=2026` and other params.
    - `setTab` is a PUSH navigation.
- **Stories:** none (a hook).
- **Acceptance:** business tab URLs and behaviour are unchanged, except the `bogus` fallback.

## Step 6 — `refactor(client): extract EntityPageLayout from the business page`

- **Goal:** the business page becomes a list of tab configs rendered by a shared shell.
- **Depends on:** 5.
- **Changeset:** `@accounter/client: patch`.
- **Files:** new `financial-entity/entity-page-layout.tsx`, and `business/index.tsx`.
- **In scope:**
  - `EntityPageLayout({ header, tabs, defaultTab })`, where
    `EntityTab = { value, label, icon, content, enabled?, listed? }`:
    - `enabled: false` gives no trigger, no content, and a URL fallback.
    - `listed: false` makes the content reachable by URL only. It keeps the business `charts` tab
      exactly as it is.
  - The shell uses `useEntityTab` and clears `FiltersContext` on mount.
  - The grid column class comes from a literal lookup map, such as `{ 7: 'lg:grid-cols-7', … }`.
    Tailwind v4 only generates class names it finds as literals in the source, so an interpolated
    `` `lg:grid-cols-${n}` `` would silently produce no CSS.
- **Out of scope:** the header (step 7) and the sections.
- **Tests:**
  - `business-page.test.tsx` from step 5 passes unchanged.
  - `financial-entity/__tests__/entity-page-layout.test.tsx`:
    - There is one trigger per enabled, listed tab, carrying its label.
    - A disabled tab has neither trigger nor content, and its URL value falls back.
    - An unlisted tab renders its content by URL but has no trigger.
    - Only the active tab's content is mounted.
    - Clicking a trigger sets `?tab=`.
    - The header slot renders.
    - `setFiltersContext(null)` is called on mount.
    - The grid class matches the visible-tab count.
- **Stories:** `financial-entity/entity-page-layout.stories.tsx` with a placeholder header and three
  static tabs. Variants: an unlisted tab, and an initial `?tab=` set through
  `parameters.router.initialEntries`.
- **Acceptance:** the business page looks and behaves the same; the diff is mostly deletions in
  `business/index.tsx`.

## Step 7 — `refactor(client): render BusinessHeader through a presentational EntityPageHeader`

- **Goal:** extract a shared presentational header.
- **Depends on:** 6.
- **Changeset:** `@accounter/client: patch`.
- **Files:** new `financial-entity/entity-page-header.tsx`, and `business/business-header.tsx`.
- **In scope:**
  - `EntityPageHeader({ icon, title, badges, subtitle, facts })` with `facts: { label, value }[]`.
    It keeps the current sticky header markup and classes.
  - `BusinessHeader` maps its fragment onto it. It still renders nothing for a non-Ltd entity,
    keeping the existing TODO.
- **Out of scope:** the tax category header (step 8).
- **Tests:**
  - **First**, `business/__tests__/business-header.test.tsx` (characterization):
    - An Ltd shows its name, Active or Inactive, and the Admin and Client badges.
    - Tax ID appears only with a `governmentId`.
    - "Since" uses the `MMM yyyy` format.
    - A non-Ltd entity renders nothing.
  - `financial-entity/__tests__/entity-page-header.test.tsx`:
    - The title, subtitle and badges render, in order.
    - Each fact shows its label and value.
    - The facts block is absent when the list is empty.
- **Stories:** `financial-entity/entity-page-header.stories.tsx` with these variants: business-like
  (`Building2` icon, badges, two facts), tax-category-like, a long wrapping title, and no facts.
- **Acceptance:** the business header is visually unchanged.

## Step 8 — `feat(client): read-only tax category detail page`

- **Goal:** `/tax-categories/:taxCategoryId` exists and is useful on its own. It shows a header and
  a read-only Details tab, and the list page links to it. Editing on the page comes in step 9; until
  then, the list page's edit modal remains the way to edit.
- **Depends on:** 3, 4, 6, 7 (and 1 for clean 404 messages).
- **Changeset:** `@accounter/client: minor`.
- **Files:**
  - `router/routes.ts`:
    - `TAX_CATEGORIES` becomes an object `{ ROOT, ALL, DETAIL(id, tab?) }`.
    - Adds `TAX_CATEGORY_TABS = ['details'] as const` and the `TaxCategoryTab` type.
  - `layout/sidelinks.tsx` and `financial-accounts/financial-account-card.tsx` switch to `.ALL`.
  - `router/types.ts`: `TaxCategoryParams` and `validateTaxCategoryParams`.
  - New `router/loaders/tax-category-loader.ts`, plus its `index.ts` export.
  - `router/config.tsx`: `tax-categories` becomes a parent with an index route and a
    `:taxCategoryId` child. The child has the loader and `shouldRevalidateEntityScreen`; its title
    is the category name and its breadcrumb is `Details`.
  - New `components/screens/tax-categories/tax-category.tsx`: `TaxCategoryScreen`, whose query is
    rooted at `financialEntity` with `… on TaxCategory { ...TaxCategoryPage }`.
  - New `components/tax-category/index.tsx` (`TaxCategoryPage` on `EntityPageLayout`, one tab),
    `tax-category/tax-category-header.tsx` (fragment `TaxCategoryHeader`, via `EntityPageHeader`),
    and `tax-category/details-section.tsx` (renders `TaxCategoryForm` with `readOnly`).
  - `common/forms/tax-category-form.tsx`: a `readOnly` prop, which wraps the fields in
    `<fieldset disabled>` and hides Save.
  - `tax-categories/cells/name.tsx`: the name links to `ROUTES.TAX_CATEGORIES.DETAIL(id)`.
- **In scope:** the header shows the "Tax category" badge, Active/Inactive, "Tax excluded", and the
  facts Sort code (`key — name`), IRS code and Since.
- **Out of scope:**
  - Saving from the page (step 9).
  - The redirect when the id is a business: until step 10, the loader returns 404 for one.
  - All other tabs.
- **Tests:**
  - `router/__tests__/tax-category-routes.test.ts`: `DETAIL(id)` and `DETAIL(id, 'details')`.
  - `router/loaders/__tests__/tax-category-loader.test.ts` (mock `getUrqlClient` as
    `all-charges-loader.test.ts` does):
    - It returns the data for a `TaxCategory`.
    - It throws a 404 `Response` when `financialEntity` is null, and also for a business id.
    - It throws a 400 when the param is missing.
  - `tax-category/__tests__/tax-category-page.test.tsx`:
    - The header shows the name, the "Tax category" badge, and "Active" or "Inactive".
    - The "Tax excluded" badge appears only when the category is tax-excluded.
    - Sort code renders as `key — name`; IRS code renders "—" when null.
    - Details is the default and only tab, and its fields hold the category's values.
  - `common/forms/__tests__/tax-category-form.test.tsx`: with `readOnly`, every field is disabled
    and there is no Save button.
  - `tax-categories/__tests__/index.test.tsx`: the name cell links to
    `/tax-categories/tax-category-0`. The existing business-link cases are unchanged.
- **Stories:** `tax-category/tax-category-header.stories.tsx`, using `makeFragmentData`. Variants:
  active; inactive and tax-excluded; no sort code or IRS code.
- **Acceptance:**
  - Clicking a name on the list page opens the page, and the header and fields match the data.
  - The document title is the category name, and the breadcrumb reads Tax Categories › Details.
  - `/tax-categories/<businessId>` shows the 404 page (step 10 replaces this).

## Step 9 — `feat(client): edit a tax category from its details tab`

- **Goal:** editors can save changes on the Details tab, and the page reflects them right away.
- **Depends on:** 8 (and 2, so a save without `isActive` never reactivates a category).
- **Changeset:** `@accounter/client: minor`.
- **Files:**
  - `tax-category/details-section.tsx`: the role check, and `readOnly` only for non-editors.
  - `screens/tax-categories/tax-category.tsx`: passes an `onSaved` that calls
    `useRevalidator().revalidate()`.
- **In scope:**
  - Save is available only to `business_owner` and `accountant`, using the same check as
    `business/admin/securities-settings-section.tsx`.
  - After a save, the loader re-runs, so the header and fields show the stored values.
- **Out of scope:** other tabs, and any change to the list page's edit modal.
- **Tests:**
  - `tax-category/__tests__/details-section.test.tsx` (mock `UserContext` and
    `use-update-tax-category.js`):
    - An editor role (`business_owner` or `accountant`) sees enabled fields and Save.
    - Another role, or no membership for the owner, sees disabled fields and no Save.
    - A successful save calls `onSaved`.
  - `screens/tax-categories/__tests__/tax-category-screen.test.tsx` (mock `useLoaderData` and
    `useRevalidator`): the `onSaved` it passes calls `revalidate()`.
- **Stories:** none. The section is a container.
- **Acceptance:**
  - As an editor, renaming a category on its page updates the header title after Save.
  - Marking it inactive shows the "Inactive" badge, and a later rename keeps it inactive.
  - Other roles see the form disabled.

## Step 10 — `fix(client): send tax-category ids opened as businesses to the tax category page`

- **Goal:** **fix the reported bug.** A tax-category id at `/businesses/:id` redirects to the tax
  category page, and a business id at `/tax-categories/:id` redirects back. No link site changes
  yet. The redirect also covers stale bookmarks (design §3.3, option C).
- **Depends on:** 1, 8.
- **Changeset:** `@accounter/client: patch`.
- **Files:**
  - `router/routes.ts`: `FinancialEntityTypename`, `FinancialEntityRef`, `getFinancialEntityHref`,
    `ROUTES.FINANCIAL_ENTITIES.DETAIL`, and a `BUSINESS_TABS` value list.
  - New `router/loaders/redirect-to-entity-type.ts`.
  - `router/loaders/business-loader.ts` and `tax-category-loader.ts`.
  - `screens/businesses/business.tsx`: `BusinessScreen` is rooted at `financialEntity`, with
    `… on Business { ...BusinessPage }`.
  - `screens/tax-categories/tax-category.tsx`: unchanged. It stays loader-only (the route always
    runs its loader, which does the redirect), so it has no no-loader `<Navigate>` branch.
- **In scope:** the redirect keeps `tab` only when the target page has it, and drops every other
  search param.
- **Out of scope:** changing any link site (steps 11–13).
- **Tests:**
  - `router/__tests__/financial-entity-routes.test.ts`:
    - `TaxCategory` maps to `/tax-categories/:id`.
    - `LtdFinancialEntity`, `PersonalFinancialEntity` and `undefined` map to `/businesses/:id`.
  - `router/loaders/__tests__/redirect-to-entity-type.test.ts`:
    - It does nothing when the type matches.
    - Otherwise it throws a 302 whose `Location` is the other page.
    - `tab` is kept when the target allows it and dropped when it does not; other params are
      dropped.
  - `router/loaders/__tests__/business-loader.test.ts`:
    - An Ltd id returns the data.
    - A TaxCategory id redirects `/businesses/x?tab=contact` to `/tax-categories/x`.
    - A null entity gives 404, and a missing param gives 400.
  - `tax-category-loader.test.ts`: the business-id case now redirects to `/businesses/:id`, where
    step 8 returned 404.
  - `business-screen.test.tsx`: with no loader data, a `TaxCategory` result navigates to the tax
    category page, observed with a `useLocation` probe.
- **Stories:** none.
- **Acceptance:**
  - On All Charges, clicking a tax category in a ledger, transaction or document counterparty cell
    opens the tax category page, with no error toast.
  - A bookmarked `/businesses/<taxCategoryId>` opens the tax category page.

## Step 11 — `feat(client): type-aware FinancialEntityLink in the charges and ledger tables`

- **Goal:** add the link primitive and adopt it where the type is already available or cheapest to
  add: the charges list and the ledger table.
- **Depends on:** 10.
- **Changeset:** `@accounter/client: patch`.
- **Files:**
  - New `common/financial-entity-link.tsx`, exported from `common/index.ts`.
  - `ledger-table/counterparty-cell.tsx`: props widen to `FinancialEntityRef & { name }`. The
    fragment already selects `__typename`.
  - `charges/charges-table.tsx`: `__typename` on `counterparty` and `counterparties`, and in the
    mapping.
  - `charges/cells/counterparty.tsx`: `CounterpartyEntity` gains `__typename`.
  - Fixtures in `charges/__tests__/charges-table-*.test.tsx` and `download-charges-csv.test.ts`,
    where the types require it.
- **In scope:** the component sets `target="_blank" rel="noreferrer"` (unless `newTab={false}`),
  stops click propagation, and merges `className`.
- **Out of scope:** all other link sites.
- **Tests:**
  - `common/__tests__/financial-entity-link.test.tsx`:
    - The href is right for each typename.
    - The default attributes are present, and `newTab={false}` drops `target`.
    - `children` override the name, and `className` is merged.
    - A click does not reach a parent `onClick`.
  - `ledger-table/__tests__/counterparty-cell.test.tsx`:
    - A tax-category account links to `/tax-categories/:id`.
    - With a diff account, both links render and the first is struck through.
  - `charges/cells/__tests__/counterparty.test.tsx`:
    - A tax-category counterparty links to `/tax-categories/:id`.
    - A missing counterparty on a type that needs one shows the red indicator and no link.
    - The multiple-securities popover links to `/businesses/…`.
  - `convertChargeFragmentToTableRow` (new `charges/__tests__/charges-table-row.test.ts`): it keeps
    `__typename` on `counterparty` and `counterparties`.
- **Stories:** `common/financial-entity-link.stories.tsx` with these variants: Business,
  TaxCategory, unknown type, custom children, and same tab.
- **Acceptance:** in the All Charges list and in the ledger rows, a tax category's href is
  `/tax-categories/:id`, so no redirect happens.

## Step 12 — `fix(client): type-aware counterparty links in the transactions and documents tables`

- **Goal:** the other two tables on the All Charges screen link canonically.
- **Depends on:** 11.
- **Changeset:** `@accounter/client: patch`.
- **Files:**
  - `transactions-table/columns.tsx` (fragment), `transactions-table/cells/counterparty.tsx` and
    `transactions-table/cells-legacy/counterparty.tsx` (its fragment and link).
  - `documents-table/columns.tsx`: `__typename` on `creditor`, `debtor`,
    `missingInfoSuggestions.counterparty` and `missingInfoSuggestions.owner`.
  - `documents-table/cells/creditor.tsx` and `debtor.tsx`.
  - The fixture in `common/business-trip-report/parts/uncategorized-transactions.stories.tsx`, if
    its types require it.
- **In scope:** stored counterparties and suggested ones; the suggested ones are links too.
- **Out of scope:** the counterparty pickers, which still list businesses only.
- **Tests:**
  - `transactions-table/cells/__tests__/counterparty.test.tsx` (mock `useGetBusinesses`,
    `useGetSecurityBusinesses`, `useUpdateTransaction` and `SimilarTransactionsModal`):
    - A TaxCategory counterparty links to `/tax-categories/…`, and an Ltd one to `/businesses/…`.
    - With no counterparty, the picker renders and there is no link.
  - `transactions-table/cells-legacy/__tests__/counterparty.test.tsx`: a TaxCategory links to
    `/tax-categories/…`.
  - `documents-table/cells/__tests__/creditor.test.tsx` and `debtor.test.tsx`:
    - A stored TaxCategory links to `/tax-categories/…`.
    - A suggested counterparty, shown when nothing is stored, links according to its own type.
    - An `Unprocessed` document shows no link.
- **Stories:** none new. Existing stories keep rendering.
- **Acceptance:** in the transactions and documents tables of an expanded charge, tax-category links
  are canonical.

## Step 13 — `fix(client): type-aware links in the business ledger, charge matches and VAT report`

- **Goal:** finish adopting the link at the remaining sites in design §1.3.
- **Depends on:** 11.
- **Changeset:** `@accounter/client: patch`.
- **Files:**
  - `business-ledger/business-extended-info.tsx`: `business { __typename }`.
  - `business-ledger/cells/business-name-cell.tsx` and `counter-account-cell.tsx`.
  - `charge-matches/index.tsx` (fragment, plus `businessTypename` on the row),
    `charge-matches/cells/business.tsx` and `charge-matches/columns.tsx`.
  - `reports/vat-monthly-report/{expenses,income}-section/columns.tsx`.
  - Fixtures in `reports/vat-monthly-report/__tests__/expenses-table.test.tsx`.
- **In scope:** only the sites listed above.
- **Out of scope:** the business-only sites in design §1.3, which keep `ROUTES.BUSINESSES.DETAIL`.
- **Tests:**
  - `business-ledger/cells/__tests__/link-cells.test.tsx`:
    - The tax-category business name and counter-account both link to `/tax-categories/…`.
    - A null counter-account renders "—".
  - `charge-matches/cells/__tests__/business.test.tsx`: a tax category links to `/tax-categories/…`;
    with no id the cell is empty.
  - `expenses-table.test.tsx`: a new case where a tax-category business links to
    `/tax-categories/…`.
  - `vat-monthly-report/__tests__/income-table.test.tsx` (new): the same case for income.
- **Stories:** none.
- **Acceptance:**
  - The trial-balance expanded rows and the business Balance tab link tax categories canonically.
  - Running `rg "ROUTES.BUSINESSES.DETAIL" packages/client/src` lists only the business-only sites
    from design §1.3.

## Step 14 — `feat(client): charges tab on the tax category page`

- **Goal:** a Charges tab on the tax category page. The section is moved into the shared folder, and
  both pages use it.
- **Depends on:** 8 (and 10 for the redirect test).
- **Changeset:** `@accounter/client: minor` and `@accounter/server: patch` (a description change
  only).
- **Files:**
  - `business/charges-section.tsx` moves to `financial-entity/sections/charges-section.tsx`, with
    props `{ entityId, description }`. The operation is renamed `FinancialEntityChargesSection`, and
    an "Open in All Charges" link is added.
  - `business/index.tsx` updates its import.
  - `tax-category/index.tsx` adds the tab, and `TAX_CATEGORY_TABS` gains `'charges'`.
  - `packages/server/src/modules/charges/typeDefs/charges.graphql.ts`: the `byBusinesses`
    description says it matches any financial entity on the charge.
- **In scope:** the "Open in All Charges" link goes to
  `ROUTES.CHARGES.ALL({ byBusinesses: [id], byOwners, sortBy })`.
- **Out of scope:** any new charge filter (design §9.2).
- **Tests:**
  - `financial-entity/sections/__tests__/charges-section.test.tsx`:
    - The query variables are `byBusinesses: [entityId]`, `byOwners: [adminBusinessId]`, sort by
      date descending, page 0 and limit 10.
    - The description renders.
    - Pagination appears when `totalPages > 1`, and changing the page changes the `page` variable.
    - The "Open in All Charges" href is right.
  - `tax-category-page.test.tsx`: the Charges trigger exists, and `?tab=charges` mounts the section
    with the category id.
  - `redirect-to-entity-type.test.ts`: `tab=charges` is now kept across types.
  - `business-page.test.tsx` passes unchanged.
- **Stories:** none. The section is a container.
- **Acceptance:** opening Input VAT's Charges tab lists charges whose ledger references it,
  paginated.

## Step 15 — `refactor(client): business ledger tab reads ledgerRecordsByFilters`

- **Goal:** move the business Ledger tab off the buggy `ledgerRecordsByFinancialEntity` (design
  §1.5) before the section becomes shared.
- **Depends on:** nothing new (stacked on 14).
- **Changeset:** `@accounter/client: patch` and `@accounter/server: patch` (a deprecation only).
- **Files:**
  - `business/ledger-section.tsx`: the query becomes
    `ledgerRecordsByFilters(filters: { financialEntityIds: [$entityId], ownerIds: $ownerIds, limit: $limit })`.
    It shows a truncation notice when the result size equals the limit.
  - `packages/server/src/modules/ledger/typeDefs/ledger.graphql.ts`:
    `ledgerRecordsByFinancialEntity` gets `@deprecated(reason: "use ledgerRecordsByFilters")`.
- **In scope:** an explicit client-side `LEDGER_SECTION_LIMIT = 10000`, equal to the server default,
  so the notice threshold is known.
- **Out of scope:** the year filter (step 16) and the server SQL fix (outside the stack).
- **Tests** (`business/__tests__/ledger-section.test.tsx`):
  - The variables carry `financialEntityIds: [businessId]`, the owner, and the limit.
  - The records reach `LedgerTable` (mocked).
  - The notice shows at the limit and is hidden below it.
  - The loading state renders.
- **Stories:** none.
- **Acceptance:**
  - The business Ledger tab now includes records where the business sits in `credit_entity2`. The
    changeset calls this out.
  - `hive schema:check` passes, since a deprecation is safe.
  - `rg ledgerRecordsByFinancialEntity packages/client/src` finds nothing outside `gql/`.

## Step 16 — `feat(client): ledger tab with a year filter on the tax category page`

- **Goal:** a Ledger tab on the tax category page, defaulting to the current calendar year, with the
  ledger section moved into the shared folder.
- **Depends on:** 15.
- **Changeset:** `@accounter/client: minor`.
- **Files:**
  - New `financial-entity/use-entity-year.ts`: `useEntityYear(defaultYear)` returns
    `{ year, setYear, range }`, from `?year=YYYY|all`.
  - New `financial-entity/entity-year-filter.tsx`: presentational, combining `YearPickerInput` with
    an "All years" toggle.
  - `business/ledger-section.tsx` moves to `financial-entity/sections/ledger-section.tsx`, with
    props `{ entityId, defaultYear }`. It maps the range to `fromAnyDate` and `toAnyDate`.
  - The business page passes `'all'`. The tax category page adds the tab with the current year, and
    `TAX_CATEGORY_TABS` gains `'ledger'`.
- **In scope:** a year change replaces the history entry rather than pushing one, as filters do on
  the tax-categories list.
- **Out of scope:** the Balance tab (step 17).
- **Tests:**
  - `financial-entity/__tests__/use-entity-year.test.tsx`:
    - With no param, it returns the default year.
    - `all` gives a null range, and `2025` gives `2025-01-01`…`2025-12-31`.
    - Invalid values (`abc`, `1800`) give the default.
    - `setYear` keeps `tab` and replaces the history entry.
  - `financial-entity/__tests__/entity-year-filter.test.tsx`: it shows the selected year, reflects
    the pressed state of "All years", and selecting calls `onChange`.
  - The moved `ledger-section.test.tsx`: a year produces date variables, `all` produces none, and
    the notice behaves as in step 15.
  - `tax-category-page.test.tsx`: the Ledger tab defaults to the current year (via
    `vi.setSystemTime`).
- **Stories:** `financial-entity/entity-year-filter.stories.tsx`, with a year selected and with all
  years.
- **Acceptance:**
  - A tax category's Ledger tab shows this year's records, and `?year=` reproduces a view.
  - The business Ledger tab still defaults to all years.

## Step 17 — `feat(client): balance tab and full-screen ledger for tax categories`

- **Goal:** a Balance tab and the `/tax-categories/:id/ledger` route, with the balance section moved
  into the shared folder.
- **Depends on:** 16.
- **Changeset:** `@accounter/client: minor`.
- **Files:**
  - `business/balance-section.tsx` moves to `financial-entity/sections/balance-section.tsx`, with
    props `{ entityId, fullscreenHref, defaultYear }`. It renders `EntityYearFilter` and passes
    `fromDate` and `toDate` to `BusinessExtendedInfo`.
  - The business page passes `ROUTES.BUSINESSES.DETAIL_LEDGER(id)` and `'all'`.
  - The tax category page adds the tab. `routes.ts` gains `TAX_CATEGORIES.DETAIL_LEDGER`, and
    `TAX_CATEGORY_TABS` gains `'balance'`.
  - `router/config.tsx` adds the `:taxCategoryId/ledger` route.
  - New `screens/tax-categories/tax-category-ledger.tsx`, which renders
    `<BusinessLedgerRecordsSingle businessId={taxCategoryId} />`.
- **In scope:** the business Balance tab gains the year filter, defaulting to all, so its data is
  unchanged by default.
- **Out of scope:** passing the year into the full-screen ledger, which has its own filters.
- **Tests:**
  - `financial-entity/sections/__tests__/balance-section.test.tsx`, with `BusinessExtendedInfo`
    mocked:
    - It receives `entityId` and the year's dates, or `{}` for all.
    - The full-screen link href is right.
  - `screens/tax-categories/__tests__/tax-category-ledger.test.tsx`: the route param reaches the
    component as `businessId`.
  - `tax-category-routes.test.ts`: `DETAIL_LEDGER`.
  - `redirect-to-entity-type.test.ts`: `tab=balance` is kept across types.
- **Stories:** none new; the section is a container.
- **Acceptance:** a tax category's Balance tab shows this year's running balance, and the
  full-screen button opens its ledger summary.

## Step 18 — `feat(client): businesses tab on the tax category page`

- **Goal:** a Businesses tab listing the businesses whose default is this category, with a link into
  the filtered businesses directory.
- **Depends on:** 8.
- **Changeset:** `@accounter/client: minor`.
- **Files:**
  - `router/routes.ts`: `ROUTES.BUSINESSES.FILTERED(filter)` produces
    `/businesses?businessesFilters=<encodeFilters(filter)>`, using `BUSINESSES_FILTER_PARAM`.
  - New `tax-category/businesses-section.tsx`: presentational, reusing `TaxCategoryBusinesses`, with
    an empty state and the directory link.
  - `tax-categories/tax-category-businesses.tsx`: the prop type becomes structural,
    `{ id: string; name: string }[]`.
  - The `TaxCategoryPage` fragment gains `businesses { id name }`. The tab label is "Businesses
    (n)", and `TAX_CATEGORY_TABS` gains `'businesses'`.
- **Out of scope:** editing a business's default category from this tab.
- **Tests:**
  - `router/__tests__/business-routes.test.ts`: `FILTERED({ taxCategoryIds: [id] })` round-trips
    through `decodeFilters(…, businessesPageFilterSchema)`.
  - `tax-category/__tests__/businesses-section.test.tsx`:
    - Each business links to `/businesses/:id`.
    - The empty state text renders.
    - The directory link href is right.
  - `tax-category-page.test.tsx`: the tab label shows the count.
  - The existing `tax-categories/__tests__/index.test.tsx` passes unchanged.
- **Stories:** `tax-category/businesses-section.stories.tsx`, with several businesses and with none.
- **Acceptance:** the tab lists the same businesses as the list page's expanded row, and the
  directory link opens the businesses page pre-filtered.

## Step 19 — `feat(client): link tax category names to their page`

- **Goal:** the remaining entry points in design §2.4.
- **Depends on:** 11.
- **Changeset:** `@accounter/client: minor`.
- **Files:**
  - `charges/cells/tax-category.tsx`: when an id exists, render `FinancialEntityLink` with
    `__typename: 'TaxCategory'`, keeping the missing-info indicator.
  - `charge-matches/cells/tax-category.tsx`.
  - `financial-accounts/financial-account-card.tsx`: each badge links to
    `ROUTES.TAX_CATEGORIES.DETAIL(taxCategory.id)`, which removes the TODO.
- **Out of scope:** the plain-text names listed in design §10.
- **Tests:**
  - `charges/cells/__tests__/tax-category.test.tsx`:
    - A category with an id renders a link.
    - A missing category shows "N/A" and no link.
    - `isMissing` shows the red indicator.
  - `charge-matches/cells/__tests__/tax-category.test.tsx`: a link with an id, plain text without
    one.
  - `financial-accounts/__tests__/financial-account-card.test.tsx`: the badge href is
    `/tax-categories/:id`.
- **Stories:** none.
- **Acceptance:** tax category names on the charges list, the charge matches and the financial
  account cards open the page.
