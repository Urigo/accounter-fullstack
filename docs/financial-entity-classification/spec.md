# Classifying Financial Entities into IRS Codes and Sort Codes — Spec

Status: v1 being implemented. Scope: `packages/client` only; no server or schema change.

## 0. Summary

Every business and tax category is reported under two codes:

- a **sort code** (קוד מיון): the numeric chart-of-accounts group of the books
  (`financial_entities.sort_code`, the `SortCode` type);
- an **IRS code**: the SHAAM 6111 line the entity's balance lands on in the annual report
  (`financial_entities.irs_code`). An entity without its own IRS code inherits its sort code's
  `defaultIrsCode` (this is the rule `irsCodesReport` and the 6111 report use).

Today these are set one entity at a time: the business page, the tax category page, the sort codes
screen and, since the IRS codes layer of the dynamic report, one picker per row. Classifying a fresh
set of books (hundreds of counterparties) that way is slow, and nothing shows the classification as
a whole.

This feature adds one screen, **Classification** (`/classification`), with two tabs:

1. **IRS codes** — the SHAAM 6111 code tree (sections → summary codes → assignable codes). Drag
   businesses and tax categories onto a code to give them that IRS code.
2. **Sort codes** — the tree of the books' sort codes. Drag entities onto a sort code to move them
   to it.

It works like the dynamic report: a source panel on the left, a tree on the right, drag and drop
between them, and branches that show what is under them. Unlike the report it carries no amounts and
no template: every drop is a live write to the entity records.

## 1. Goals and non-goals

Goals:

- See, for the whole of the books, which entities sit under which IRS code and which sort code.
- Find the entities that are not classified yet, and classify them quickly, many at a time.
- See entities whose IRS code is only inherited from their sort code, and entities whose code is not
  a valid assignable 6111 code.
- Reuse what exists: the existing mutations, the SHAAM 6111 code lists, the drag and drop library of
  the dynamic report (`@atlaskit/pragmatic-drag-and-drop`).

Non-goals for v1 (see §8):

- Ledger amounts per entity or per code (the dynamic report already does this per period).
- Clearing a code. The API keeps a field that is sent empty, so a code can be changed but not
  removed; the screen offers no "unassign" drop target.
- Editing sort codes themselves (create, rename, change default IRS code): the sort codes screen
  does that. The one exception is the default IRS code, which is set by dragging a sort code onto an
  IRS code (see 3.3).
- Personal entities (`PersonalFinancialEntity`): the business mutations cannot route them, as in the
  dynamic report's IRS layer. They are shown read-only.

## 2. Users and flows

The user is a business owner or an accountant of the books in scope.

1. **Classify the unclassified.** Open `/classification`, pick a tab. The left panel lists, by
   default, only entities with no code for that tab (no IRS code at all, effective included; or no
   sort code). Search, multi-select with checkboxes, drag the selection onto a node of the tree. The
   rows leave the list as they are classified.
2. **Review.** Expand the tree. Each branch shows how many entities sit under it; an assignable node
   lists its entities. Inherited IRS codes are visibly marked. Invalid codes are grouped at the top
   of the IRS tree.
3. **Fix.** Drag an entity from one node of the tree to another. A toast confirms the move and
   offers Undo.

## 3. Screen

Route: `ROUTES.CLASSIFICATION = '/classification'`, tab in the query string: `?tab=irs` (default) or
`?tab=sort`. A sidebar entry sits next to Sort codes / Tax categories. The screen covers the
business in scope (the owner of the books), as the sort codes screen does.

```
┌ Classification ─────────────────────────────────────────────────────────────┐
│ [ IRS codes | Sort codes ]                                                   │
├──────────────────────────────┬──────────────────────────────────────────────┤
│ Entities           [search]  │ Tree                  [search] [⊞ expand all] │
│ (All|Businesses|Tax cat.)    │ [x] Only codes in use                         │
│ [x] Unclassified only  312   │ ▸ ⚠ Invalid codes (3)                         │
│ ☐ Acme Ltd       · 7110      │ ▾ Balance sheet (140)                         │
│ ☐ Wix            · —         │   ▾ 8888 סה"כ נכסים (120)                    │
│ ☑ Bank fees      · 5310 inh. │     ▾ 7000 סה"כ רכוש שוטף (90)               │
│ ...  Show 200 more           │       ▾ 7100 מזומנים (12)                      │
│                              │         ▾ 7110 שקלים (4)   ← drop target      │
│ 2 selected  [Clear]          │             Bank Leumi ILS                     │
└──────────────────────────────┴──────────────────────────────────────────────┘
```

### 3.1 Entities panel (left)

- Rows: every business and tax category of the books, sorted by name.
- Each row: checkbox, type icon (business / tax category), name (links to the entity page), and the
  entity's current code for the tab: the IRS code (own, or the inherited default marked "inherited")
  or the sort code (`key — name`). `—` when it has none.
- Filters: search (name or code, case-insensitive), type (all / businesses / tax categories),
  **Unclassified only** (on by default). Counts show how many rows match.
- At most 200 rows render; a "Show more" button adds 200. The entities are sorted by name once, when
  loaded; every list keeps that order.
- Personal entities and inactive entities: personal ones are read-only (not draggable, no checkbox);
  inactive ones are listed with a muted "inactive" badge and can be classified.
- Selection: checkboxes, plus shift-click for a range (which never adds read-only rows). Dragging a
  selected row drags the selected rows that are in view in the panel it starts from; dragging an
  unselected row drags that row alone. After a drop, only the entities that were written leave the
  selection.

### 3.2 Tree panel (right)

- **IRS tab** — the tree is static, built from the SHAAM 6111 code lists
  (`@accounter/shaam6111-generator/code-names`):
  - three roots: Profit & loss (1000–6666), Balance sheet (7000–9999), Tax adjustments (100–600);
  - Profit & loss: one branch per summary code in [1000, 1300, 2000, 2500, 3000, 3500, 5000, 5100,
    5200, 5300, 5600, 5700, 5800]. 6666 (net profit) is computed and gets no node;
  - Balance sheet: two top branches, 8888 total assets and 9999 total liabilities and equity. 8888
    holds 7000 (current assets, which holds 7100, 7200, 7300, 7400, 7600, 7700, 7800), 8000, 8200,
    8300, 8400, 8500, 8600, 8700. 9999 holds 9000 (which holds 9100, 9200, 9400, 9500), 9600, 9700,
    9800, 9900;
  - **Group membership comes from the official section lists**, which the summary formulas of the
    6111 computation (`shaam6111-computation.helper.ts`) sum: an assignable code sits under the
    leaf-level group code that appears in the same `SECTION_1_*` list as the code (exported by
    `@accounter/shaam6111-generator/code-names`). So 9310–9370 sit under 9400 (section 1.45), not
    under 9200, and 8010–8190 under 8000. Only when no section list holds both a group and the code
    (3067–3190 and 3560–3690, whose lists carry no group code of their own) does it sit under the
    largest group code ≤ it. 7000, 8888, 9000 and 9999 only hold other groups;
  - Tax adjustments: the assignable codes, flat. The section carries the hint "Not used by the 6111
    computation in Accounter": the server's 6111 aggregation reads profit & loss and balance sheet
    codes only;
  - summary codes are branches only; assignable codes are the drop targets;
  - a synthetic **Invalid codes** branch, first, holds entities whose effective code is a summary
    code or a code the lists do not know. It is not a drop target.
- **Sort codes tab** — one node per sort code of the books, sorted by key, labelled `key — name`,
  with its default IRS code as secondary text. Every sort code is a drop target. Entities whose sort
  code is not among the loaded sort codes go to an **Unknown sort codes** branch (not a drop
  target).
- Entities in the tree sit under their node as leaf rows, draggable to another node (multi-select
  applies inside the tree too). In the IRS tab an entity that only inherits its code sits under the
  sort code it inherits from, one level deeper: that sort code is a branch of the IRS code, with a
  toggle and the number of entities under it (open by default). An entity with an IRS code of its
  own stays directly under the IRS code, next to its sort code, and a sort code nothing inherits
  from is a plain row. Dropping an inherited entity anywhere gives it its own code. While searching,
  a sort code stays for a matching entity under it, and a matching sort code keeps all of its
  entities.
- Every branch shows the number of entities under it. Toggle **Only codes in use** (on by default)
  hides nodes with no entities, but a node stays visible while something is being dragged so it can
  be dropped on, and while a search is active a node whose own label matches stays visible even when
  it holds nothing. Search filters to nodes whose code or name matches, plus nodes holding a
  matching entity. Expand all / collapse all. Expansion state is local, not persisted. The IRS tab
  opens with its three sections expanded; the Sort codes tab opens fully collapsed.
- At most 100 entities render under one node; a "Show N more" button adds the next 100. Range
  selection and dragging work on the rows in view.
- Drop feedback: a drop target highlights while hovered; a branch auto-expands after hovering for
  ~600 ms.

### 3.3 Sort codes on the IRS codes tab

On the IRS codes tab only, every sort code of the books is a draggable item too, next to the
entities (sort codes first, by key; entities by name). The panel gets a fourth kind button, **Sort
codes**; on the Sort codes tab there is neither the button nor the items.

- A sort code item shows a folder icon and `key — name` as plain text (no entity page). It sits in
  the IRS tree under the node of its default IRS code; an invalid code goes to **Invalid codes**, no
  default makes it unclassified (shown under "Unclassified only"). It never inherits.
- Dropping sort codes on an IRS code sets their default IRS code with
  `updateSortCode(key, { defaultIrsCode })`, one call per sort code, concurrency 4. The API returns
  true even for an unknown key and null keeps the value, so a default cannot be cleared.
- Optimistic: entities that inherit from a moved sort code (no IRS code of their own) move with it
  in the tree at once, and the sort tree's hint shows the new default. The toast says "items" and
  that entities without an own IRS code under these sort codes follow them.
- Undo writes the previous default back; it is not offered when a moved sort code had none.

## 4. Writes

Every drop is a live write, as in the IRS codes layer of the dynamic report — it is not staged.

| Tab  | Entity type    | Mutation                                                    |
| ---- | -------------- | ----------------------------------------------------------- |
| IRS  | business (Ltd) | `batchUpdateBusinesses(businessIds, { irsCode })`           |
| IRS  | tax category   | `updateTaxCategory(taxCategoryId, { irsCode })` per entity  |
| Sort | business (Ltd) | `batchUpdateBusinesses(businessIds, { sortCode })`          |
| Sort | tax category   | `updateTaxCategory(taxCategoryId, { sortCode })` per entity |
| IRS  | sort code      | `updateSortCode(key, { defaultIrsCode })` per sort code     |

- Entities already on the target code are skipped; a drop that changes nothing writes nothing.
- **Optimistic**: moved entities show at the target at once, marked "saving". On failure they go
  back and the error is shown. The entities are **always** refetched after a write (and after Undo),
  whatever its outcome, because `batchUpdateBusinesses` is sequential and not atomic on the server:
  a failed call may have written part of its businesses. An override is dropped only when the
  freshly loaded entity carries its value (or the entity is gone); a refetch that lands with stale
  data keeps it.
- Businesses go in chunks of 25 per `batchUpdateBusinesses` call, one chunk after another, so a
  failure fails only its chunk.
- An entity whose write is still in flight is not moved again until it settles; the toast says how
  many were skipped.
- **Undo**: the success toast offers Undo, which writes each entity's previous own value back. It is
  offered only when every moved entity had a previous own value (the API cannot clear a code).
- Moving an entity to another sort code does not change its own IRS code. When the entity has no own
  IRS code, its inherited one changes with the sort code; the toast says so.
- Tax category writes run with a small concurrency (4).
- The moves hook resolves with the ids that were written, and the screen clears only those from the
  selection.

## 5. Data

One query on load, refetched after writes:

- `allSortCodesByBusiness(ownerId)` → `id key name defaultIrsCode`;
- all businesses and tax categories of the books with
  `id name __typename isActive irsCode sortCode { id key }` (own IRS code; the effective one is
  computed on the client from the sort code's default, the same rule the server reports use).

Placement rule (pure, unit-tested):

- `effectiveIrsCode = own ?? sortCodes[sortCode].defaultIrsCode ?? null`;
- IRS node = the assignable code node for the effective code; Invalid codes when the code is a
  summary or unknown code; unclassified when null;
- sort node = the sort code node; Unknown sort codes when the key is not loaded; unclassified when
  null.

## 6. Code layout

`packages/client/src/components/screens/classification/`:

- `index.tsx` — the screen: query, tabs, layout, wires panels to the moves hook.
- `entity-pool.tsx` — the left panel.
- `classification-tree.tsx` — the right panel (tree rendering, drop targets).
- `use-classification-moves.ts` — optimistic overrides, writes, undo.
- `utils/types.ts` — shared types (the contract between the parts).
- `utils/irs-code-tree.ts` — static IRS tree from the 6111 lists.
- `utils/sort-code-tree.ts` — sort code tree from the loaded sort codes.
- `utils/placement.ts` — effective codes, entity → node placement, counts, filtering, visibility.
- `__tests__/` — unit tests for the utils and the moves hook.

Plus the route, the lazy screen import and the sidebar entry.

## 7. Testing

- Unit: the IRS tree contains every assignable code exactly once and no summary code as a target;
  group nesting for a sample of codes (7110 → 7100 → 7000 → 8888; 1450 → 1300; 9720 → 9700 → 9999;
  9310 → 9400), and for every section list holding a group code, each assignable code of the list
  sits under that group; placement (own, inherited, invalid, unknown sort code, unclassified);
  filters and counts; visibility while dragging.
- Moves hook: skips no-op moves; routes businesses to the batch mutation and tax categories to the
  single one, in chunks of 25; reverts on failure and refetches after any write; keeps an override
  until the loaded entity carries its value; Undo offered only when every previous value is set.
- Manual: drag a selection from the pool to a code, move within the tree, Undo.

## 8. Later

- Ledger amounts for the period next to each node, to prioritise what matters for the annual report.
- Suggestions: propose an IRS code from the sort code's siblings, and a sort code from the entity's
  default tax category.
- Group sort codes by leading digit when a book has many.
- Clearing a code, once the API supports it.
