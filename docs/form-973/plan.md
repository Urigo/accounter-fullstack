# Form 973 (annual notice for a technological / preferred enterprise): implementation plan

Status: **draft v1**, before the architecture review. Domain background:
[knowledge.md](./knowledge.md).

## 1. Goal

Produce form 973 for an owner and tax year as part of the annual audit workflow. Fill everything the
books can supply, collect the rest in a per-year profile, validate it against the form's rules and
thresholds, cross-check it against form 1214, and output a printable, signed-ready form plus the
per-asset annex.

Non-goals for v1: form 901א / 902; the 2026 R&D credit law; filing (973 is attached to 1214 by the
accountant); transfer-pricing studies (their result is an input).

## 2. Package or server module?

**Recommendation: a server module (`report-973`), not a new package.** Reasons:

| Question                                         | Generator packages (6111, 1214, PCN874, uniform format)                                                                                                      | Form 973                                                                                                                                     |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Is there a SHAAM electronic file spec to encode? | Yes: fixed-width records, encodings, per-year layouts, hundreds of spec rules. That is what makes them worth isolating, testing on their own and publishing. | **No.** 973 is a 2-page paper/PDF attachment.                                                                                                |
| Where is the hard part?                          | In the file format.                                                                                                                                          | In **collecting data from the books** (ledger by sort code, salaries, tax computation, multi-year history), which only exists in the server. |
| Size of the pure logic                           | Large                                                                                                                                                        | Small: a dozen formulas (ratios, growth rates, nexus), threshold checks, an allowed-cells map.                                               |
| Other consumers                                  | Server, maybe external                                                                                                                                       | Server and client only                                                                                                                       |

A package would mostly be types and ~300 lines of arithmetic, at the cost of build wiring
(`build:tools`, bob, changesets). Instead, keep the pure part DB-free inside the module
(`report-973/domain/`), with no imports from providers, so it can be lifted into a package later if
a real need appears (for example a PDF renderer shared with 901א, or an external consumer).

The closest precedents in this repo:

- `modules/report-1214` — per owner-year **profile** table for what the books cannot supply, input
  builder from books + profile, amounts with `COMPUTED` / `OVERRIDE` source, validation issues with
  stable `ruleId`s, annual audit step 18.
- `modules/reports/helpers/depreciation-form-1342*.ts` — a paper form (no SHAAM spec) built as
  server helpers, exposed as GraphQL data and an XLSX download.
- `modules/reports/helpers/annual-tax-data.helper.ts` — `loadAnnualTaxData()`, the shared books +
  P&L + tax computation used by 6111 and 1214 (R&D = sort codes 920–925, 930, 931; revenue = 800,
  810).

## 3. Data sources and gaps

| Form data                                                 | Available today                                                                                                                                                                                                                                                                                                                       | Gap / plan                                                                                                                                                                                                                                       |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Name, tax file, address                                   | `businesses` (`name`/`hebrew_name`, `vat_number` is used as מספר תיק by 6111, 1214 and 1342, `address_hebrew`, `city`, `zip_code`)                                                                                                                                                                                                    | reuse the 1214 identity mapping                                                                                                                                                                                                                  |
| Assessment office                                         | `businesses_admin.tax_assessing_office` (free text, added 2026-11-29, used by form 1342)                                                                                                                                                                                                                                              | reuse                                                                                                                                                                                                                                            |
| Incorporation date                                        | three candidates: `businesses_admin.registration_date`, `business_registration_start_date`, `user_context.date_established`                                                                                                                                                                                                           | pick one canonical source (open question)                                                                                                                                                                                                        |
| Revenue per year (Part B 10)                              | P&L `revenue` (sort codes 800/810) per year via ledger                                                                                                                                                                                                                                                                                | needs Y-4..Y: generalize `loadAnnualTaxData`'s year window; exclusions (finance, rent, capital gains) are already outside 800/810, verify                                                                                                        |
| R&D per year (Part B 11)                                  | P&L `researchAndDevelopmentExpenses`                                                                                                                                                                                                                                                                                                  | Y-4..Y-1                                                                                                                                                                                                                                         |
| Headcount, R&D headcount (Part B 13–15)                   | `salaries` rows per employee per month with `job_percentage`                                                                                                                                                                                                                                                                          | weighted headcount computable; **R&D employee flag missing** (all salary goes to one salary-expense tax category) → add per-employee R&D designation (see §6)                                                                                    |
| Employees / salaries Israel vs group (Part E)             | Israel side from salaries (employer cost)                                                                                                                                                                                                                                                                                             | group figures and the 2-year baseline are manual profile inputs                                                                                                                                                                                  |
| Israel vs abroad R&D                                      | `corporateTaxRulingComplianceReport` already splits development by `adminContext.general.taxCategories.developmentLocalTaxCategoryId` / `developmentForeignTaxCategoryId`, and R&D type by sort code (920, 922–925 DevOps; 921 R&D trips; 930/931 salaries)                                                                           | extract and reuse that classification                                                                                                                                                                                                            |
| R&D breakdown (Part D)                                    | R&D ledger records with counterparty; nothing models subcontractors, IP acquisition, loaned employees or related parties                                                                                                                                                                                                              | classify each R&D record into direct / acquisition / related / unrelated subcontractor / loaned, Israel / abroad, qualifying / not, per asset. Derive defaults from counterparty (related party? country?) and expense category; allow overrides |
| Cumulative R&D since asset development                    | ledger history (books may not go back far enough)                                                                                                                                                                                                                                                                                     | per-asset opening balance input for years before the books                                                                                                                                                                                       |
| Taxable income (Part F)                                   | `taxAmounts` from the tax computation. **Caveat:** `calculateTaxAmounts` taxes all taxable income at `corporate_tax_variables.tax_rate` (the preferred rate, e.g. 12%) except sort code 991 "special taxable income" at `original_tax_rate` (23%). So today the books assume 100% of taxable income is preferred unless booked to 991 | split into tech / production / marketing / other using nexus ratio + profile inputs (direct production costs, TP study %, marketing attribution)                                                                                                 |
| Enterprise status (Part A 2–7), benefited assets (Part C) | 1214 profile has `claimsCapitalInvestmentLawBenefits`, `preferredEnterprise`                                                                                                                                                                                                                                                          | new enterprise settings (see §6)                                                                                                                                                                                                                 |

## 4. Design

### 4.1 Database (migration)

- `report_973_profiles` (owner_id, year, JSONB blocks, as `report_1214_profiles`): approvals (field
  3), competitive-enterprise type (5), Part E group figures and baseline, Part F attribution inputs,
  per-asset R&D opening balances, manual R&D classifications, cell overrides, declaration signer.
- Enterprise and asset settings (see §6 for where they live).

### 4.2 Server module `report-973`

```
modules/report-973/
  domain/            pure, DB-free: types, part-B/D/E/F calculators, eligibility, nexus,
                     allowed-cells map, rules with ruleIds, per-year layout
  helpers/           input builder (books + profile -> domain input), profile normalize/map
  providers/         Report973ProfileProvider (DataLoader by owner+year)
  resolvers/ typeDefs/
```

GraphQL (mirrors 1214):

- `report973(ownerId, year): Report973!` with `profile`, `partA..partF` (each cell with value,
  source `COMPUTED | OVERRIDE | INPUT`, computed value, drill-down to ledger records where
  relevant), `eligibility` (each test, pass/fail, which alternative qualifies), `validation`
  (errors/warnings), `crossChecks` (vs 1214 fields 151/152/163, total taxable income).
- `report973Profile` / `updateReport973Profile`.
- Output: start with a printable client view (below). A server-side PDF is a later step.

### 4.3 Client

- `screens/reports/form-973-report/`: tabs per part, editable profile inputs, drill-down from R&D
  numbers to ledger records, classification table for R&D records, issues panel.
- Print view replicating the form layout (RTL, A4), via browser print-to-PDF.
- Annual audit: step 15 ("Generate Tax Compliance Report") already carries a dead
  `'Generate 973', href: '/reports/973'` link next to 901א. Turn it into a `StepWithLink` (as step
  18 does) pointing to the new route.
- 1214 integration: 1214 codes 151 / 152 / 163 (and record 2000 codes 450–460) are not computed
  today; they are left to the 1214 profile's overrides. Once 973 Part F exists, it can become their
  `COMPUTED` source.

## 5. Phases

1. **Domain core + knowledge tests**: pure calculators and rules, with fixture tests from the filled
   example the user will share.
2. **Settings & profile**: migration, enterprise/asset settings, profile CRUD.
3. **Books integration**: multi-year revenue / R&D / headcount, R&D classification defaults.
4. **Part D & F**: per-asset nexus, taxable income split, 1214 cross-check.
5. **Client**: report page, profile editor, print view, annual audit step.
6. **PDF** (optional): server-side fill of the official template.

## 6. Admin business setup additions (draft)

- Assessment office, incorporation date.
- Enterprise regime per year range: none / PFE / SPFE / PTE / SPTE; development area (A / other /
  distributed); first benefit year; VC investment ≥ 8M (year); group revenue ≥ 10bn.
- Benefited intangible assets: type (patent / software / breeder / other know-how), description,
  development start date, reg. 5 product-group election.
- Per employee: R&D employee flag (or department).
- Per counterparty: related party flag (also useful for 1214 related-party declarations).

## 7. Open questions

- Is the R&D sort-code range enough to identify R&D, or do some businesses book R&D salaries into
  the general salary category?
- How far back do the books of a typical tenant go, versus the per-asset cumulative R&D need?
- The filled example will show which cells accountants actually fill and the annex format.
