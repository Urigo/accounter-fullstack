# Form 973 (annual notice for a technological / preferred enterprise): implementation plan

Status: **v3**. Aligned with the parallel form 901א plan and with the product owner's answers (see
[§12](#12-review-log)). Domain background: [knowledge.md](./knowledge.md).

## 1. Goal and scope

Produce form 973 for an owner and tax year, as part of the annual audit workflow:

- fill everything the books, the company settings and the tax-incentive regime can supply;
- collect the rest in a per-year profile;
- validate it against the form's rules and the eligibility thresholds;
- reconcile it with the tax computation and form 1214;
- output a printable HTML form ready to sign. HTML is acceptable; the official PDF is not overlaid.

The form applies to a Preferred Enterprise as well as a technological one (knowledge.md §1). The
parts a Preferred Enterprise needs do not touch the R&D machinery, so the work is staged:

- **Stage 1: Preferred Enterprise (PFE / SPFE): Parts A, E, F (rows 36 and 38) and the
  declaration.** These parts come from the regime, the identity, salaries and `taxAmounts`. A tenant
  that files 901א needs 973 every benefit year as well (1214 instructions), so this stage delivers
  the earliest value.
- **Stage 2: Technological Enterprise (PTE / SPTE): Parts B, C, D and rows 35 / 37.** It covers one
  benefited intangible asset, or several under a regulation 5 product-group election.
- **Later:**
  - the per-asset annex;
  - feeding the confirmed Part F split back into the tax report, 6111 and 1214 (§7);
  - an XLSX working paper.

**Out of scope:**

- 901א and 902 (901א has its own plan, §3);
- the 2026 R&D credit law;
- filing, since the accountant attaches 973 to 1214;
- transfer-pricing studies (their result is an input).

## 2. Decision: a server module of its own, not a package

**`packages/server/src/modules/report-973`**, registered beside `report-1214`. The 901א plan reaches
the same conclusion for the same reasons.

- **No electronic format.** The generator packages isolate a SHAAM file codec. 973, like 901א, has
  no electronic format, so a package would have nothing to serialize.
- **Small pure logic.** It is a dozen formulas, threshold checks and an allowed-cells map. As a
  package, every change to a formula would go through `build:tools`, bob and changesets.
- **The hard part needs the server.** It reads the books, salaries, settings and the tax
  computation. The repo already keeps pure form logic in the server
  (`depreciation-form-1342.helper.ts`, `shaam6111-computation.helper.ts`).
- **Its own module, not inside `reports` or `tax-incentives`.** 973 has a profile table, a profile
  mutation and the Part D machinery, the size of `report-1214`. The small, read-only `report901a`
  fits inside `tax-incentives`, as the 901א plan has it. 973 depends on `tax-incentives` (regimes,
  assets) and on `reports` (books, P&L, tax). Nothing depends on 973.

| Location                                    | Contents                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `report-973/domain/`                        | Form-specific, DB-free: types, Part B calculators, eligibility, nexus ratio, Part D/F rules, the allowed-cells map, the rule registry (`RULES` + `RULE_CASES`, as in `opcn1214-generator`), and a versioned form layout with labels. An ESLint `no-restricted-imports` override blocks providers, `graphql-modules` and `pg` from it. |
| `tax-incentives` (from the 901א groundwork) | Facts and rules about the regime, shared by 973, 901א, 1214, 6111 and the tax report: `tax_incentive_regimes`, `taxIncentivesForYear`, the statutory rate check, the benefited intangible assets (§5), and later `splitTaxableIncomeByRate` (§7).                                                                                     |

## 3. Coordination with the 901א plan

The two plans run in parallel and touch the same data. **973 builds on the 901א groundwork rather
than duplicating it.**

### Taken from the 901א plan as is

| 901א item                                                                                                                                         | What 973 gets from it                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Groundwork PR 1–2: annual revenue aligned with P&L revenue (sort codes 800 / 810); shared revenue filter                                          | Part B row 10 and the revenue base use the same shared filter. One revenue definition across P&L, 901א and 973.                                                                                                   |
| Groundwork PR 3: shared annual-report owner and role helper                                                                                       | This replaces 973's own extraction. 973 adds only the guarded books loader on top (§4).                                                                                                                           |
| Groundwork PR 4: `tax_incentive_regimes`, the `tax-incentives` module, `taxIncentivesForYear`, the admin UI section                               | Part A fields 2 and 6, the regime gate, the first benefit year (the earliest `from_year`), the allowed Part F rate columns. **This replaces v2's plan to add regime columns to `corporate_tax_variables`** (§12). |
| Groundwork PR 5: 1214 defaults derived from the regime (018 / 102 / 849 / 850 / 851 / 852), the rate-mismatch issue, the corrected 991 docstrings | Removed from 973's later phase. 973 keeps only 1214 codes 151 / 152 / 163.                                                                                                                                        |
| Groundwork PR 6: `ROUTES` for the step 15 / 17 links                                                                                              | The 973 route and step use the same mechanism.                                                                                                                                                                    |

### Proposed additions to the 901א plan

Each is small, and cheaper to add while that work is open than in a later migration.

1. **`development_area`: add `DISTRIBUTED`, with an `area_a_share` (percent).** Field 2 of 973 asks
   for both boxes for a distributed enterprise, and Part F splits row 35 between 7.5% and 12% by
   area. 901א's header can show `DISTRIBUTED` as both boxes, or keep A / other.
2. **Approval on the regime row.** Add `approval_status` (`RECEIVED` / `REQUESTED` / `NONE`),
   `approval_authority` (ITA / Investment Authority / Innovation Authority / pre-ruling) and an
   approval date next to the planned `tax_ruling_reference`. This is 973 field 3, a fact of the
   regime rather than a per-year answer.
3. **`taxIncentivesForYear` also returns `requiresForm973`** (any PFE / SPFE / PTE / SPTE regime
   active that year), `firstBenefitYear`, and the regime family (preferred or technological) that
   selects 973's parts.
4. **Expose which competitiveness test passes.** The 901א pure helper computes the market buckets
   and the 25% test. Have it also return which section 18A(c) test passes: no single market over
   75%, or at least 25% to a market at or above the population threshold. 973 field 5 ("בר תחרות:
   ישיר / עקיף") then defaults from it. "עקיף" (s.18A(c)(2)) stays a profile answer.
5. **Extract `loadCompanyIdentity` before the 901א server PR.** The 901א header (name, file number,
   address, assessing office) is the fourth copy of the identity mapping, after 1214, 1342 and 6111.
   Moving this PR (§4) ahead lets both forms use it.
6. **Step 15: split it into two gated steps.** For example, `15-973` ("Form 973", gated by
   `requiresForm973`) and `15-901a` ("Form 901א", gated by `requiresForm901a`). Each is a
   `StepWithLink`, shown as "not required" when its gate is false. Step IDs are free text
   (`annual_audit_step_status.step_id`). Existing statuses stored under `'15'` are left in place and
   reported once.
7. **A shared official-form print kit, extracted by whichever print view lands second.** It covers
   the A4 RTL page, a checkbox cell, an LTR number cell and the declaration / signature block. Both
   forms end with "שם / תפקיד / חתימה / חותמת". 901א builds on
   `securities-semi-annual-report/declaration-document.tsx`, 973 on `form-1342.tsx`. Don't build the
   kit before both exist.
8. **Benefited intangible assets live in `tax-incentives`.** The table belongs with the other regime
   facts; 973 adds it in stage 2.

## 4. Reuse and extraction (behaviour-preserving)

| What                                                                                                                            | Action                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Owner and role helper                                                                                                           | **From 901א groundwork PR 3.**                                                                                                                                                                                          |
| Guarded books loading (`resolveReport1214TaxData`: skip unless the owner is the active business, turn a failure into a warning) | **Extract** as `resolveAnnualTaxData({ isActiveOwner, load, rules })` beside the owner helper, ideally in the same PR. The 901א P&L cross-check needs the same guard.                                                   |
| Multi-year P&L                                                                                                                  | **Extract** a pure `profitLossByYears(ledgerByYear, entitiesById, years)` from `loadAnnualTaxData`, which already loads the ledger from 1990. Needed in stage 2 (Part B, Y-4..Y).                                       |
| Company identity                                                                                                                | **Extract** `reports/helpers/company-identity.helper.ts` (`loadCompanyIdentity`). Move 1214 and 1342 to it, then 901א; 6111 later. Snapshot the existing outputs first.                                                 |
| Per owner-year profile                                                                                                          | **Copy** the `report_1214_profiles` pattern into `report_973_profiles`.                                                                                                                                                 |
| Issues with rule IDs; COMPUTED / OVERRIDE / INPUT sources                                                                       | **Copy** the 1214 shape into `report-973/domain`. A shared GraphQL `ReportIssue` interface waits until a third report migrates.                                                                                         |
| R&D classification (inside `corporate-tax-ruling-compliance-report.ts`)                                                         | **Extract in the Part D PR** to `reports/helpers/rnd-classification.helper.ts`, with a snapshot of the compliance report first. Point its revenue at the shared 800 / 810 filter, which the 901א groundwork introduces. |
| Employer cost and weighted headcount                                                                                            | **Extract** `salaries/helpers/employer-cost.helper.ts` from `salary-charge-ledger.helper.ts`, and use it there too. Needed in stage 1 (Part E).                                                                         |
| Printable form                                                                                                                  | Copy the 1342 pattern; the shared print kit comes later (§3 item 7).                                                                                                                                                    |

## 5. Settings: one source of truth per fact

**The rule:** per-year answers _on the form_ go in the 973 profile. _Facts about the company_ go in
settings, entered once and shared.

| Fact                                                                                                   | Where                                                                                                                                                                                                                                                            | Year-scoped | Stage |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ----- |
| Name, file number (`vat_number`), address                                                              | `businesses` via `loadCompanyIdentity`                                                                                                                                                                                                                           | no          | 1     |
| Assessment office                                                                                      | `businesses_admin.tax_assessing_office` (exists)                                                                                                                                                                                                                 | no          | 1     |
| Incorporation date                                                                                     | `businesses_admin.registration_date` (required). Deprecate the unread `business_registration_start_date`. Follow-up: annual audit stops reading `user_context.date_established`.                                                                                 | no          | 1     |
| Regime, development area (+ `DISTRIBUTED` share), election year, approval                              | `tax_incentive_regimes` (901א groundwork, plus §3 items 1–2)                                                                                                                                                                                                     | year range  | 1     |
| First benefit year (Part E baseline)                                                                   | derived: the earliest `from_year` of a regime. Regime rows may start before the books, so no separate column is needed.                                                                                                                                          | —           | 1     |
| Group revenue (NIS bn), group employees and salaries, Part E baseline figures before the books         | `report_973_profiles`                                                                                                                                                                                                                                            | yes         | 1     |
| Competitive-enterprise type (field 5)                                                                  | default from the 901א competitiveness test (§3 item 4); "עקיף" in the profile                                                                                                                                                                                    | yes         | 1     |
| VC investment ≥ NIS 8M                                                                                 | `businesses_admin.vc_investment_year`                                                                                                                                                                                                                            | no          | 2     |
| Benefited intangible assets                                                                            | `benefited_intangible_assets` in `tax-incentives`: owner, type (patent / software / breeder / other), description, development start date, reg. 5 election, active years, `opening_cumulative_rd` with an explicit `as_of_year` (the books add only later years) | lifetime    | 2     |
| R&D employee                                                                                           | `employees.department` (`RND` / `GNA` / `SALES_MARKETING` / `COGS`)                                                                                                                                                                                              | effectively | 2     |
| Related party                                                                                          | `businesses.related_party_relation` (1214 relation types). Residency is `businesses.country`, which exists.                                                                                                                                                      | no          | 2     |
| Default R&D role of a counterparty (subcontractor / IP seller / lending employer / foreign contractor) | nullable column on `businesses`                                                                                                                                                                                                                                  | no          | 2     |
| Part F attribution inputs, signer, cell overrides, R&D classification overrides                        | `report_973_profiles`                                                                                                                                                                                                                                            | yes         | 1–2   |

**Client:** the admin-business regime section from the 901א groundwork. 973 adds the VC year there
in stage 2, and a table editor for the benefited assets.

## 6. Data flow per part

| Part            | Stage | Source                                                                                                                                          | Notes                                                                                                                                                                                                              |
| --------------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A               | 1     | `loadCompanyIdentity`; `taxIncentivesForYear` (fields 2, 3, 6); the 901א competitiveness result (5); profile                                    | Field 4 (VC investment) comes from settings in stage 2 and is "לא" until then. Field 7 is "לא" for years ≥ 2022.                                                                                                   |
| E               | 1     | Israel side: salaries filtered by `employer = owner`, via the employer-cost and headcount helper. Group side and pre-books baseline: profile.   | The baseline is the 2 years before `firstBenefitYear`.                                                                                                                                                             |
| F (rows 36, 38) | 1     | `taxAmounts`                                                                                                                                    | Default for a PFE: row 36 = `taxableIncomeAmount` at the regime rate, row 38 = `specialTaxableIncome` (991) at the regular rate. This is the split the books already use, overridable per cell.                    |
| B               | 2     | `profitLossByYears`: revenue through the shared 800 / 810 filter, GAAP R&D 920–925 / 930 / 931, Y-4..Y; salaries headcount                      | Use R&D _incurred_, never the section 20A figures. Cells for years before the books come from overrides, with an issue saying why.                                                                                 |
| C               | 2     | `benefited_intangible_assets`                                                                                                                   | —                                                                                                                                                                                                                  |
| D               | 2     | R&D ledger records classified by counterparty defaults (related party, country, R&D role) and tax category                                      | Overrides are keyed by `(charge_id, tax_category_id)`, because ledger records are re-inserted on regeneration. Overrides that match nothing are reported. Cumulative = opening balance + books after `as_of_year`. |
| F (rows 35, 37) | 2     | `taxAmounts` × nexus ratio, minus the production attribution (cost of sales 910–915 + 10%, overridable) and the marketing attribution (profile) | —                                                                                                                                                                                                                  |

### Reconciliation (read-only)

- **Part F total** must equal `taxableIncomeAmount + specialTaxableIncome.amount`.
  `taxableIncomeAmount` excludes 991, and the code taxes 991 at the regular rate. The
  "preferred-rate" docstrings are wrong; 901א groundwork PR 5 corrects them.
- **Books' implied split:** warn when the 973 split differs from the split the books tax at, and
  show the tax effect.
- **1214:** check rows 35 / 36 against 1214 codes 151 / 152 / 163 / 039 / 040, **overrides only**.
- **Loss years:** warn (`mixedRateLoss`, 1214 code 164). 973 does not choose a loss-offset order.

## 7. Feedback into the tax computation (later)

The confirmed 973 split becomes the source of truth for taxable income by rate. It is never computed
live, for three reasons:

- the tax report is annual-audit step 13, before 973;
- a live call would make a module cycle;
- a signed figure must not move by itself.

Sequence:

1. **"Confirm Part F"** stores the per-rate amounts and a timestamp in the 973 profile.
2. **`splitTaxableIncomeByRate(total, special991, confirmedSplit?)`** in `tax-incentives`. Without a
   confirmed split it returns today's behaviour unchanged, guarded by snapshots of
   `tax.helper.test.ts` and `shaam6111-computation.helper.test.ts`. `calculateTaxAmounts` and 6111
   code 510 then use it.
3. **1214 `CODE_SOURCES` for 151 / 152 / 163** from the confirmed split. The regime-derived 1214
   codes come from the 901א groundwork. 1214 never calls the 973 builder, and 973 reads only 1214
   overrides, so there is no recursion.

## 8. API and output

- **`report973(ownerId, year): Report973!`** returns:
  - `owner`, `profile`, `regime` (from `taxIncentivesForYear`) and `applicableParts`;
  - `partA`..`partF`, where each cell is
    `{ value: number | text, source: COMPUTED | OVERRIDE | INPUT, computedValue, drillDown }` (text
    for "מעל 75" / "מעל 200");
  - `eligibility` (stage 2);
  - `validation` (rule IDs);
  - `reconciliation`;
  - `form`, the print model.
- **`report973SupportedYears`** with a form-version map. A year without a known layout raises an
  issue.
- **`report973Profile` / `updateReport973Profile`.** Writes require the active owner.
- **Output:** a server-built `Form973` model → a client HTML print view (two RTL A4 pages, browser
  print-to-PDF). XLSX working paper later.
- **Client:**
  - `screens/reports/form-973-report/`: parts as tabs, only the applicable parts shown;
  - an issues panel, drill-down, the profile editor, and an R&D classification table (stage 2);
  - the print view;
  - annual-audit step `15-973` (§3 item 6).

## 9. Pull requests

Prerequisites from the 901א plan: groundwork PR 3 (owner helper) and PR 4 (regimes, with the §3
additions). PR 1–2 (revenue) is needed by stage 2 only.

**Stage 1 (Preferred Enterprise):**

1. Docs: this plan and knowledge.md _(this branch)_.
2. Guarded books loader next to the shared owner helper (no behaviour change).
3. `loadCompanyIdentity`; move 1214 and 1342 to it (snapshots first). Ideally before the 901א server
   PR.
4. `report-973/domain`, stage 1 part: types, Part A / E / F rules, allowed cells per regime, rule
   registry, purity lint guard, unit tests.
5. `salaries/helpers/employer-cost.helper.ts` (the ledger helper uses it; no behaviour change) and
   weighted headcount.
6. Migration `report_973_profiles`; provider; profile query and mutation.
7. `report973` query for Parts A, E, F; reconciliation.
8. Client: report page, profile editor, print view.
9. Annual-audit step `15-973`, coordinated with the 901א step.

**Stage 2 (Technological Enterprise):**

10. `profitLossByYears`; domain Part B and eligibility.
11. `businesses_admin.vc_investment_year`, `employees.department`; Part B in the query.
12. `benefited_intangible_assets` in `tax-incentives`: table, GraphQL, editor; Part C.
13. Extract the R&D classification (behaviour preserved); `businesses.related_party_relation` and
    the R&D role; Part D for one asset; nexus ratio.
14. Part F rows 35 / 37; client Part B–D tabs and the R&D classification table.

**Later:**

15. Confirm Part F → `splitTaxableIncomeByRate` → 1214 151 / 152 / 163.
16. The per-asset annex.
17. XLSX.

Update the stale module list in `packages/server/CLAUDE.md` with PR 6. It also lacks `report-1214`,
`annual-audit`, `onboarding` and `foreign-securities`.

## 10. Testing

**The filled example is sensitive.** It may guide the logic, but it must never reach the repository
(the codebase is public). That means:

- no fixtures, snapshots, test names, comments, commit messages or docs derived from its figures or
  identity;
- keep the file outside the repository checkout;
- describe any rule learned from it in generic terms;
- the 901א plan's "compare with the filled example" step stays a local, manual check.

All fixtures use an invented company with round, made-up numbers.

- **Domain:** a unit test per calculator.
  - Thresholds exactly at 7%, 20% and 25%.
  - The ≥ 50-employee and ≥ NIS 10M minimums.
  - The nexus ratio capped at 1.
  - A zero revenue or zero base year.
  - The "מעל 75" / "מעל 200" text cells.
  - Field 7 for years ≥ 2022.
  - The allowed Part F cells per regime.
  - The PFE default split.
- **Rule discipline:** `RULE_CASES` typed per `RuleId`, a pass and a fail case for every rule, and a
  sync test against the knowledge.md §5 rules table.
- **Input builder:** pure `assemble…` tests (as in `report-1214-input.helper.test.ts`), plus one
  DB-backed integration test on the test database with synthetic data (as in
  `shaam6111.integration.test.ts`).
- **Extraction PRs:** snapshot the existing outputs before each move.
- **Client:** a print-view snapshot (as in `form-1342.test.tsx`), plus `tsc --noEmit`.

## 11. Decisions and open questions

**Decided by the product owner:**

- **Output:** HTML print view; no official-PDF overlay.
- **Salaries:** no split by department for now. The salary ledger keeps one expense category. Stage
  2 raises a warning when R&D headcount (from `employees.department`) and R&D salary expense (from
  the sort codes) cannot both be right.
- **Filled example:** reference only, never in the repository (§10).

**Open, to settle later.** The design keeps both configurable: a per-counterparty R&D role default,
a per-record override, and override cells for headcount.

- **Deel contractors:** headcount, R&D abroad, or loaned workers?
- **R&D abroad by unrelated parties:** qualifying or not?

**For the accountant:**

- 1214 codes 039 / 040 are the preferred-enterprise 7.5% / 16% lines.
- Whether a PFE fills Part E, and whether anything in Parts C / D applies to a PFE (knowledge.md
  §1).
- Whether the tenant behind the 901א plan claims Preferred Enterprise rates. If so, stage 1 covers
  its 973.

**For the 901א plan owner:** the eight proposals in §3.

## 12. Review log

**v2 (architecture review of v1).** Every claim below was checked against the code.

- Corrected:
  - the `loadAnnualTaxData` "year window": the ledger is loaded from 1990, so only the P&L needs
    widening;
  - 1214 codes 450–460, which belong to form 1323;
  - code 064, a bank surcharge;
  - the incorporation-date source: `registration_date`;
  - residency, which exists as `businesses.country`;
  - the compliance report, which is not an Israel / abroad R&D split;
  - step 15, which carries two links;
  - the Part F cross-check, which must add 991 back.
- Changed:
  - benefited assets became a relational table with `as_of_year`;
  - R&D overrides are keyed by `(charge_id, tax_category_id)`;
  - tax feedback goes through a confirmed, stored split;
  - four behaviour-preserving extractions come first;
  - v1 covers one asset.

**v3 (901א plan and product-owner answers).**

- **Regime model: `tax_incentive_regimes` (901א) instead of columns on `corporate_tax_variables`
  (v2).** Reasons:
  - the accountant-backed 901א plan already chose it;
  - a company can be preferred _and_ technological at once (1214 code 102 = 6), which needs two
    overlapping rows that one-row-per-effective-date rates cannot hold;
  - tax years are ranges, not effective dates.
  - v2's concern that the regime and the books' rate could disagree is still covered: 901א
    groundwork PR 5 adds the rate-mismatch issue.
- **Staging:** the PFE subset (A, E, F) moved ahead of the technological parts, because 1214
  requires 973 next to 901א for a Preferred Enterprise.
- **Removed or moved:**
  - removed the PDF overlay (HTML accepted);
  - moved the regime-derived 1214 codes, the revenue alignment and the owner helper to the 901א
    groundwork;
  - moved `splitTaxableIncomeByRate` and the assets table to `tax-incentives`;
  - first benefit year is derived from regime rows (no column).
- **Testing:** golden fixtures from the filled example were dropped; all fixtures are synthetic.
