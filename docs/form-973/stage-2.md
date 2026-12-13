# Form 973, stage 2 (Technological Enterprise): build specification

This refines plan.md §9 PRs 11–15. Read it with knowledge.md §1, §3 (Parts B, C, D, F), §5 and the
stage 1 code in `packages/server/src/modules/report-973/`. Stage 2 follows the stage 1 patterns: the
domain (`report-973/domain`) is pure; cells have stable ids and can be overridden; derived cells are
recomputed from overridden inputs; every issue code is registered in `RULES` / `RULE_CASES` and
listed in knowledge.md §5 (the docs-sync test enforces it); loading problems are reported, never
thrown.

A filled reference form was used to check the rules below. It is a reference only: no figure from it
appears in code, tests or docs (plan §10).

## What the reference form confirmed

- **Part B averages** (rows 10 and 11) are over the 3 years before the tax year (Y-3..Y-1). Row 12
  is avg R&D / avg revenue. The tax-year R&D cell (row 11, Y) is crossed out.
- **Revenue and R&D** are the profit-and-loss lines: revenue by `REVENUE_SORT_CODES`, R&D by the
  GAAP R&D sort codes (920–925, 930, 931). Both matched the P&L exactly in every year.
- **Headcount** (row 13) is the weighted headcount (employee-months × job percentage / 12), printed
  with one decimal. Derived rates use the unrounded value.
- **Growth rates** (rows 16, 17) use a fixed base: value(N) / value(base) − 100% for N = Y-3, Y-2,
  Y-1, where the base is Y-4, or the first year of activity if later. The average is the mean of the
  three. The rates are printed even when the ≥ 50 employees / ≥ NIS 10M minimum is not met; the
  minimum only decides whether that alternative counts for eligibility.
- **Part D** is cumulative from the asset's development start through the tax year, and its total
  qualifying R&D (excluding a capitalised knowledge acquisition) equals the sum of the GAAP R&D
  lines of those years. Subcontractors (sort code 924) split by the counterparty's country; an
  unrelated subcontractor abroad was treated as qualifying. A knowledge acquisition that was
  capitalised (not an R&D expense) appears in row 21 as non-qualifying: it does not come from the
  R&D ledger.
- **Part F**: with a nexus ratio of 100% and no production or marketing attribution, the whole
  taxable income (outside sort code 991) went to row 35 at the regime's rate. Nothing was attributed
  to production although the books have a cost of sales: for a software company, cost of sales is
  not "production" under regulation 6(a). So the production attribution is an input, never derived
  from cost of sales.

## Common rules

- Parts B, C, D and rows 35, 37 apply to PTE / SPTE only (knowledge.md §1). For a PFE-only company
  they are crossed out and raise nothing.
- Issue codes: `973.partB.*`, `973.partC.*`, `973.partD.*`, `973.partF.*`. Severity: ERROR only for
  impossible data; WARNING for what the accountant must look at; INFO for a stated assumption.
- A year the books do not cover gives `null` cells (blank), with a WARNING naming the year and the
  remedy (a cell override), never a 0.
- Tests use invented figures only.
- Branches, stacked in order, each on the one before: `claude/973-11-part-b-domain` (on the fix
  stack tip `claude/973-fix-cost-parity`), `claude/973-12-part-b-query`,
  `claude/973-13-part-c-assets`, `claude/973-14-part-d-nexus`, `claude/973-15-part-f-tech-client`.

## PR 11 — `profitLossByYears`; domain Part B and eligibility

- Extract a pure `profitLossByYears(...)` from `loadAnnualTaxData` / `getProfitLossReportAmounts`
  (`reports/helpers`): per year, the P&L lines (revenue, cost of sales, R&D, …) for a list of years.
  `loadAnnualTaxData` and the P&L report use it. Characterisation test first; no change in
  behaviour.
- Domain Part B (`domain/part-b.ts`), input per year Y-4..Y: `revenue`, `rdExpenses` (Y-4..Y-1),
  `headcount` (unrounded), and for Y `rdEmployees`; `firstActivityYear` (the incorporation year, or
  a later first year of activity given by the loader); field 3 and field 4 facts for eligibility.
- Cells and crossed cells exactly as knowledge.md §3 Part B. Rows:
  - 10 revenue Y-4..Y + avg(Y-3..Y-1); 11 R&D Y-4..Y-1 + avg(Y-3..Y-1);
  - 12 = avg11 / avg10 (percent, 1 decimal), or "מעל 75" when R&D > NIS 75M in each of Y-3..Y-1;
  - 13 headcount Y-4..Y (1 decimal); 14 R&D employees (Y); 15 = 14 / 13(Y) (percent), or "מעל 200"
    when R&D employees ≥ 200;
  - 16 headcount growth for Y-3..Y-1 + average; 17 revenue growth for Y-3..Y-1 + average (fixed
    base, above). A base of 0 or `null` leaves the growth blank with a WARNING.
- Eligibility (`domain/eligibility.ts`): R&D test (row 12 ≥ 7% or "מעל 75") AND one alternative: R&D
  employees ≥ 20% or ≥ 200; VC investment (field 4 = yes); revenue growth average ≥ 25% with revenue
  ≥ NIS 10M in each of Y-3..Y; headcount growth average ≥ 25% with ≥ 50 employees in each of Y-3..Y.
  OR an Innovation Authority approval (field 3 received, authority Innovation Authority). Return
  which tests hold. Issues: WARNING `973.partB.notEligible` (lists what failed), INFO
  `973.partB.eligibleBy` (which alternative holds), WARNING `973.partB.missingYear`.
- Rendering metadata (labels, footnotes, crossed cells) in the form layout, as stage 1 does.
- Commit this file as `docs/form-973/stage-2.md` and link it from plan.md §9.

As built (PR 11), beyond the list above:

- `profitLossByYears(ledgerRecords, financialEntitiesById, years)` in
  `reports/helpers/profit-and-loss.helper.ts` returns, per requested year, the decorated ledger
  records and the P&L lines; the P&L report and `loadAnnualTaxData` use it.
- `buildPartB` takes `years` keyed by calendar year (`revenue`, `rdExpenses` as a positive amount,
  `headcount`, each `null` when not known), `rdEmployees`, `firstActivityYear` and the field 3 / 4
  facts; `buildForm973` takes it as the optional `partB` input and reads the facts from the final
  Part A cells. A company with no technological regime has Part B crossed out.
- More rules: `973.partB.zeroBase` (WARNING: a zero or negative denominator in row 12, row 15, or
  the base year of rows 16 and 17), `973.partB.impossibleValue` (ERROR: a negative headcount, a
  first year of activity after the tax year, or more R&D employees than employees),
  `973.partB.shortAveragePeriod` (INFO), `973.partB.eligibilityUndetermined` (WARNING) and
  `973.partB.overrideNotApplied` (INFO: Part B overrides were given but Part B was not built).
- A company established within Y-3..Y-1 (`firstActivityYear`) is judged over its active years only
  (section 51כד(1)): the averages of rows 10 and 11, row 12 and "מעל 75" skip the years before it,
  which are not missing years; the growth alternatives need the minimum in each of Y-3..Y, so they
  fail (not unknown) when the company was not active in Y-3.
- Field 3 "הוגשה בקשה" (a pending request) makes the approval test `UNKNOWN`: the verdict is
  `UNDETERMINED`, never `NOT_ELIGIBLE`, until it is decided.
- Eligibility is `ELIGIBLE`, `NOT_ELIGIBLE` or `UNDETERMINED`. A blank figure makes a test
  `UNKNOWN`, never failed, so `973.partB.notEligible` is raised only when no way to qualify can hold
  with the figures given; the blank figures are reported by `973.partB.missingYear`.
- The crossed cells of Part B are `PART_B_CROSSED_CELLS` (not in the layout: nothing is computed or
  overridden there). Rows 12 and 15 accept an override that is a number or their text ("מעל 75",
  "מעל 200").

## PR 12 — data for Part B; Part B and field 4 in the query

- Migration: `businesses_admin.vc_investment_year int null`; `employees.rnd_employee boolean null`
  (`null` = not stated). Row 14 needs the tax year only, so a flat flag is enough; say so in the
  migration comment.
- Field 4 from `vc_investment_year` (replaces the stage 1 "none" stub).
- Loading (`report-973-input.helper.ts`): revenue and R&D for Y-4..Y from `profitLossByYears` on the
  books already loaded through `withActiveOwnerBooks`; headcount for Y-4..Y from the salaries with
  `weightedHeadcount`, on the same Israeli-employee rows as Part E row 31 (the worker-kind filter of
  the fix stack); R&D employees for Y = weighted headcount of rows whose worker has
  `rnd_employee = true`.
  - When no worker of the year states `rnd_employee` and the salary expense posts to an R&D sort
    code (check how the admin context stores the salary tax category), count every employee as R&D
    with INFO `973.partB.rdEmployeesDerived`; otherwise `null` with a WARNING.
  - WARNING `973.partB.rdSalaryMismatch` when R&D headcount and R&D salary expense cannot both be
    right (plan §11): R&D employees > 0 but no salary expense under R&D sort codes, or all salary
    expense under R&D but fewer R&D employees than the headcount.
- GraphQL: `Report973.partB` (cells, eligibility); `vcInvestmentYear` on the admin business (read
  and update, following the existing admin-business fields); the worker R&D flag on the worker type
  and its update mutation (following `updateWorker`). Mark mutations `@agent` as the neighbours do.
- Client: the VC year in `tax-incentives-section.tsx`; the R&D flag where workers are edited.

## PR 13 — benefited intangible assets; Part C

- Migration `benefited_intangible_assets` (tenant table, RLS like its neighbours): `owner_id`,
  `kind` (`PATENT`, `SOFTWARE`, `PLANT_BREEDERS_RIGHT`, `OTHER_KNOWHOW`), `description`,
  `development_start_date`, `from_year`, `to_year` (null = open), `product_group` (regulation 5
  election label, null), `opening_qualifying_rd`, `opening_total_rd`, `opening_as_of_year` (the
  opening balance covers R&D up to and including that year).
- Provider and GraphQL in `tax-incentives`: list on the admin business; create / update / delete
  (`@agent`, delete destructive).
- Domain Part C: the four boxes and their descriptions from the assets active in Y; overridable.
  WARNING `973.partC.noAsset` for a PTE with none; WARNING `973.partC.multipleAssets` (a per-asset
  annex is required, not produced yet) when more than one active asset is not under one product
  group.
- Client: an asset table editor in the tax-incentives section.

## PR 14 — R&D classification; Part D; nexus

- Extract `rnd-classification.helper.ts` from `corporate-tax-ruling-compliance-report.ts` (sort code
  → R&D type). The compliance report uses it. Characterisation test first.
- Migration on `businesses`: `related_party_relation` (null = unrelated; values per the plan) and
  `rnd_role` (null = default; `DIRECT`, `KNOWLEDGE_ACQUISITION`, `SUBCONTRACTOR`,
  `LOANED_EMPLOYER`).
- Part D for the year's asset (several under one product group are pooled; several without one are
  pooled too, with Part C's annex warning):
  - Records: R&D ledger records (920–925, 930, 931) from the development start, or from the year
    after `opening_as_of_year`, through Y; the opening balance is added to the totals.
  - Row by the counterparty's `rnd_role`; default: sort code 924 → subcontractor, otherwise direct.
    Related or not by `related_party_relation`. Israel / abroad by the counterparty's country;
    direct is Israel.
  - Qualifying: Israel direct and Israeli subcontractors; related party abroad → non-qualifying;
    unrelated abroad → by the profile setting `unrelatedAbroadQualifying` (default true, INFO when
    it decides an amount; plan §11 keeps it open).
  - Row 21: profile inputs (amount, Israel / abroad, qualifying under regulation 4 / 7 or not), plus
    records whose counterparty is `KNOWLEDGE_ACQUISITION`.
  - Row 24: records of a `LOANED_EMPLOYER` counterparty, INFO that the 65% / salary-cost rule needs
    checking; overridable.
  - Classification overrides in the profile keyed by `(charge_id, tax_category_id)`.
  - Rows 25, 26 totals; row 27 in the total columns = min(1, 1.3 × qualifying / total).
  - WARNING `973.partD.booksMismatch` when the Part D total from the ledger differs from the sum of
    the GAAP R&D of the same years. ERROR when qualifying > total. INFO when the ratio is below 1.
- GraphQL: `Report973.partD` and the classification table (counterparty × tax category: amount, row,
  location, qualifying, source DEFAULT / BUSINESS / OVERRIDE); profile mutation for the
  classification overrides and the Part D inputs.

## PR 15 — Part F rows 35, 37; client tabs

Built as two PRs: the server default for Part F with the profile editor's two attribution inputs (PR
15), and the client tabs (PR 16). As built in PR 15: the attributions are the profile's existing
`partFInputs` (no new column), per year with no inheritance; the nexus ratio is Part D's final one;
rows 35 to 37 are `AVAILABLE` for a technological enterprise.

- Technological default, replacing the stage 1 `TECHNOLOGY_REGIME` withholding:
  - production attribution P (row 36): profile input, direct production costs × 1.10 or a transfer
    pricing figure; default none;
  - marketing attribution M (row 37, corp.): profile input; default none;
  - base = taxable income outside 991 − P − M; row 35 = base × nexus ratio; the non-nexus part (base
    × (1 − ratio)) goes to row 38 (corp.); 991 stays in row 38 at the regular rate (stage 1).
  - Row 35 column: SPTE 6%; PTE Area A 7.5%, other 12%; `DISTRIBUTED` splits by `area_a_share`.
  - Row 36 column: the PFE rate column when a PFE regime is active too, else corp. (stage 1's
    assumption).
  - No nexus ratio (no Part D) → no row 35 default, WARNING. A loss year → no default (stage 1).
  - The Part F total still reconciles with the books.
- Client: Parts B, C, D on the report page and in the print view (crossed cells as on the form),
  with the existing cell-override UX; the R&D classification table with a per-row override editor;
  profile editor fields for P, M, the row 21 inputs and `unrelatedAbroadQualifying`.
