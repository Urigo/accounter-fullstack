# Form 973 (annual notice for a technological / preferred enterprise): implementation plan

Status: **v4**. Built on the form 901א stack, which ends with
[urigo/accounter-fullstack#5426](https://github.com/urigo/accounter-fullstack/pull/5426). This
branch merges that stack. See [§12](#12-review-log). Domain background:
[knowledge.md](./knowledge.md).

## 1. Goal and scope

Produce form 973 for an owner and tax year as part of the annual audit workflow:

- fill everything that the books, the company settings and the tax-incentive regimes can supply;
- collect the rest in a per-year profile;
- validate it against the form's rules and eligibility thresholds;
- reconcile it with the tax computation and form 1214;
- output a printable HTML form, ready to sign. An HTML copy is accepted, so the official PDF is not
  overlaid.

The form covers a Preferred Enterprise as well as a technological one (knowledge.md §1). The work is
split into stages:

- **Stage 1, Preferred Enterprise (PFE / SPFE):** Parts A, E and F (rows 36 and 38), and the
  declaration. These parts come from the regimes, the company identity, salaries and `taxAmounts`. A
  tenant that files 901א needs 973 in every benefit year too (1214 instructions).
- **Stage 2, Technological Enterprise (PTE / SPTE):** Parts B, C and D, and rows 35 to 37. It covers
  one benefited intangible asset, or several under a regulation 5 product-group election.
- **Later:**
  - the per-asset annex;
  - feeding the confirmed Part F split back into the tax report, 6111 and 1214 (§7);
  - an XLSX working paper.

**Out of scope:**

- form 902;
- the 2026 R&D credit law;
- filing (the accountant attaches 973 to 1214);
- transfer-pricing studies (their result is an input).

## 2. Decision: a server module of its own, not a package

**`packages/server/src/modules/report-973`** goes next to `report-1214` and `tax-incentives`. The
901א stack reached the same decision for the same reasons.

- **No file format.** The generator packages exist to isolate a SHAAM file codec, and 973 has no
  electronic format.
- **Little pure logic.** It is about a dozen formulas.
- **The work needs the server.** It reads the books, salaries, regimes and the tax computation.

**Why a separate module, not part of `tax-incentives`:** 973 has its own profile table, a profile
mutation and the Part D logic, so it is the size of `report-1214`. `report901a` is read-only and
fits inside `tax-incentives`.

**Dependency direction:** `report-973` → `tax-incentives` (regimes, 901א market data, rates) →
`reports` / `auth` (books, P&L, tax, owner checks). Nothing depends on `report-973`.

| Location                  | Contents                                                                                                                                                                                                                                                                                                                                |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `report-973/domain/`      | Form-specific code with no database access: types, Part B calculators, eligibility, the nexus ratio, Part D/F rules, the allowed-cells map, the rule registry (`RULES` + `RULE_CASES`), and a form layout with labels, versioned by year. An ESLint `no-restricted-imports` override blocks providers, `graphql-modules` and `pg` here. |
| `tax-incentives` (exists) | Regime facts and rules shared by 973, 901א, 1214, 6111 and the tax report. 973 extends it (§5). Stage 2 adds the benefited intangible assets here, and later `splitTaxableIncomeByRate` (§7).                                                                                                                                           |

## 3. What the 901א stack provides

### Used by 973 as is

| Delivered                              | Where                                                                                                                                                                                                                                                                                                                                                           | How 973 uses it                                                                                               |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Shared report owner and role check     | `auth/helpers/report-owner.helper.ts`: `resolveReportOwner`, `isActiveReportOwner`, `hasReportOwnerRole`, with per-report `ReportOwnerOptions` (see `tax-incentives/helpers/owner.helper.ts`)                                                                                                                                                                   | `REPORT_973_OPTIONS` with roles `business_owner` and `accountant`. No new owner code.                         |
| One revenue definition                 | `REVENUE_SORT_CODES` / `isRevenueSortCode` in `reports/helpers/profit-and-loss.helper.ts`; `getAnnualRevenueRecords` in `annual-revenue-data.helper.ts`                                                                                                                                                                                                         | Stage 2 Part B row 10                                                                                         |
| Regime model                           | `tax_incentive_regimes` (migration `2026-12-07T12-00-00`): `regime`, `is_industrial`, `development_area`, `from_year`/`to_year`, `election_year`, `form_908_filed_on`, `notice_date`, `tax_ruling_reference`. The same regime may not overlap itself; different regimes may. `TaxIncentivesProvider`; admin section `business/admin/tax-incentives-section.tsx` | Part A fields 2, 3 and 6; which parts apply; Part E baseline                                                  |
| `taxIncentivesForYear(regimes, year)`  | `tax-incentives/helpers/tax-incentives.helper.ts`: active regimes, `developmentArea`, `statutoryTaxRate(s)`, `preferredEnterprise`, 1214 codes 018 / 102                                                                                                                                                                                                        | Part A, and which Part F rate columns are allowed                                                             |
| Statutory rates                        | `tax-incentive-rates.ts` (`STATUTORY_TAX_RATES`, `statutoryTaxRateOf`; marked "to confirm")                                                                                                                                                                                                                                                                     | Part F: expected rate per row and area                                                                        |
| Rate check (books rate vs regime)      | `tax-rate-consistency.helper.ts` (`TAX_RATE_CONSISTENCY_RULES`); used by 6111 (`shaam6111-tax-rate.helper.ts`)                                                                                                                                                                                                                                                  | Shown in the reconciliation. No new rule.                                                                     |
| 1214 defaults from the regimes         | `report-1214/helpers/report-1214-regime-defaults.helper.ts` (849 / 850 / 851–852 / 018 / 102, with overrides)                                                                                                                                                                                                                                                   | Removed from 973's later phase. 973 keeps only 151 / 152 / 163.                                               |
| 991 docstrings fixed                   | `tax.helper.ts`, `tax-report.graphql.ts`: 991 income is taxed at the regular `original_tax_rate`                                                                                                                                                                                                                                                                | Matches the reconciliation (§6)                                                                               |
| Market table and competitiveness tests | `form-901a.helper.ts` (`buildForm901aMarketsTable`), `form-901a-markets.ts`; GraphQL `Report901aCompetitiveness` (condition b ≤ 75% for one market, condition c ≥ 25% to a large market; condition a not computed; `met` may be null)                                                                                                                           | Default for field 5 ("בר תחרות: ישיר"). Null stays unanswered and raises an issue.                            |
| Header pattern                         | `report901a` header: 1214 profile overrides (registered name, business address, occupation) take precedence, then the business, then admin business `tax_assessing_office`                                                                                                                                                                                      | 973 shows the same company details as 1214 and 901א (§4, identity)                                            |
| Issue model with INFO                  | `Report901aIssue` (`code`, ERROR / WARNING / INFO); `required` with an INFO issue when the regime does not require the form                                                                                                                                                                                                                                     | 973 uses the same three severities and the same `required` behaviour                                          |
| Audit-link registry                    | `annual-audit/audit-links.ts`: `FORM_973` key, currently `null` and `false`                                                                                                                                                                                                                                                                                     | 973 adds `ROUTES.REPORTS.FORM_973(year)` and turns the flag on                                                |
| A4 RTL print sheet                     | `screens/reports/form-901a-report/form-sheet.tsx` (☐/☑ boxes, number formatting)                                                                                                                                                                                                                                                                                | The first official-form print view. 973's print view is the second, so it extracts the shared print kit (§4). |

### Gaps that 973 fills itself

These were proposed in plan v3 and were not part of the stack.

1. **Regime additions (973 PR 2).**
   - Add `DISTRIBUTED` to `development_area`, plus `area_a_share`. Field 2 ticks both boxes, and row
     35 is split between 7.5% and 12%.
   - Add `approval_status` (`RECEIVED` / `REQUESTED` / `NONE`), `approval_authority` and
     `approval_date` next to `tax_ruling_reference`, for field 3.
   - `taxIncentivesForYear` gains `requiresForm973` (any PFE / SPFE / PTE / SPTE active),
     `firstBenefitYear` (the earliest `from_year` of those regimes) and the regime family.
   - The new enum value has knock-on effects:
     - `statutoryTaxRateOf` takes an explicit area;
     - the 901א header and sheet (`form901aDevelopmentAreaOf`, `form-sheet.tsx`) render
       `DISTRIBUTED` as both boxes;
     - the admin section gets the new fields.
   - `ALTER TYPE … ADD VALUE` cannot be used in the same transaction that adds it. Keep it in its
     own statement, idempotent with `IF NOT EXISTS`.
2. **Company identity in one place.** There are now four mappings: 1214 `assembleCompany`, 1342
   `loadForm1342Business`, the 901א resolver header and the 6111 header. Extract
   `loadCompanyIdentity` following 901א's precedence rule (1214 profile overrides first). Move 1214,
   1342 and 901א to it; 6111 follows later.
3. **Guarded books loading in one place (done: 973 PR 3).** There were three guards on the active
   owner: `resolveReport1214TaxData`, 901א `form6111DomesticRevenue`, and 6111
   `taxRateConsistencyIssues` (where `FORBIDDEN` means there is no active business). They now share
   `withActiveOwnerBooks(isActiveOwner, load, { noActiveBusiness, loadFailure })` in
   `reports/helpers/active-owner-books.helper.ts`. It returns a neutral outcome, `LOADED` (data),
   `SKIPPED` (reason `NOT_ACTIVE_OWNER` or `NO_ACTIVE_BUSINESS`) or `FAILED` (error), and each
   caller maps it to its own issues. It does not return issues, because the three reports have three
   issue shapes and different severities: 1214 skips with a WARNING (its amounts then come from the
   profile), 901א reports a skip and a failure as INFO (the cross-check is optional), and 6111 skips
   with an INFO note and lets load failures propagate. `noActiveBusiness` (`'THROW' | 'SKIP'`) and
   `loadFailure` (`'THROW' | 'CAPTURE'`) keep each caller's semantics. _Since then the computation
   reads the requested owner (#5207), so 1214, 6111 and 901א no longer use the guard; only 973 does,
   for the reason given in the helper's file comment._
4. **Shared official-form print kit.** Extract it from `form-901a-report/form-sheet.tsx` when the
   973 print view is built: A4 RTL page, checkbox (☐/☑), right-aligned number cell, declaration and
   signature block. Do not extract it earlier.
5. **Annual-audit step 15.** The stack kept one step with both links and a manual status, because a
   `required` hint would need a new status query. 973 follows that decision: it only turns its link
   on. Splitting the step into two gated steps is optional follow-up work.

## 4. Reuse and extraction

| What                                 | Action                                                                                                                                                                                                                                                   |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Owner and role check                 | Use the shared helper (§3).                                                                                                                                                                                                                              |
| Guarded books loading                | Done (973 PR 3): `withActiveOwnerBooks` replaced the three copies (§3 gap 3). No change in behaviour.                                                                                                                                                    |
| Company identity                     | Extract `loadCompanyIdentity`; move 1214, 1342 and 901א to it (§3 gap 2). Snapshot their outputs first.                                                                                                                                                  |
| Multi-year P&L                       | Extract a pure `profitLossByYears(ledgerByYear, entitiesById, years)` from `loadAnnualTaxData`, which already loads the ledger from 1990. Stage 2.                                                                                                       |
| Per owner-year profile               | Copy the `report_1214_profiles` pattern into `report_973_profiles`.                                                                                                                                                                                      |
| Issues                               | Copy the 901א shape (ERROR / WARNING / INFO, stable rule ID) together with 1214's `path` field. There are now three issue shapes (1214 `ruleId`, 901א `code`, 6111). A shared `ReportIssue` interface is worth doing, but in its own PR, not inside 973. |
| R&D classification                   | Extract `rnd-classification.helper.ts` from the compliance report in the Part D PR, with a snapshot first. Use `REVENUE_SORT_CODES`.                                                                                                                     |
| Employer cost and weighted headcount | Extract `salaries/helpers/employer-cost.helper.ts` from `salary-charge-ledger.helper.ts`, which then uses it. Stage 1 (Part E).                                                                                                                          |
| 901א markets for field 5             | Call `getAnnualRevenueRecords` + `buildForm901aMarketsTable`. If the 901א resolver's orchestration has to be repeated, lift it into a `loadForm901aMarkets(injector, ownerId, year)` helper in `tax-incentives`.                                         |
| Printable form                       | Extract the shared kit from 901א (§3 gap 4).                                                                                                                                                                                                             |

## 5. Settings: one source of truth per fact

**The rule:** answers that change per year and appear _on the form_ go in the 973 profile. _Facts
about the company_ go in settings.

| Fact                                                                                                     | Where                                                                                                                                           | Year-scoped        | Stage |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ----- |
| Name, file number, address                                                                               | `loadCompanyIdentity` (business + 1214 profile overrides, as in 901א)                                                                           | no / per 1214 year | 1     |
| Assessment office                                                                                        | `businesses_admin.tax_assessing_office`                                                                                                         | no                 | 1     |
| Incorporation date                                                                                       | `businesses_admin.registration_date`. Follow-up: stop reading `user_context.date_established` and deprecate `business_registration_start_date`. | no                 | 1     |
| Regime, development area, election year                                                                  | `tax_incentive_regimes` (exists)                                                                                                                | year range         | 1     |
| Distributed area and its Area A share; approval status, authority, date                                  | new columns on `tax_incentive_regimes` (§3 gap 1)                                                                                               | year range         | 1     |
| First benefit year (Part E baseline)                                                                     | derived: `taxIncentivesForYear(...).firstBenefitYear`                                                                                           | —                  | 1     |
| Competitive-enterprise type (field 5)                                                                    | "ישיר" derived from 901א competitiveness; "עקיף" (s.18A(c)(2)) is a profile answer                                                              | yes                | 1     |
| Group revenue (NIS bn), group employees and salaries, Part E baseline figures for years before the books | `report_973_profiles`                                                                                                                           | yes                | 1     |
| VC investment ≥ NIS 8M                                                                                   | `businesses_admin.vc_investment_year`                                                                                                           | no                 | 2     |
| Benefited intangible assets                                                                              | `benefited_intangible_assets` in `tax-incentives`, with an `opening_cumulative_rd` balance and its `as_of_year`                                 | lifetime           | 2     |
| R&D employee                                                                                             | `employees.rnd_employee` (flat flag: row 14 needs the tax year only)                                                                            | no                 | 2     |
| Related party                                                                                            | `businesses.related_party_relation`; residency from `businesses.country`                                                                        | no                 | 2     |
| Default R&D role of a counterparty                                                                       | nullable column on `businesses`                                                                                                                 | no                 | 2     |
| Part F attribution inputs, signer, cell overrides, R&D classification overrides                          | `report_973_profiles`                                                                                                                           | yes                | 1–2   |

**Field (3), approval:** it is stored per regime row, so it covers that row's year range. If the
status changed over the years (requested → received), split the regime into consecutive rows. The
authority values are the form's four: Tax Authority, Investment Authority, Innovation Authority and
managers' approval (`MANAGERS_APPROVAL`, אישור מנהלים). A pre-ruling is a Tax Authority instrument,
so it is `TAX_AUTHORITY`.

**Client:** new regime fields go in the existing `tax-incentives-section.tsx`. Stage 2 adds the VC
year and an asset table editor.

## 6. Data flow per part

| Part            | Stage | Source                                                                                                                                                      | Notes                                                                                                                                                                                                   |
| --------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A               | 1     | `loadCompanyIdentity`; `taxIncentivesForYear` (fields 2, 3, 6; `required`); 901א competitiveness (field 5); profile                                         | Field 4 comes from `businesses_admin.vc_investment_year` (stage 2). Field 7 is "לא" for years ≥ 2022.                                                                                                   |
| E               | 1     | Israel side: salaries with `employer = owner`, through the employer-cost and headcount helper. Group side and baseline for years before the books: profile. | The baseline is the 2 years before `firstBenefitYear`.                                                                                                                                                  |
| F (rows 36, 38) | 1     | `taxAmounts` and `statutoryTaxRateOf`                                                                                                                       | The default for a PFE follows how the books already split the income: row 36 = `taxableIncomeAmount` in the regime's rate column, row 38 = 991 income at the regular rate. Each cell can be overridden. |
| B               | 2     | `profitLossByYears` (`REVENUE_SORT_CODES`; GAAP R&D 920–925 / 930 / 931) for Y-4..Y; salaries headcount                                                     | R&D actually incurred, never the section 20A figures. Years before the books come from overrides.                                                                                                       |
| C               | 2     | `benefited_intangible_assets`                                                                                                                               | —                                                                                                                                                                                                       |
| D               | 2     | R&D ledger records classified by counterparty defaults and tax category                                                                                     | Overrides are keyed by `(charge_id, tax_category_id)`. Cumulative amount = opening balance + books after `as_of_year`.                                                                                  |
| F (rows 35, 37) | 2     | `taxAmounts` and Part D's nexus ratio; the production and marketing attributions are profile inputs (never derived from the cost of sales)                  | Row 35 = (income outside 991 − P − M) × ratio; the rest to row 38. `DISTRIBUTED` splits row 35 by `area_a_share`.                                                                                       |

### Reconciliation (read-only)

- **Part F total** equals `taxableIncomeAmount + specialTaxableIncome.amount`, with 991 taxed at the
  regular rate. The docstrings now agree with the code.
- **The books' implied split:** warn when the 973 split differs from it, and show the tax effect.
- **Books rate vs regime:** show the `taxRateConsistencyIssues` findings as they are.
- **1214:** compare rows 35 and 36 with the 1214 overrides for 151 / 152 / 163 / 039 / 040.
- **Loss years:** `mixedRateLoss` and 1214 code 164 raise a warning.

## 7. Feeding back into the tax computation (later)

The confirmed 973 split becomes the source of truth for taxable income by rate. It is never computed
live: the tax report (step 13) comes before 973, a live call would create a module cycle, and a
signed figure must not change on its own.

1. **"Confirm Part F."** Store the per-rate amounts and a timestamp in the 973 profile.
2. **`splitTaxableIncomeByRate(total, special991, confirmedSplit?)` in `tax-incentives`.** It
   behaves as today when there is no confirmed split; snapshot tests of `tax.helper.test.ts` and
   `shaam6111-computation.helper.test.ts` guard that. `calculateTaxAmounts` and 6111 code 510 then
   use it.
3. **1214 `CODE_SOURCES` for 151 / 152 / 163, from the confirmed split.** No recursion: 1214 never
   calls the 973 builder, and 973 reads only the 1214 overrides.

## 8. API and output

- **`report973(ownerId, year): Report973!`**, which returns:
  - `owner: AdminBusiness`, `year`;
  - `required` (from `requiresForm973`; the form is still computed when false, with an INFO issue);
  - `regime`, `applicableParts`, `profile`;
  - `partA`..`partF`: each cell is
    `{ value: number | text, source: COMPUTED | OVERRIDE | INPUT, computedValue, drillDown }`;
  - `eligibility` (stage 2), `issues`, `reconciliation`, `form`.
- **`report973Profile` / `updateReport973Profile`.** Writes require the active owner.
- **Output:** a server-side `Form973` model, rendered by a client HTML print view (two A4 RTL pages)
  built on the shared print kit.
- **Client:**
  - `screens/reports/form-973-report/`, following the 901א screen: year in `?year=`, `ownerId`
    omitted, issues panel, print with confirmation when there are errors;
  - parts as tabs, showing only the parts that apply;
  - profile editor;
  - stage 2: the R&D classification table.
- **Navigation:**
  - `ROUTES.REPORTS.FORM_973(year)` and the router entry;
  - set `AUDIT_LINK_HREFS.FORM_973` and `AVAILABLE_AUDIT_LINKS.FORM_973 = true` (its test checks the
    router);
  - a sidebar entry next to 901א.

## 9. Pull requests

Every PR is based on the 901א stack ([#5426](https://github.com/urigo/accounter-fullstack/pull/5426)
and below), and on `main` once the stack is merged.

**Stage 1 (Preferred Enterprise):**

1. Docs: this plan and knowledge.md _(this branch)_.
2. Regime additions: migration (`DISTRIBUTED`, `area_a_share`, approval columns);
   `taxIncentivesForYear` (`requiresForm973`, `firstBenefitYear`, family); rates by area; 901א
   handles `DISTRIBUTED`; admin section fields.
3. `withActiveOwnerBooks`: replace the guards in 1214, 901א and 6111 (no change in behaviour).
   _Done._
4. `loadCompanyIdentity`: replace 1214, 1342 and the 901א header (snapshot first).
5. `report-973/domain`, stage 1 part: types, Part A/E/F rules, allowed cells per regime, rule
   registry, lint guard, unit tests.
6. `salaries/helpers/employer-cost.helper.ts` and weighted headcount (the ledger helper uses it).
7. Migration `report_973_profiles`; provider; profile query and mutation.
8. `report973` query for Parts A, E, F; field 5 from the 901א markets; reconciliation. _Built as
   follows._
   - `report-973/helpers/report-973-input.helper.ts`: `loadReport973Data` reads the sources in
     parallel, `buildReport973Input` (pure) maps them onto the domain input, and `assembleReport973`
     runs `buildForm973` and adds the loading issues. `report-973-gql.helper.ts` maps the result to
     GraphQL (labels, footnotes and kinds come from the layout, which the domain cells do not
     carry).
   - Field 5 reuses the 901א tests. The source loading (the annual revenue records and the owner's
     local currency) moved into `loadForm901aSources` in
     `tax-incentives/helpers/form-901a-sources.helper.ts`; `loadForm901aCompetitiveness` builds the
     markets table from it. The `report901a` resolver uses the same `loadForm901aSources`, wrapped
     so that its error order is unchanged (a missing admin context still wins over a missing
     currency). The 901א result is only loaded for a preferred enterprise.
   - The books go through `withActiveOwnerBooks` (`noActiveBusiness: 'THROW'`,
     `loadFailure: 'CAPTURE'`). A skipped or failed read raises `973.books.skipped` /
     `973.books.failed` (WARNING, Part F), gives Part F no default (the domain's `NO_BOOKS` reason)
     and no reconciliation: the report says nothing more about the total, and its grand total is
     null unless a person placed something. These loading rules are not in the domain registry; they
     are listed in knowledge.md §5.
   - Part F is returned as the whole paper matrix: `partFRows[].formColumns` is the form's fixed
     matrix and `partF.cells` holds every cell of it (and a total per column), blank cells built in
     the gql helper from the layout. `allowedColumns` is the company's subset. Totals are computed
     and cannot be overridden (`973.override.invalidValue`).
   - Cells are returned per part with their stable `cellId` (the override key) and a report-unique
     `id`. Part E rows and Part F column totals are also returned as figures. Every type has an
     `id`, so the `strict-id-in-types` rule needs no exception.
   - Field 4 (venture capital): the profile has no block for it, so the domain is told "none" and
     the cells `A.f4.status` / `A.f4.year` can only be set with cell overrides. Stage 2 (PR 12) adds
     the source (`businesses_admin.vc_investment_year`); a cell override still takes precedence.
9. Client: report page, profile editor, print view, and extraction of the shared print kit from
   901א.
10. Route, sidebar, and turning on the `FORM_973` audit link.

**Stage 2 (Technological Enterprise):** the build specification is [stage-2.md](stage-2.md).

11. `profitLossByYears`; domain Part B and eligibility.
12. `businesses_admin.vc_investment_year` and `employees.rnd_employee`; Part B in the query.
13. `benefited_intangible_assets` in `tax-incentives` (table, GraphQL, editor); Part C.
    - Table with `kind`, `description`, `development_start_date`, `from_year` / `to_year`,
      `product_group`, and the Part D opening balance (`opening_qualifying_rd`, `opening_total_rd`,
      `opening_as_of_year`); `AdminBusiness.benefitedIntangibleAssets` and the insert / update /
      delete mutations (`@agent`, delete destructive); `Report973.partC` (cells and active assets).
14. R&D classification extraction (behaviour preserved); `businesses.related_party_relation` and R&D
    role; Part D for one asset; nexus.
15. Part F rows 35 to 37 (the technological default; the production and marketing attribution inputs
    are active in the profile editor). The client tabs for Parts B–D and the R&D classification
    table ship separately.

**Later:**

16. Confirm Part F → `splitTaxableIncomeByRate` → 1214 151 / 152 / 163.
17. Per-asset annex.
18. XLSX.
19. Optional: split annual-audit step 15 into two gated steps.
20. Optional: a shared `ReportIssue` interface.

PR 7 updates the `packages/server/CLAUDE.md` module list: it adds `report-973`, together with the
modules that were missing from it (`report-1214`, `annual-audit`, `onboarding`,
`foreign-securities`, `price-indexes`, `provider-credentials`, `scraper-ingestion`). The heading
carries no count any more, so it cannot drift again.

## 10. Testing

**The filled example is sensitive.** It may guide the logic, but it must never enter the repository,
which is public. That rules out fixtures, snapshots, test names, comments, commit messages and docs
derived from its figures or identity. Keep it outside the checkout, and describe any rule learned
from it in generic terms. Every fixture uses an invented company with round, made-up numbers.

- **Domain unit tests:**
  - thresholds at exactly 7%, 20% and 25%;
  - the ≥ 50 employees and ≥ NIS 10M minimums;
  - nexus capped at 1;
  - zero base years;
  - "מעל 75" / "מעל 200";
  - field 7 for years ≥ 2022;
  - allowed Part F cells per regime;
  - the PFE default split;
  - `DISTRIBUTED`.
- **Rule discipline:** `RULE_CASES` typed per rule ID, a pass and a fail case for each rule, and a
  sync test against knowledge.md §5.
- **`tax-incentives` additions:** extend `tax-incentives.helper.test.ts` and the integration test
  `tax-incentives.integration.test.ts` (RLS, the new columns).
- **Input builder:** pure `assemble…` tests, plus one DB-backed integration test with synthetic
  data, in the style of `form-901a-report.integration.test.ts`.
- **Extraction PRs:** snapshot the existing outputs first (1214 company, 1342 header, 901א header,
  6111 rate issues).
- **Client:**
  - print-view render tests, as in `form-901a-report/__tests__/form-sheet.test.tsx`;
  - `audit-links.test.ts`;
  - `tsc --noEmit`.

## 11. Decisions and open questions

**Decided:**

- The output is an HTML print view.
- Salaries are not split per department. Stage 2 warns when R&D headcount and R&D salary expense
  cannot both be right.
- The filled example is a reference only (§10).
- Step 15 stays a single step for now (§3 gap 5).

**Open, settle later (the design keeps both configurable):**

- Deel contractors.
- R&D performed abroad by unrelated parties.

**For the accountant:**

- 1214 codes 039 / 040.
- Whether a PFE fills Part E, and whether any of Parts C / D applies to a PFE.
- The statutory rate table, which the stack marks "to confirm".
- Whether an undetermined 901א competitiveness result (`met = null`) should leave field 5 empty.
  That is the plan for now.
- Whether the Part F total should reconcile with the taxable income before or after offsetting
  carried-forward losses. It reconciles with the taxable income before the offset, as 1214 and 6111
  read it.
- Worker kinds and the salary source for Part E rows 31 and 33 (see knowledge.md, Part E):
  1. Do consultants and foreign contractors ever count as employees in Israel in Part E? Field 13's
     footnote mentions full-time contractor workers; does it carry over to Part E?
  2. Is a controlling shareholder (בעל שליטה) on payroll an employee for rows 31 and 33?
  3. Are workers abroad employed through a provider (Deel and the like) out of rows 31 and 33, and
     do they belong in the group rows 32 and 34?
  4. What decides "in Israel": the employer entity, the worker's residency, or where the work is
     done?
  5. Is the employment period whole months, or the days employed in the joining and leaving months?
     Does a month of unpaid leave inside employment count as employed?
  6. Are hourly workers weighted by hours worked against a full-time month, or by the contract job
     percentage?
  7. Which payments make up the employer cost of rows 33 and 34: recovery, vacation redemption,
     travel and holiday gifts in; expense reimbursements and notional values out; reserve-duty pay
     that is refunded to the employer in or out?

## 12. Review log

**v2 (architecture review of v1).** Corrected:

- the `loadAnnualTaxData` year window;
- 1214 codes 450–460 (form 1323) and 064 (bank surcharge);
- the incorporation-date source;
- residency (it already exists);
- the compliance-report split;
- step 15's two links;
- the 991 add-back.

Changed:

- assets moved to a relational table with `as_of_year`;
- R&D overrides are keyed by charge and tax category;
- the confirmed-split feedback;
- extractions come first;
- one asset in v1.

**v3 (901א plan and owner answers).**

- The regime model moved to `tax_incentive_regimes`. The same company can hold a preferred and a
  technological regime at once (1214 code 102 = 6), and tax years are ranges.
- PFE stage first.
- No PDF overlay.
- Synthetic fixtures only.

**v4 (built on the 901א stack, #5426).**

- §3 now lists what was delivered and where.
- The owner helper, revenue definition, regime model, rate table, rate check, 1214 defaults, 991
  docs and audit-link registry are reused, not planned.
- Not delivered, now 973 PR 2: the four proposed regime additions (`DISTRIBUTED`, approval fields,
  `requiresForm973`, `firstBenefitYear`).
- Moved into 973's own PRs:
  - the identity extraction (now four copies);
  - the guarded loader (now three copies);
  - the print kit (901א is the first sheet).
- Field 5 is derived from the delivered competitiveness tests.
- The issue model adds INFO and `required`, as in 901א.
- Step 15 follows the stack's decision (one step; the 973 link is enabled).
- PRs renumbered.
