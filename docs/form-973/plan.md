# Form 973 (annual notice for a technological / preferred enterprise): implementation plan

Status: **v2**, revised after an architecture review (see [§11](#11-review-log)). Domain background:
[knowledge.md](./knowledge.md).

## 1. Goal and scope

Produce form 973 for an owner and tax year as part of the annual audit workflow:

- fill everything the books and the company settings can supply;
- collect the rest in a per-year profile;
- validate it against the form's rules and the eligibility thresholds;
- reconcile it with the tax computation and form 1214;
- output a printable form that is ready to sign.

**v1 scope:** a Preferred Technological Enterprise (PTE / SPTE) with **one** benefited intangible
asset, or several under a regulation 5 product-group election. That covers the typical
software-company tenant.

**Later:** the per-asset annex; Preferred Enterprise rows beyond the defaults; feeding the confirmed
Part F split back into the tax report, 6111 and 1214 (§6); XLSX; overlaying the official PDF.

**Out of scope:** forms 901א and 902; the 2026 R&D credit law; filing (973 is attached to 1214 by
the accountant); transfer-pricing studies (their result is an input).

## 2. Decision: a server module of its own, not a package

**`packages/server/src/modules/report-973`**, registered beside `report-1214`.

### Why not a package

The generator packages exist to isolate a **SHAAM file codec**: windows-1255 encoding, fixed-width
records, golden files and per-year layouts. 973 has no electronic format. It is a 2-page paper/PDF
attachment.

Its pure logic is small: a dozen formulas, threshold checks and an allowed-cells map. A package
would add `build:tools`, bob and changesets to every formula change, because the server consumes the
built `dist`.

The hard part is reading the books, salaries, settings and the tax computation, and that exists only
in the server. The repo already keeps pure form logic in the server:

- `reports/helpers/depreciation-form-1342.helper.ts`
- `reports/helpers/shaam6111-computation.helper.ts`

### Why not inside `reports`

- `reports` already registers 15 typeDefs and 9 resolver sets.
- 973 has its own table, provider, profile mutation and auth, exactly like `report-1214`.

### Where the pure logic lives

| Location                   | Contents                                                                                                                                                                                                                                   |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `report-973/domain/`       | Form-specific, DB-free: types, Part B calculators, eligibility tests, nexus ratio, Part D/F rules, the allowed-cells map, the rule registry (`RULES` + `RULE_CASES`, as in `opcn1214-generator`), and a versioned form layout with labels. |
| `corporate-taxes/helpers/` | Regime and rate logic that other reports will share: which rate applies to which regime, area and year, and `splitTaxableIncomeByRate`. Keeping it here avoids a `reports` ↔ `report-973` import cycle (§6).                               |

**Enforce purity mechanically.** Add an ESLint `no-restricted-imports` override for
`report-973/domain/**` that blocks providers, `graphql-modules` and `pg`.

**Keep the option open.** If 901א or the R&D credit law later needs the same core, `domain/` can be
lifted into a package unchanged.

## 3. Reuse and extraction (behaviour-preserving, before 973 code)

| What                                            | Today                                                                                                                                                                                                                                                         | Action                                                                                                                                                                                      |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Owner and role resolution                       | `report-1214/helpers/owner.helper.ts` (`resolveReport1214Owner`, `isActiveReport1214Owner`). Nothing in it is specific to 1214.                                                                                                                               | **Extract now** to `reports/helpers/annual-report-owner.helper.ts`; keep the 1214 names as thin wrappers.                                                                                   |
| Guarded books loading                           | `resolveReport1214TaxData` (`report-1214-input.helper.ts`): skip unless the owner is the active business; turn a failure into a warning. Needed because `loadAnnualTaxData`, `calculateTaxAmounts` and `CorporateTaxesProvider` read session-scoped settings. | **Extract now** as a generic `resolveAnnualTaxData({ isActiveOwner, load, rules })`.                                                                                                        |
| Multi-year P&L                                  | `loadAnnualTaxData` already loads the ledger from 1990. Only decoration and P&L are limited to Y-2..Y.                                                                                                                                                        | **Extract now** a pure `profitLossByYears(ledgerByYear, entitiesById, years)`. 973 calls it for Y-4..Y-1 on the same load. Do not add a "window" parameter.                                 |
| Company identity                                | Three mappings: 1214 `assembleCompany`, 1342 `loadForm1342Business`, 6111 header.                                                                                                                                                                             | **Extract now** `reports/helpers/company-identity.helper.ts` (`loadCompanyIdentity`) returning raw, form-neutral fields. Move 1214 and 1342 to it; 6111 later.                              |
| Per owner-year profile                          | `report_1214_profiles`: typed JSONB columns, CHECKs, RLS, DataLoader, COALESCE upsert.                                                                                                                                                                        | **Copy the pattern** into `report_973_profiles`. A generic profiles table would lose the typed columns and per-block CHECKs.                                                                |
| Issues with rule IDs; COMPUTED/OVERRIDE sources | `report-1214-issues.helper.ts`, `assembleAmounts`.                                                                                                                                                                                                            | **Copy the shape** into `report-973/domain`. A shared GraphQL `ReportIssue` interface waits until 6111 migrates too.                                                                        |
| R&D classification                              | Embedded in `corporate-tax-ruling-compliance-report.ts` and duplicated across two resolvers. It is not owner-scoped, counts any 8xx sort code as revenue (the P&L uses 800/810), and splits only two subcontractor categories within the DevOps sort codes.   | **Extract in the Part D PR** to `reports/helpers/rnd-classification.helper.ts`, with a snapshot of the compliance report taken before the move. Settle one revenue definition: P&L 800/810. |
| Employer cost per salary row                    | Inline in `ledger/helpers/salary-charge-ledger.helper.ts` (salary + employer social security, pension, compensation, training fund).                                                                                                                          | **Extract with Part E** to `salaries/helpers/employer-cost.helper.ts`, used by the ledger helper too. Weighted headcount (`job_percentage` × months) goes in the same file.                 |
| Annual-audit step                               | `step-18-form-1214` wraps `StepWithLink`.                                                                                                                                                                                                                     | **Copy** into `step-15-form-973`.                                                                                                                                                           |
| Printable form                                  | 1342: a server model (`Form1342`, including texts) → client print-only `form-1342.tsx` (`dir="rtl"`, `hidden print:block`) + XLSX.                                                                                                                            | **Copy the pattern.** No generic form renderer before a second form needs one.                                                                                                              |

## 4. Settings: one source of truth per fact

**The rule:** per-year answers _on the form_ go in the 973 profile. _Facts about the company_ go in
settings, so they are entered once and shared with 1214, 6111 and the tax report.

| Fact                                                                                                                                                                        | Where                                                                                                                                                                                                                                                                                                                     | Year-scoped          | Also serves                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | -------------------------------------------------------------------------- |
| Name, file number, address                                                                                                                                                  | `businesses` (`vat_number` is the file number in 6111 / 1214 / 1342)                                                                                                                                                                                                                                                      | no                   | all forms                                                                  |
| Assessment office                                                                                                                                                           | `businesses_admin.tax_assessing_office` (exists)                                                                                                                                                                                                                                                                          | no                   | 1342                                                                       |
| Incorporation date                                                                                                                                                          | **`businesses_admin.registration_date`** (required and non-null). Deprecate the unread `business_registration_start_date`. Follow-up: point annual-audit off the duplicate `user_context.date_established`.                                                                                                               | no                   | annual audit                                                               |
| **Enterprise regime + development area** (none / PFE / SPFE / PTE / SPTE; area A / other / distributed, with an area-A share; election year)                                | **New nullable columns on `corporate_tax_variables`.** It is already keyed by (business, effective date) and holds the preferred `tax_rate` and the regular `original_tax_rate`, so the regime and the rate the books use cannot drift apart. New rule: warn when `tax_rate` ≠ the rate implied by regime, area and year. | yes (effective date) | tax report; 1214 codes 018 / 102 and declarations 849 / 850; 6111 code 510 |
| First benefit year (Part E baseline)                                                                                                                                        | Derived from the earliest regime row. Optional `businesses_admin.first_benefit_year` when the regime predates the books.                                                                                                                                                                                                  | no                   | 1214 code 102 = 2                                                          |
| VC investment ≥ NIS 8M                                                                                                                                                      | `businesses_admin.vc_investment_year`                                                                                                                                                                                                                                                                                     | no                   | —                                                                          |
| **Benefited intangible assets**                                                                                                                                             | **New table `benefited_intangible_assets`**: owner, type (patent / software / breeder / other), description, development start date, reg. 5 election, active years, `opening_cumulative_rd` with an explicit `as_of_year`. The books add only the years after it.                                                         | lifetime             | 901א later                                                                 |
| R&D employee                                                                                                                                                                | `employees.department` (`RND` / `GNA` / `SALES_MARKETING` / `COGS`). Later, a per-month snapshot on `salaries`.                                                                                                                                                                                                           | effectively          | salary ledger split (future)                                               |
| Related party                                                                                                                                                               | `businesses.related_party_relation` (nullable, reusing 1214's relation types). Residency already exists as `businesses.country`.                                                                                                                                                                                          | no                   | 1214 records 1010 and declaration 879; 1385 later                          |
| Default R&D role of a counterparty (subcontractor / IP seller / lending employer)                                                                                           | Nullable column on `businesses`                                                                                                                                                                                                                                                                                           | no                   | Part D defaults                                                            |
| Approvals (field 3), competitive-enterprise type (5), group revenue / employees / salaries, Part F attribution inputs, signer, cell overrides, R&D classification overrides | `report_973_profiles`                                                                                                                                                                                                                                                                                                     | yes                  | —                                                                          |

### Client

A new card, `components/business/admin/enterprise-settings-section.tsx`, next to the existing admin
sections. It holds:

- the regime rows (the first UI ever for `corporate_tax_variables`, which today is edited only in
  the database);
- the VC year and the first benefit year;
- a small table editor for the benefited assets.

## 5. Data flow per part

| Part | Source                                                                                                                                                           | Notes                                                                                                                                                                                                                                                                                 |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A    | `loadCompanyIdentity` + regime settings + profile                                                                                                                | Field 7 is forced to "לא" for years ≥ 2022.                                                                                                                                                                                                                                           |
| B    | `profitLossByYears` (revenue 800/810, GAAP R&D 920–925 / 930 / 931) for Y-4..Y; salaries filtered by `employer = owner` for weighted headcount and R&D headcount | Use GAAP R&D _incurred_, never the section 20A figures (`researchAndDevelopmentExpensesForTax`, `taxableCumulativeResearchAndDevelopment`). Cells for years before the books (`initialAccounterYear`) come from overrides, and the issue says why.                                    |
| C    | `benefited_intangible_assets`                                                                                                                                    | —                                                                                                                                                                                                                                                                                     |
| D    | R&D ledger records classified by counterparty defaults (related party, country, R&D role) and tax category                                                       | Overrides are keyed by **`(charge_id, tax_category_id)`**, not by ledger record ID, because ledger records are deleted and re-inserted on regeneration. Overrides that no longer match anything are reported. Cumulative totals = `opening_cumulative_rd` + books after `as_of_year`. |
| E    | Israel side from salaries (employer-cost helper); group side and baseline from the profile                                                                       | —                                                                                                                                                                                                                                                                                     |
| F    | `taxAmounts` + nexus ratio + attribution inputs                                                                                                                  | Row 36 production default: cost of sales (910 / 911 / 912 / 915) + 10%, overridable.                                                                                                                                                                                                  |

### Reconciliation (v1, read-only)

- **Part F total must equal `taxableIncomeAmount + specialTaxableIncome.amount`.**
  `taxableIncomeAmount` already excludes sort code 991.
- **Compare with the books' implied split.** The books tax everything at `tax_rate` except 991. Warn
  when the 973 split differs, and show the tax effect.
- **Compare with 1214 overrides only.** Check row 35 against 1214 codes 151 / 152 / 163 when they
  are set as overrides.
- **Loss years.** With a loss (1214 code 164; `mixedRateLoss` in `computeCurrentTax`), raise a
  warning; 973 does not pick a loss-offset order.

## 6. Coupling with the tax computation (later phase)

`calculateTaxAmounts` taxes all taxable income at the preferred `tax_rate` except sort code 991.
6111 code 510 assumes the same. 1214 computes no rate codes at all.

The 973 split should become the source of truth, through a **stored, confirmed** result. It should
not be computed live from `calculateTaxAmounts`, for three reasons:

- the tax report is annual-audit step 13, and 973 is step 15;
- a live call would create a module cycle;
- a signed figure must not move silently when the ledger changes.

Sequence:

1. **"Confirm Part F."** Store the final per-rate amounts and a timestamp in the 973 profile.
2. **Pure split helper.** Add `corporate-taxes/helpers`
   `splitTaxableIncomeByRate(total, special991, confirmedSplit?)`. Without a confirmed split it
   returns today's behaviour **unchanged**. Guard it with snapshot tests of the tax report and 6111
   (`tax.helper.test.ts`, `shaam6111-computation.helper.test.ts`). Then `calculateTaxAmounts` and
   6111 code 510 use it.
3. **1214.** Add `CODE_SOURCES` for 151 / 152 / 163 from the _confirmed_ split, and derive 018 / 102
   / 849 / 850 from the regime settings.
   - 1214 never calls the 973 builder, and 973 reads only 1214 _overrides_, so there is no
     recursion.

## 7. API and output

### GraphQL (mirrors `report1214`)

- `report973(ownerId, year): Report973!` returns:
  - `owner` and `profile`;
  - `partA`..`partF`: each cell is
    `{ value: number | text, source: COMPUTED | OVERRIDE | INPUT, computedValue, drillDown }`, so a
    cell can hold the text "מעל 75" or "מעל 200";
  - `eligibility`: each test, whether it passes, and which alternative qualifies;
  - `validation`: errors and warnings with `ruleId`, `path` and part;
  - `reconciliation`;
  - `form`: the print model.
- `report973SupportedYears` and a supported form-version map. A year with no known layout raises an
  issue.
- `report973Profile` / `updateReport973Profile`. Writes require the active owner, as in 1214.

### Output for v1

A server-built `Form973` model drives a **client HTML print view**: two RTL A4 pages, printed to PDF
from the browser, as form 1342 does. The browser handles bidi and Hebrew shaping.

Overlaying the official PDF would need hand-measured coordinates for each form version, plus manual
Hebrew reordering in pdf-lib. The PDF has no AcroForm fields, and no library in the repo does this
today. That option is deferred until the replica is shown to be unacceptable (§10). XLSX for the
annex and working paper comes after the print view.

### Client

- `screens/reports/form-973-report/`: parts as tabs, an issues panel, and drill-down from figures to
  ledger and salary records.
- A profile editor, and an R&D classification table for Part D.
- The print view.
- Annual audit: step 15 becomes "Form 973", a `StepWithLink` to the new route (modelled on step 18).
  The 901א link moves to its own `SimpleStep`, so one done-status does not cover two forms. Step
  15's title no longer duplicates step 14's.

## 8. Pull requests

Each PR is small and reviewable on its own.

1. Docs: this plan and knowledge.md _(this PR)_.
2. Extract the owner/role helper and the guarded books loader from `report-1214` (no behaviour
   change).
3. Extract `profitLossByYears` from `loadAnnualTaxData`, with a test.
4. Extract `loadCompanyIdentity`; move 1214 and 1342 to it (snapshot their output first).
5. `report-973/domain`: types, Part B, eligibility, nexus, Part F allowed cells, the rule registry,
   the ESLint purity guard, unit tests. No GraphQL.
6. Migration: regime and area columns on `corporate_tax_variables`; GraphQL CRUD; the rate
   consistency rule.
7. Client: enterprise settings section.
8. Migration: `report_973_profiles`; provider; profile query and mutation.
9. The `report973` query with Parts A and B; `employees.department`; `salaries/helpers` for employer
   cost and weighted headcount.
10. `benefited_intangible_assets`: table, GraphQL, editor, Part C.
11. Extract the R&D classification (compliance report behaviour preserved);
    `businesses.related_party_relation` and the R&D role; Part D for one asset.
12. Parts E and F; reconciliation.
13. Client: report page (read-only, issues, drill-down).
14. Client: profile editor and R&D classification table.
15. Client: print view.
16. Annual-audit step 15.
17. Later: confirm Part F → tax split feedback → 1214 computed sources; per-asset annex; XLSX; PDF
    overlay.

Update the module list in `packages/server/CLAUDE.md` in PR 8 or 9. It is already stale: it lacks
`report-1214`, `annual-audit`, `onboarding` and `foreign-securities`.

## 9. Testing

- **Domain:** a unit test per calculator, covering:
  - ratios exactly at 7%, 20% and 25%;
  - the ≥ 50-employee and ≥ NIS 10M minimums;
  - the nexus ratio capped at 1;
  - a zero revenue or zero base year;
  - the "מעל 75" / "מעל 200" text cells;
  - field 7 for years ≥ 2022.
- **Rule discipline:** `RULE_CASES` typed per `RuleId`, a pass and a fail case for every rule, and a
  test that keeps them in sync with the rules table in knowledge.md §5.
- **Golden fixture:** the filled example (to be provided) becomes domain input JSON → expected
  cells. PR 5 does not wait for it.
- **Input builder:** pure `assemble…` tests (as in `report-1214-input.helper.test.ts`), plus one
  DB-backed integration test (as in `shaam6111.integration.test.ts`).
- **Extraction PRs:** snapshot the existing outputs before each move.
- **Client:** a print-view snapshot test (as in `form-1342.test.tsx`), plus `tsc --noEmit`.

## 10. Open questions for the product owner / accountant

1. **Is an HTML replica of the form acceptable when attached to 1214,** or must it be the official
   PDF filled in? This decides whether the PDF overlay is needed at all.
2. **Salaries and R&D.** `salary-charge-ledger.helper.ts` posts all salary expense to one tax
   category. If that category is under an R&D sort code (930/931), the P&L counts 100% of salaries
   as R&D, and a non-R&D employee would make Part B rows 11 and 14 disagree. v1 warns. Is a
   per-department salary ledger split wanted? It is a ledger change, a project of its own.
3. **Deel contractors.** Do workers paid through the Deel module count as headcount (full-time
   contractor workers), as R&D abroad, or as loaned workers?
4. **R&D abroad by unrelated parties.** Qualifying or not? The regulation excludes only related
   parties abroad, and practice varies.
5. **1214 codes 039 / 040.** Confirm they are the preferred-enterprise 7.5% / 16% lines.
6. **The filled example.** Which cells do accountants actually fill, and what does the annex look
   like?

## 11. Review log

v1 was reviewed by an architecture agent against the code. Every factual claim below was checked
before it was accepted.

**Corrected:**

- **"Generalize `loadAnnualTaxData`'s year window."** The ledger is already loaded from 1990; only
  the P&L is limited to three years. Now: extract `profitLossByYears`.
- **1214 record 2000 codes 450–460 as 973 outputs.** They belong to the form 1323 foreign tax credit
  appendix. Dropped.
- **Code 064 in knowledge.md.** It is a bank surcharge. Removed.
- **"Pick one incorporation date source" (was open).** Decided: `registration_date`. The other
  column has no readers.
- **Residency assumed missing.** It exists as `businesses.country`; only the relation is new.
- **Treating the compliance report as an Israel/abroad R&D split.** It covers two subcontractor
  categories, is not owner-scoped, and uses a different revenue definition. Now: extract it with a
  snapshot, and use one revenue definition.
- **Step 15 as a `StepWithLink`.** That component takes one link and step 15 has two. Now: 901א gets
  its own step.
- **The Part F cross-check.** It must add sort code 991 back.

**Changed design:**

- **Enterprise regime.** Moved from "admin business, per year range" to `corporate_tax_variables`,
  so it lives with the rate the books use.
- **Benefited assets.** A relational table with `as_of_year` opening balances, not profile JSONB.
- **R&D overrides.** Keyed by `(charge_id, tax_category_id)`, not by ledger record ID.
- **Tax feedback.** Through a stored, confirmed split, after a read-only reconciliation phase.
- **Shared helpers.** Four behaviour-preserving extractions are scheduled first (owner guard, books
  loader, multi-year P&L, company identity).
- **v1 scope.** Limited to one asset or a reg. 5 election.

**Kept:**

- a server module, not a package;
- a per-report profile table;
- the print view first;
- the R&D sort-code ranges as the R&D definition.
