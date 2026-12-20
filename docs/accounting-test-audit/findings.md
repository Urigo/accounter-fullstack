# Accounting audit of the server tests

A review of every test file in `packages/server`, read as an Israeli accountant would: are the
accounting cases the tests encode coherent and correct? Purely functional cases (auth, plumbing,
database wiring) are out of scope.

Each finding has one of five statuses:

- **Fixed**: a definite error, corrected in this branch.
- **Accountant**: a judgement call or a rule we could not confirm. The question is phrased so that
  it can be sent to the accountant as it is.
- **Open**: incoherent or unrealistic test data that no assertion depends on. Not fixed yet.
- **Production**: a defect in production code that the tests miss or lock in. Not fixed here; each
  needs its own change.
- **Gap**: a case that matters in practice and no test covers.

Line numbers are those of the commit this document was written on; they drift as files change.

## Progress

| Batch | Scope                                                                  | Files | Status      |
| ----- | ---------------------------------------------------------------------- | ----- | ----------- |
| 1     | Cross-module and integration tests (`packages/server/src/__tests__`)   | 60    | Done        |
| 2     | `ledger`, `reports`, `foreign-securities`, `report-973`, `report-1214` | 133   | Done        |
| 3+    | The remaining modules                                                  | 300   | Not started |

## Batch 1: cross-module and integration tests

Every asserted figure was recomputed and is arithmetically correct. One fixture expectation was
wrong.

### Fixed

- **F1. Expense scenario B, debit side of the expected ledger.**
  [`expense-scenario-b.ts:188`](../../packages/server/src/__tests__/fixtures/expenses/expense-scenario-b.ts#L188)
  A USD supplier invoice plus its bank payment makes two records: debit expense / credit supplier,
  then debit supplier / credit the USD account. The expected debit entities listed the USD account
  instead of the supplier. Nothing compared the list with the generated ledger
  ([`expense-scenario-b.test.ts:114`](../../packages/server/src/__tests__/fixtures/expenses/expense-scenario-b.test.ts#L114)
  reads only the first element), so it passed.

### Questions for the accountant

#### VAT report and PCN874

Test file:
[`vat-report-cases.integration.test.ts`](../../packages/server/src/__tests__/vat-report-cases.integration.test.ts)

- **A1. Issued VAT invoice left out because the charge is called a refund.** Case X17 at
  [`vat-report-cases.integration.test.ts:288`](../../packages/server/src/__tests__/vat-report-cases.integration.test.ts#L288),
  expectation at
  [`vat-report-cases.integration.test.ts:1147`](../../packages/server/src/__tests__/vat-report-cases.integration.test.ts#L1147).
  A regular tax invoice of 1,170 including 170 VAT, issued by the business, appears in neither the
  report nor PCN874 because the charge description contains "refund". The rule is by description
  text alone:
  [`common-charge-ledger.helper.ts:384`](../../packages/server/src/modules/ledger/helpers/common-charge-ledger.helper.ts#L384),
  applied at
  [`get-vat-records.resolver.ts:199`](../../packages/server/src/modules/reports/resolvers/get-vat-records.resolver.ts#L199).
  _Question:_ if we issued a regular tax invoice with VAT (not a credit invoice) on a transaction
  that is economically a refund or reimbursement received, may it be left out of the output-VAT
  report and PCN874? Is there any legitimate case for excluding an issued tax invoice with VAT?
- **A2. "Amount before VAT" on a partly deductible invoice.** Case E08b at
  [`vat-report-cases.integration.test.ts:217`](../../packages/server/src/__tests__/vat-report-cases.integration.test.ts#L217),
  expectations at
  [`vat-report-cases.integration.test.ts:1171`](../../packages/server/src/__tests__/vat-report-cases.integration.test.ts#L1171)
  and
  [`vat-report-cases.integration.test.ts:1205`](../../packages/server/src/__tests__/vat-report-cases.integration.test.ts#L1205).
  Invoice 3,510 = 3,000 net + 510 VAT, two thirds of the VAT deducted (340). The report and the
  PCN874 T record show 3,170 as the amount before VAT: the total minus the deducted VAT
  ([`vat-report.helper.ts`](../../packages/server/src/modules/reports/helpers/vat-report.helper.ts)).
  _Question:_ in a PCN874 input record for an invoice where only 2/3 of the input VAT is deductible,
  what goes in "invoice amount excluding VAT": the full net (3,000), the proportional net (2,000),
  or net plus the non-deductible VAT (3,170)?
- **A3. Scope of the 2/3 rule.**
  [`vat-report-cases.integration.test.ts:204`](../../packages/server/src/__tests__/vat-report-cases.integration.test.ts#L204).
  The reduced deduction works only when the charge has a depreciation record, and the result always
  lands in "equipment inputs". There is no 1/4 option and no partial deduction for ordinary
  expenses. _Question:_ is it right that a partial input-VAT deduction is available only for
  fixed-asset purchases? Do we need 2/3 or 1/4 for mixed-use running expenses under "other inputs"
  (regulation 18)?
- **A4. Zero-rated exports reported as L records.** Cases I10, I15 and I16 at
  [`vat-report-cases.integration.test.ts:358`](../../packages/server/src/__tests__/vat-report-cases.integration.test.ts#L358)
  and
  [`vat-report-cases.integration.test.ts:397`](../../packages/server/src/__tests__/vat-report-cases.integration.test.ts#L397),
  expectations at
  [`vat-report-cases.integration.test.ts:1239`](../../packages/server/src/__tests__/vat-report-cases.integration.test.ts#L1239)
  and
  [`vat-report-cases.integration.test.ts:1288`](../../packages/server/src/__tests__/vat-report-cases.integration.test.ts#L1288).
  Zero-rated invoices and a credit invoice to a US customer are classified L2 (unidentified
  customer, zero/exempt), and the credit invoice is a negative L line. _Question:_ for zero-rated
  service exports to a foreign company (no customs export entry), is record type L correct in
  PCN874, or should it be S with zero VAT, or Y (export)?
- **A5. 0% VAT sale to an Israeli private customer.** Case I11 at
  [`vat-report-cases.integration.test.ts:246`](../../packages/server/src/__tests__/vat-report-cases.integration.test.ts#L246).
  Accepted and reported as zero/exempt without recording which exemption or zero-rate section
  applies. _Question:_ is that acceptable for a licensed dealer?
- **A6. Exchange rate for a USD invoice between Israeli dealers.** Cases E03 and I13 at
  [`vat-report-cases.integration.test.ts:343`](../../packages/server/src/__tests__/vat-report-cases.integration.test.ts#L343).
  Converted at the latest stored rate on or before the document date. _Question:_ should the VAT
  report use the representative rate of the invoice date, or the shekel VAT amount printed on the
  invoice when the two differ?

#### Form 6111 and Form 1214

- **A7. Excess expenses on line 190, line 110 empty.**
  [`shaam6111.integration.test.ts:444`](../../packages/server/src/__tests__/shaam6111.integration.test.ts#L444).
  Non-deductible gifts of 2,000 are expected on tax-adjustment line 190, with line 110 (הוצאות
  עודפות) asserted to be 0. Deliberate in
  [`shaam6111-computation.helper.ts`](../../packages/server/src/modules/reports/helpers/shaam6111-computation.helper.ts).
  _Question:_ in the 6111 tax-adjustment section, should non-deductible gifts, refreshments, excess
  travel-abroad and vehicle expenses go on line 110, or is it acceptable to report them all on line
  190?
- **A8. Mandatory 1214 fields filled with arbitrary values.**
  [`report-1214.integration.test.ts:383`](../../packages/server/src/__tests__/report-1214.integration.test.ts#L383),
  [`report-1214-profile.integration.test.ts:479`](../../packages/server/src/__tests__/report-1214-profile.integration.test.ts#L479).
  Codes 018, 072, 081, 094 and 263 are user-typed overrides; the system computes only code 165
  ([`report-1214-amounts.helper.ts`](../../packages/server/src/modules/report-1214/helpers/report-1214-amounts.helper.ts)).
  _Question:_ on form 1214, what do fields 072, 081, 094 and 263 represent, and must any of them tie
  arithmetically to another field or to 6111 line 500?
- **A9. A 40% shareholder marked "not controlling".**
  [`report-1214.integration.test.ts:409`](../../packages/server/src/__tests__/report-1214.integration.test.ts#L409),
  [`report-1214-shareholders.integration.test.ts:279`](../../packages/server/src/__tests__/report-1214-shareholders.integration.test.ts#L279).
  Validates with no warning. _Question:_ in the 1214 shareholders table, which definition does "בעל
  שליטה" follow (10% per section 32(9), or over 50%)? Should the system warn when a holder of 10% or
  more is marked "no"?
- **A10. Donations below the yearly minimum.**
  [`report-1214.integration.test.ts:696`](../../packages/server/src/__tests__/report-1214.integration.test.ts#L696).
  Code 070 = 200 with two receipts for tax year 2024. _Question:_ is field 070 the total of section
  46 donations, and should the system warn when it is below the year's minimum?

#### Form 973

Test file:
[`report-973.integration.test.ts`](../../packages/server/src/__tests__/report-973.integration.test.ts).
Background: [`knowledge.md`](../../docs/form-973/knowledge.md)

- **A11. Row for a regular preferred enterprise.**
  [`report-973.integration.test.ts:731`](../../packages/server/src/__tests__/report-973.integration.test.ts#L731).
  The whole taxable income goes to Part F row 36 (7.5% in area A, 16% elsewhere). _Question:_ for a
  regular מפעל מועדף (not technological), is preferred income reported in row 36 with rows 35 and 37
  empty, including in area A where row 35 also has a 7.5% column?
- **A12. Direction of the change amount.**
  [`report-973.integration.test.ts:774`](../../packages/server/src/__tests__/report-973.integration.test.ts#L774).
  Asserted as tax year minus baseline. _Question:_ in Part E, is "סכום השינוי" the tax-year figure
  minus the two-year average?
- **A13. Controlling shareholders in the headcount.**
  [`report-973.integration.test.ts:548`](../../packages/server/src/__tests__/report-973.integration.test.ts#L548).
  Counted in rows 31 and 33; the code marks this as pending the accountant. _Question:_ are
  controlling shareholders who receive a salary counted in Part E rows 31 and 33 (and Part B row
  13)?
- **A14. Consultants left out.**
  [`report-973.integration.test.ts:791`](../../packages/server/src/__tests__/report-973.integration.test.ts#L791).
  _Question:_ should full-time consultants or contractor workers be included in the Israel headcount
  and employer cost of Part E, and under what conditions?
- **A15. Losses and the Part F total.**
  [`report-973.integration.test.ts:739`](../../packages/server/src/__tests__/report-973.integration.test.ts#L739).
  _Question:_ should the Part F total equal taxable income before or after offsetting losses carried
  forward?
- **A16. What "employer cost" includes.**
  [`report-973.integration.test.ts:770`](../../packages/server/src/__tests__/report-973.integration.test.ts#L770).
  Production:
  [`employer-cost.helper.ts`](../../packages/server/src/modules/salaries/helpers/employer-cost.helper.ts).
  _Question:_ does "שכר עבודה (עלות מעביד)" in rows 33/34 include imputed benefits and expense
  reimbursements, or only gross pay plus employer contributions?
- **A17. Is form 973 due for a regular preferred enterprise.**
  [`tax-incentives.integration.test.ts:679`](../../packages/server/src/__tests__/tax-incentives.integration.test.ts#L679),
  [`annual-audit-setup-checks.integration.test.ts:325`](../../packages/server/src/__tests__/annual-audit-setup-checks.integration.test.ts#L325).
  _Question:_ must a regular preferred enterprise with no technology income attach form 973, and
  from which tax year?

#### Tax incentives and Form 901א

Test file:
[`form-901a-report.integration.test.ts`](../../packages/server/src/__tests__/form-901a-report.integration.test.ts)

- **A18. When form 908 is due.**
  [`form-901a-report.integration.test.ts:867`](../../packages/server/src/__tests__/form-901a-report.integration.test.ts#L867)
  and
  [`form-901a-report.integration.test.ts:533`](../../packages/server/src/__tests__/form-901a-report.integration.test.ts#L533).
  Treated as missing whenever the regime has an election year and no 908 date. One fixture has 908
  filed on 2015-06-30 for a regime that starts in 2015, reported as filed with no warning.
  _Question:_ is 908 due only when the company previously had an approved or benefited enterprise
  and moved to the preferred track? If it was filed after 31 May, can the preferred regime start
  that year?
- **A19. The markets table.**
  [`form-901a-report.integration.test.ts:684`](../../packages/server/src/__tests__/form-901a-report.integration.test.ts#L684).
  _Question:_ does the tick mark a market with fewer inhabitants than the threshold, or one that
  meets it? Does a market at exactly 5% of sales get its own row? How is the "other markets" row
  filled when it mixes large and small countries?
- **A20. What a market is.**
  [`form-901a-report.integration.test.ts:599`](../../packages/server/src/__tests__/form-901a-report.integration.test.ts#L599).
  Each customer country is a market, and the base is all revenue
  ([`form-901a-markets.ts`](../../packages/server/src/modules/tax-incentives/helpers/form-901a-markets.ts)).
  _Question:_ for section 18A(c)(1), is each country a separate market or is the EU one market? Is
  the base all revenue or only the enterprise's sales?
- **A21. Form 901 for legacy enterprises.**
  [`form-901a-report.integration.test.ts:663`](../../packages/server/src/__tests__/form-901a-report.integration.test.ts#L663).
  _Question:_ should an approved or benefited industrial enterprise be told to file form 901? Is
  901א due for every preferred enterprise or only industrial ones?
- **A22. Code 102 with two regimes.**
  [`tax-incentives.integration.test.ts:704`](../../packages/server/src/__tests__/tax-incentives.integration.test.ts#L704).
  _Question:_ is 1214 code 102 = 6 right when one company holds both a preferred and a technological
  enterprise in the same year?
- **A23. Historical reduced rates.**
  [`tax-incentive-rates.ts`](../../packages/server/src/modules/tax-incentives/helpers/tax-incentive-rates.ts)
  (marked "to confirm with the accountant" in the code). Preferred enterprise 15% / 10% for
  2011-2012, 12.5% / 7% for 2013, area A 9% for 2014-2016, special preferred 8% / 5% from 2011.
  _Question:_ are these pre-2017 rates right?

#### Payroll

Test file:
[`payroll-run.integration.test.ts`](../../packages/server/src/__tests__/payroll-run.integration.test.ts)

- **A24. Global overtime and the fund base.**
  [`payroll-run.integration.test.ts:262`](../../packages/server/src/__tests__/payroll-run.integration.test.ts#L262),
  [`payroll-run.integration.test.ts:415`](../../packages/server/src/__tests__/payroll-run.integration.test.ts#L415).
  Base 15,000 plus fixed global overtime 1,000; pension, severance and study fund are on 15,000
  ([`payslip.ts:514`](../../packages/israeli-payroll/src/payslip.ts#L514)). _Question:_ for a fixed
  global-overtime payment paid regardless of hours, should the default deposits be on 15,000 or on
  16,000?
- **A25. Controlling shareholder with regular pension terms.**
  [`payroll-run.integration.test.ts:275`](../../packages/server/src/__tests__/payroll-run.integration.test.ts#L275).
  _Question:_ should payroll or its audit flag anything about an 8.33% severance deposit for a
  controlling shareholder (the section 32(9) cap), or is that a company-tax matter only?
- **A26. January and February 2026 on the 2025 brackets.**
  [`payroll-run.integration.test.ts:548`](../../packages/server/src/__tests__/payroll-run.integration.test.ts#L548),
  [`payroll-run.integration.test.ts:593`](../../packages/server/src/__tests__/payroll-run.integration.test.ts#L593).
  Rule: [`y2026.ts`](../../packages/israeli-payroll/src/rules/years/y2026.ts). _Question:_ is it
  right that these two months were computed on the 2025 brackets, with the 2026 brackets applied
  retroactively from March? Should a January 2026 payslip on the new brackets be an error?

#### Imported services

- **A27. No reverse-charge VAT on a US consulting invoice.**
  [`expense-scenario-b.ts:175`](../../packages/server/src/__tests__/fixtures/expenses/expense-scenario-b.ts#L175).
  _Question:_ when an Israeli dealer buys consulting services from a US supplier, should the books
  show the reverse-charge VAT entries (self-invoice), or is expense-only acceptable?

### Open: incoherent test data

- **O1.**
  [`shaam6111.integration.test.ts:311`](../../packages/server/src/__tests__/shaam6111.integration.test.ts#L311):
  tax expense booked at 9,000; 23% of the taxable 40,000 is 9,200, and no tax is booked for 2024.
- **O2.**
  [`shaam6111.integration.test.ts:55`](../../packages/server/src/__tests__/shaam6111.integration.test.ts#L55):
  export revenue (code 1040) against domestic receivables (7310); the tax provision is credited to
  9420 instead of 9340.
- **O3.**
  [`shaam6111.integration.test.ts:300`](../../packages/server/src/__tests__/shaam6111.integration.test.ts#L300):
  the comment says gifts feed line 110; the test asserts line 190.
- **O4.**
  [`report-1214.integration.test.ts:52`](../../packages/server/src/__tests__/report-1214.integration.test.ts#L52):
  the comment derives the withholding file number from the company number; the generator's rule says
  it is not derived from it.
- **O5.**
  [`report-1214.integration.test.ts:729`](../../packages/server/src/__tests__/report-1214.integration.test.ts#L729):
  sole shareholder with 100% dividend rights and 60% voting rights.
- **O6.**
  [`report-1214-shareholders.integration.test.ts:271`](../../packages/server/src/__tests__/report-1214-shareholders.integration.test.ts#L271):
  voting rights with three decimals (60.125 + 39.875) would round to 100.01 on the form.
- **O7.**
  [`report-1214-profile.integration.test.ts:327`](../../packages/server/src/__tests__/report-1214-profile.integration.test.ts#L327):
  `noBankAccount: true` together with a bank account; donation receipts with no code 070; R&D
  investment with no code 165.
- **O8.**
  [`report-973.integration.test.ts:700`](../../packages/server/src/__tests__/report-973.integration.test.ts#L700):
  the happy path sets indirect competitiveness while also passing the direct test, a state the
  system itself warns about.
- **O9.**
  [`report-973.integration.test.ts:495`](../../packages/server/src/__tests__/report-973.integration.test.ts#L495):
  salaries with no salary expense in the ledger, an Israeli B2B sale with no VAT line, export
  revenue on 6111 code 1010.
- **O10.**
  [`report-973.integration.test.ts:976`](../../packages/server/src/__tests__/report-973.integration.test.ts#L976):
  title says "before the regime existed"; it is the form that did not exist before 2017.
- **O11.**
  [`report-973-profile.integration.test.ts:287`](../../packages/server/src/__tests__/report-973-profile.integration.test.ts#L287):
  `regulation10.applied: true` used as a generic toggle for years after 2021, where it is legally
  impossible; override ids at
  [`report-973-profile.integration.test.ts:291`](../../packages/server/src/__tests__/report-973-profile.integration.test.ts#L291)
  are not real cell ids.
- **O12.**
  [`form-901a-report.integration.test.ts:513`](../../packages/server/src/__tests__/form-901a-report.integration.test.ts#L513):
  23% company tax seeded for 2017 (24% then).
- **O13.**
  [`form-901a-report.integration.test.ts:833`](../../packages/server/src/__tests__/form-901a-report.integration.test.ts#L833):
  an approved enterprise with an election year and a form 908 dated 2006, before the form existed.
- **O14.**
  [`annual-audit-setup-checks.integration.test.ts:325`](../../packages/server/src/__tests__/annual-audit-setup-checks.integration.test.ts#L325):
  the title promises the competitiveness test; nothing about it is asserted.
- **O15.**
  [`vat-report-cases.integration.test.ts:541`](../../packages/server/src/__tests__/vat-report-cases.integration.test.ts#L541):
  depreciation cost seeded as 3,000 while the report treats 3,170 as the net cost.
- **O16.**
  [`vat-report-cases.integration.test.ts:554`](../../packages/server/src/__tests__/vat-report-cases.integration.test.ts#L554):
  a VAT payment of 1,000 for a month whose result is a refund of 729.
- **O17.**
  [`vat-report-cases.integration.test.ts:316`](../../packages/server/src/__tests__/vat-report-cases.integration.test.ts#L316):
  an allocation number on a 2,000 invoice, far below the threshold.
- **O18.**
  [`annual-revenue-report.integration.test.ts:417`](../../packages/server/src/__tests__/annual-revenue-report.integration.test.ts#L417):
  comments call the 2020 invoicing record a payment.
- **O19.**
  [`document.test.ts:159`](../../packages/server/src/__tests__/factories/document.test.ts#L159): VAT
  amounts that match no real rate (427.35 on 2,500).
- **O20.**
  [`document.test.ts:130`](../../packages/server/src/__tests__/factories/document.test.ts#L130):
  credit invoices modelled with a negative total; production takes the absolute value and swaps
  creditor and debtor.
- **O21.** Fixed in batch 2, see F3.
- **O22.**
  [`payroll-run.integration.test.ts:870`](../../packages/server/src/__tests__/payroll-run.integration.test.ts#L870):
  the synthetic "Taxi" row debits the owner business instead of an expense category.

### Gaps

- **G1.** VAT: the 17% to 18% boundary days (2024-12-31 / 2025-01-01), a local credit invoice with
  VAT, and a reverse-charge case are not tested.
  [`vat-report-cases.integration.test.ts`](../../packages/server/src/__tests__/vat-report-cases.integration.test.ts)
- **G2.** Form 1214: nothing ties the return to the books (taxable income, 23% tax, advances,
  withholding credits, loss carry-forward), because production does not compute them yet.
  [`report-1214.integration.test.ts`](../../packages/server/src/__tests__/report-1214.integration.test.ts)
- **G3.** Form 6111: no loss year, no prior-year loss offset.
  [`shaam6111.integration.test.ts`](../../packages/server/src/__tests__/shaam6111.integration.test.ts)
- **G4.** Form 973: no period-boundary record and no loss year at the integration level.
  [`report-973.integration.test.ts`](../../packages/server/src/__tests__/report-973.integration.test.ts)
- **G5.** Payroll: the integration tests assert almost no monetary figure (no brackets, no Bituach
  Leumi amounts, no employer cost, no balanced salary ledger).
  [`payroll-run.integration.test.ts:476`](../../packages/server/src/__tests__/payroll-run.integration.test.ts#L476)

## Batch 2: ledger, reports, foreign-securities, report-973, report-1214

133 test files. Every asserted figure was recomputed and is arithmetically correct. Two pieces of
test data were wrong and are fixed; two production defects were found and are not.

### Fixed

- **F2. Invalid withholding file number used as a valid one.**
  [`report-1214-input.helper.test.ts:222`](../../packages/server/src/modules/report-1214/helpers/__tests__/report-1214-input.helper.test.ts#L222)
  and
  [`company-details.characterisation.test.ts:96`](../../packages/server/src/modules/report-1214/helpers/__tests__/company-details.characterisation.test.ts#L96)
  used `951400002` as a legitimate profile override and asserted it reaches the form with no issue.
  It fails the Israeli check digit (the same file calls it "not a valid Israeli ID" at
  [`report-1214-input.helper.test.ts:200`](../../packages/server/src/modules/report-1214/helpers/__tests__/report-1214-input.helper.test.ts#L200)),
  so the generator would reject the file. Replaced with `951400035`, which is valid.
- **F3. Expense scenario A, expected ledger.**
  [`expense-scenario-a.ts:177`](../../packages/server/src/__tests__/fixtures/expenses/expense-scenario-a.ts#L177)
  said two records but totals of 500 and one entity per side. The charge makes two records of 500
  (receipt: debit expense / credit supplier; payment: debit supplier / credit bank), so the
  whole-ledger totals are 1,000 and the supplier is on both sides. Now consistent with scenario B.
  Both scenario integration tests now compare the fixture's entity lists with the generated ledger
  ([`ledger-scenario-a.integration.test.ts:197`](../../packages/server/src/modules/ledger/__tests__/ledger-scenario-a.integration.test.ts#L197),
  [`ledger-scenario-b.integration.test.ts:205`](../../packages/server/src/modules/ledger/__tests__/ledger-scenario-b.integration.test.ts#L205));
  with the old scenario B fixture that assertion fails, which is what F1 would have needed to be
  caught.

### Production defects (not fixed)

- **P1. PCN874 header totals leave out most record types.**
  [`pcn.helper.ts:37`](../../packages/server/src/modules/reports/helpers/pcn.helper.ts#L37) sums
  only S1, L1, L2, T and K records; every other type falls to "not implemented yet"
  ([`pcn.helper.ts:88`](../../packages/server/src/modules/reports/helpers/pcn.helper.ts#L88)). A
  month with an identified zero-rated sale (S2), an export (Y), a Palestinian-customer sale (I), a
  self-invoice (M) or an import (R, P, H, C) gets a header that under-reports turnover or input VAT
  and disagrees with its own detail lines. S2 is reached without any override: it is what a customer
  with a VAT number and zero VAT is classified as. The gap is locked in by
  [`pcn.helper.test.ts:652`](../../packages/server/src/modules/reports/helpers/__tests__/pcn.helper.test.ts#L652)
  ("locks the current header definition of every total"),
  [`vat-report-summary.resolver.test.ts:301`](../../packages/server/src/modules/reports/resolvers/__tests__/vat-report-summary.resolver.test.ts#L301)
  and four snapshots in
  [`pcn.helper.test.ts.snap`](../../packages/server/src/modules/reports/helpers/__tests__/__snapshots__/pcn.helper.test.ts.snap).
  The skipped blocks at
  [`pcn.helper.test.ts:536`](../../packages/server/src/modules/reports/helpers/__tests__/pcn.helper.test.ts#L536)
  expect an I record's amount in zero/exempt and its VAT in taxable sales, which is incoherent.
  _Question for the accountant before fixing:_ which PCN874 header field does each record type feed:
  S2, Y, I, M (sales side) and R, P, H, C (inputs side)?
- **P2. Cost basis of a sale between a split and the bank's booking of it.**
  [`security-cost-basis.helper.ts`](../../packages/server/src/modules/foreign-securities/helpers/security-cost-basis.helper.ts).
  Reproduced: buy 10 units for 1,000 USD; a 2-for-1 split takes effect; sell 5 post-split units two
  days before the bank books the +10 units. `calculateFifoCostBasis` costs the sale at 500 (five
  pre-split units) instead of 250, with no review note, and `calculateFifoHolding` carries the
  remaining 15 units at 500 instead of 750 (it reads the credit of 10 on a holding of 5 as a 3-for-1
  split). Total cost is conserved, but the capital gain is understated now and overstated later.
  With a buy in between instead of a sale, 10 units are left at unknown cost, which fails loudly,
  while the valuation side treats the same history as a confirmed split
  ([`security-market-prices.integration.test.ts:720`](../../packages/server/src/modules/foreign-securities/providers/__tests__/security-market-prices.integration.test.ts#L720)).
  No test covers either; the place for them is the splits block at
  [`security-cost-basis.helper.test.ts:816`](../../packages/server/src/modules/foreign-securities/helpers/__tests__/security-cost-basis.helper.test.ts#L816).

### Questions for the accountant

#### Ledger

- **A28. Vacation reserve schedule.**
  [`vacation-reserve.helper.test.ts:106`](../../packages/server/src/modules/ledger/helpers/__tests__/vacation-reserve.helper.test.ts#L106).
  Entitlement of 12 days a year in years 1-5, 17 in years 6-8, 23 from year 9, accumulated without
  limit, valued at (base + global hours) / 21.67 with no employer costs
  ([`vacation-reserve.helper.ts:28`](../../packages/server/src/modules/ledger/helpers/vacation-reserve.helper.ts#L28)).
  _Question:_ is 12 / 17 / 23 our contractual entitlement (the statutory schedule differs), should
  accrued days be capped, and should the provision include employer costs?
- **A29. Rate difference on a foreign supplier invoice.**
  [`common-ledger-generation.resolver.test.ts:336`](../../packages/server/src/modules/ledger/resolvers/ledger-generation/__tests__/common-ledger-generation.resolver.test.ts#L336).
  The difference between the invoice-date rate and the payment-date rate is debited to the expense
  account of the charge itself. Income charges post it to an exchange-rate account. _Question:_
  should it go to exchange-rate differences (financing) for expenses too?
- **A30. Purchase-price refund a year after an acquisition.**
  [`acquisition-cost-refund.integration.test.ts:363`](../../packages/server/src/modules/ledger/__tests__/acquisition-cost-refund.integration.test.ts#L363),
  [`depreciation-refund-exchange-ledger.helper.test.ts:137`](../../packages/server/src/modules/ledger/helpers/__tests__/depreciation-refund-exchange-ledger.helper.test.ts#L137).
  A 100,000 USD refund reduces asset cost at the historical rate (370,000) while the cash came in at
  365,000, the gap booked as an exchange loss; depreciation already taken on the refunded part
  (18,718) is reversed as income in the refund year. _Question:_ reduce cost at the original rate
  with the gap as exchange loss, or by the shekels received? Is prior-year excess depreciation
  corrected in the refund year or by restating the earlier year?
- **A31. Amortisation rates of acquired intangibles.**
  [`depreciation-disposal-ledger.helper.test.ts:305`](../../packages/server/src/modules/ledger/helpers/__tests__/depreciation-disposal-ledger.helper.test.ts#L305),
  [`depreciation-report.helper.test.ts:25`](../../packages/server/src/modules/reports/helpers/__tests__/depreciation-report.helper.test.ts#L25).
  Purchased software 33%, customer relationships 12.5%, goodwill 10%, trademarks 0%. _Question:_ are
  12.5% for acquired customer relationships and no amortisation for trademarks the rates we claim
  for tax?
- **A32. Securities trade that straddles year end.**
  [`foreign-securities-ledger-generation.resolver.test.ts:729`](../../packages/server/src/modules/ledger/resolvers/ledger-generation/__tests__/foreign-securities-ledger-generation.resolver.test.ts#L729).
  Executed 30/12/2024, debited 2/1/2025: booked on the trade date at the debit-date rate.
  _Question:_ should the 2024 entry use the 30/12 (or 31/12) rate?
- **A33. Exchange difference on a sale after a year-end revaluation.**
  [`foreign-securities-ledger-generation.resolver.test.ts:679`](../../packages/server/src/modules/ledger/resolvers/ledger-generation/__tests__/foreign-securities-ledger-generation.resolver.test.ts#L679).
  Always measured from the purchase rate; the earlier revaluation unwinds only at the next year-end.
  _Question:_ is that acceptable?
- **A34. Israeli and foreign withholding on bonds in one account.**
  [`foreign-securities-ledger-generation.resolver.test.ts:1971`](../../packages/server/src/modules/ledger/resolvers/ledger-generation/__tests__/foreign-securities-ledger-generation.resolver.test.ts#L1971).
  _Question:_ should Israeli tax withheld at source on a foreign bond be kept apart from tax
  withheld abroad (advance versus limited foreign tax credit)?
- **A35. "הטבה חלוקת מניות" paid as "דיבידנד בעין".**
  [`foreign-securities-ledger-generation.resolver.test.ts:2736`](../../packages/server/src/modules/ledger/resolvers/ledger-generation/__tests__/foreign-securities-ledger-generation.resolver.test.ts#L2736).
  Booked as dividend income at units × price, which becomes the cost of the new units. _Question:_
  is it always taxable dividend income at market value, or can it be bonus shares with no income?
  What is the full entry, including tax withheld?
- **A36. Units cancelled or expired with no cash.**
  [`foreign-securities-ledger-generation.resolver.test.ts:2552`](../../packages/server/src/modules/ledger/resolvers/ledger-generation/__tests__/foreign-securities-ledger-generation.resolver.test.ts#L2552),
  [`security-execution-charges.integration.test.ts:398`](../../packages/server/src/modules/foreign-securities/providers/__tests__/security-execution-charges.integration.test.ts#L398).
  Written off at FIFO cost to "foreign securities fees", converted at the removal value-date rate.
  _Question:_ is this a capital loss (section 92) or an ordinary expense, and at which exchange
  rate?
- **A37. Real loss on a foreign bond when the rate fell.**
  [`foreign-securities-ledger-generation.resolver.test.ts:2229`](../../packages/server/src/modules/ledger/resolvers/ledger-generation/__tests__/foreign-securities-ledger-generation.resolver.test.ts#L2229),
  [`security-disposal.helper.test.ts:283`](../../packages/server/src/modules/foreign-securities/helpers/__tests__/security-disposal.helper.test.ts#L283).
  _Question:_ for a company, is the real loss the nominal loss adjusted by the rate change, as the
  bank reports?
- **A38. Deferred tax asset on a loss.**
  [`tax-expenses-ledger-generation.resolver.test.ts:118`](../../packages/server/src/modules/ledger/resolvers/ledger-generation/financial-ledger-generation/__tests__/tax-expenses-ledger-generation.resolver.test.ts#L118),
  [`tax.helper.test.ts:239`](../../packages/server/src/modules/reports/helpers/__tests__/tax.helper.test.ts#L239).
  Booked automatically and in full, and not remeasured when the rate changes. _Question:_ should it
  be recognised only when future taxable profit is probable, and remeasured on a rate change?
- **A39. Expense recognised from a receipt alone.**
  [`ledger-scenario-a.integration.test.ts:101`](../../packages/server/src/modules/ledger/__tests__/ledger-scenario-a.integration.test.ts#L101).
  _Question:_ is a receipt without a tax invoice enough to recognise an expense from a licensed
  dealer, with no input VAT?
- **A40. Bi-monthly VAT.**
  [`monthly-vat-ledger-generation.resolver.test.ts:124`](../../packages/server/src/modules/ledger/resolvers/ledger-generation/__tests__/monthly-vat-ledger-generation.resolver.test.ts#L124).
  A VAT payment covering two months is treated as an error. _Question:_ does any of our businesses
  report VAT bi-monthly?

#### Reports

- **A41. Loss offset across tax rates.**
  [`tax.helper.test.ts:216`](../../packages/server/src/modules/reports/helpers/__tests__/tax.helper.test.ts#L216).
  Preferred-rate profit of 500,000 with a regular-rate (sort code 991) loss of 100,000 gives tax of
  37,000 and nothing carried forward. Marked "to confirm" at
  [`tax.helper.ts:286`](../../packages/server/src/modules/reports/helpers/tax.helper.ts#L286).
  _Question:_ may a regular-rate (possibly capital) loss reduce tax on preferred-rate income in the
  same year, and the reverse, and at which rate is the offset valued?
- **A42. 6111 lines for securities revaluation and R&D.**
  [`shaam6111-computation.helper.test.ts:297`](../../packages/server/src/modules/reports/helpers/__tests__/shaam6111-computation.helper.test.ts#L297).
  Unrealised gains and losses on marketable securities and the section 20A spread go on lines
  190/200. _Question:_ which tax-adjustment lines should carry them (the form has 135/180 for
  securities)?
- **A43. 6111 line 510.**
  [`shaam6111-computation.helper.test.ts:387`](../../packages/server/src/modules/reports/helpers/__tests__/shaam6111-computation.helper.test.ts#L387).
  A company with a preferred rate reports its whole taxable income there. _Question:_ the whole
  income, or only the preferred part?
- **A44. Tax adjustments that are not made.**
  [`shaam6111-computation.helper.test.ts:60`](../../packages/server/src/modules/reports/helpers/__tests__/shaam6111-computation.helper.test.ts#L60).
  Nothing on lines 120/130 (book versus tax depreciation), 140 (doubtful debts) or 170 (capital gain
  or loss on fixed assets). _Question:_ must these be adjusted automatically?
- **A45. Sold assets on form 1342.**
  [`depreciation-form-1342.helper.test.ts:546`](../../packages/server/src/modules/reports/helpers/__tests__/depreciation-form-1342.helper.test.ts#L546)
  (marked "pending a decision" in the test). Column 8 goes negative. _Question:_ how should a sold
  or partly sold asset appear in columns 3, 8 and 9?
- **A46. Non-depreciable assets left out of the schedule.**
  [`depreciation-report.resolver.test.ts:218`](../../packages/server/src/modules/reports/resolvers/__tests__/depreciation-report.resolver.test.ts#L218).
  _Question:_ should 0% assets appear so the schedule reconciles to the fixed-asset balance?

#### Foreign securities

- **A47. Index for the inflationary amount.**
  [`security-disposal.helper.test.ts:442`](../../packages/server/src/modules/foreign-securities/helpers/__tests__/security-disposal.helper.test.ts#L442),
  [`security-capital-gain.helper.test.ts:159`](../../packages/server/src/modules/foreign-securities/helpers/__tests__/security-capital-gain.helper.test.ts#L159).
  CPI is used, so the exchange-rate gain beyond CPI is taxable real gain. _Question:_ for an Israeli
  company selling a foreign-currency traded security, is the index the CPI, or may or must the
  exchange-rate change be used? Is it the known index or the index of the month of the transaction?
- **A48. Commissions outside the gain.**
  [`security-disposal.helper.test.ts:494`](../../packages/server/src/modules/foreign-securities/helpers/__tests__/security-disposal.helper.test.ts#L494).
  Expensed as fees when paid; the code says the accountant confirmed this. _Question:_ confirmation
  for the semi-annual report and the capital-gain schedule.
- **A49. FIFO per bank account.**
  [`security-cost-basis.helper.test.ts:695`](../../packages/server/src/modules/foreign-securities/helpers/__tests__/security-cost-basis.helper.test.ts#L695).
  _Question:_ when the same security is held in two accounts, is FIFO per account or across all of
  the company's holdings?
- **A50. Same-day buy and sell.**
  [`security-cost-basis.helper.test.ts:600`](../../packages/server/src/modules/foreign-securities/helpers/__tests__/security-cost-basis.helper.test.ts#L600).
  _Question:_ does a same-day sale consume the oldest lot or the same-day purchase? Is netting a
  bank's same-day reversal to nothing acceptable?
- **A51. Series exchange, tender offer, consolidation.**
  [`security-series-exchange.helper.test.ts:237`](../../packages/server/src/modules/foreign-securities/helpers/__tests__/security-series-exchange.helper.test.ts#L237).
  A no-cash swap is not a disposal; cost and date carry over. _Question:_ non-taxable with
  continuity, or a sale at market value and a new purchase?
- **A52. Splits and bonus shares.**
  [`security-cost-basis.helper.test.ts:878`](../../packages/server/src/modules/foreign-securities/helpers/__tests__/security-cost-basis.helper.test.ts#L878).
  Cost spread over the new units, dates kept; only whole-multiple ratios recognised. _Question:_
  confirmation, and any exception for bonus shares taxed as a dividend?
- **A53. Local versus foreign security.**
  [`security-locality.helper.test.ts`](../../packages/server/src/modules/foreign-securities/helpers/__tests__/security-locality.helper.test.ts).
  Decided by issuer country or ISIN prefix. _Question:_ for the inter-company dividend exemption and
  foreign tax credit, is it the issuer's residence or the listing? Dual-listed companies and Israeli
  funds tracking foreign assets?
- **A54. Period by trade date.**
  [`foreign-securities.integration.test.ts:774`](../../packages/server/src/modules/foreign-securities/providers/__tests__/foreign-securities.integration.test.ts#L774).
  _Question:_ for the semi-annual report and year-end cut-off, trade date or settlement date?
- **A55. Year-end fair value.**
  [`security-year-end-prices.resolver.test.ts:131`](../../packages/server/src/modules/foreign-securities/resolvers/__tests__/security-year-end-prices.resolver.test.ts#L131).
  Only marketable holdings are revalued; a bank price up to 14 days old is accepted. _Question:_ is
  that the intended policy, and is a 14-day-old price acceptable?

#### Form 973 (module tests)

- **A56. Production income of a technological enterprise.**
  [`part-f.test.ts:73`](../../packages/server/src/modules/report-973/domain/__tests__/part-f.test.ts#L73).
  Goes to row 36 under the corporate-tax column; a 7.5% or 16% amount there raises a mismatch.
  _Question:_ is it taxed at the preferred-enterprise rate (7.5% / 16%) or at regular company tax?
- **A57. Competitiveness for a technological enterprise.**
  [`part-a.test.ts:313`](../../packages/server/src/modules/report-973/domain/__tests__/part-a.test.ts#L313).
  Not judged, and field 5 prints unchecked. _Question:_ must it meet and report the competitiveness
  condition?
- **A58. Growth base year.**
  [`part-b.test.ts:180`](../../packages/server/src/modules/report-973/domain/__tests__/part-b.test.ts#L180),
  [`eligibility.test.ts:130`](../../packages/server/src/modules/report-973/domain/__tests__/eligibility.test.ts#L130).
  Each of the three years is compared with the same year four years back (8, 10, 12, 14 gives 50%
  and passes; year over year it gives 20.6% and fails). _Question:_ which reading of "25% average
  growth over three years" applies? When the enterprise started three years ago, is the first year
  averaged in as 0%
  ([`part-b.test.ts:211`](../../packages/server/src/modules/report-973/domain/__tests__/part-b.test.ts#L211))?
- **A59. R&D abroad in the nexus formula.**
  [`part-d.test.ts:205`](../../packages/server/src/modules/report-973/domain/__tests__/part-d.test.ts#L205).
  _Question:_ does the company's own R&D abroad count as qualifying, and do payments to unrelated
  foreign subcontractors count in full?
- **A60. Smaller points.** R&D ratio as average over average
  ([`part-b.test.ts:151`](../../packages/server/src/modules/report-973/domain/__tests__/part-b.test.ts#L151));
  a negative amount accepted in a Part F row
  ([`part-f.test.ts:358`](../../packages/server/src/modules/report-973/domain/__tests__/part-f.test.ts#L358));
  a loaned employee at the full payment
  ([`part-d.test.ts:354`](../../packages/server/src/modules/report-973/domain/__tests__/part-d.test.ts#L354)).

#### Form 1214 (module tests)

- **A61. Yearly "withholding annual ID" printed as the withholding file number.**
  [`report-1214-input.helper.test.ts:293`](../../packages/server/src/modules/report-1214/helpers/__tests__/report-1214-input.helper.test.ts#L293)
  (production
  [`report-1214-input.helper.ts:272`](../../packages/server/src/modules/report-1214/helpers/report-1214-input.helper.ts#L272)).
  The annual-audit module says of the same ID that "no form uses it; it is a payment reference"
  ([`setup-checks.helper.ts:420`](../../packages/server/src/modules/annual-audit/helpers/setup-checks.helper.ts#L420)).
  One of the two is wrong. _Question:_ on form 1214, is תיק ניכויים always the permanent deductions
  file number? Is there any yearly number on the payment vouchers that should be printed instead?
- **A62. Company type when no benefits are claimed.**
  [`report-1214-input.helper.test.ts:884`](../../packages/server/src/modules/report-1214/helpers/__tests__/report-1214-input.helper.test.ts#L884).
  _Question:_ with field 849 answered "no", is code 018 still 2, or 4?
- **A63. Codes 102 and 018 for legacy regimes.**
  [`report-1214-regime-defaults.helper.test.ts:238`](../../packages/server/src/modules/report-1214/helpers/__tests__/report-1214-regime-defaults.helper.test.ts#L238).
  _Question:_ which value goes in 102 for an approved (not benefited) enterprise, is it 2 in the
  election year, and is 018 = 5/6 decided by the last year of the benefit period?
- **A64. תיק מע"מ always equals the company number.**
  [`report-1214-input.helper.test.ts:165`](../../packages/server/src/modules/report-1214/helpers/__tests__/report-1214-input.helper.test.ts#L165).
  _Question:_ what is written for a company with no VAT file or in a VAT union?

### Open: incoherent test data

- **O23.**
  [`pcn.helper.test.ts:66`](../../packages/server/src/modules/reports/helpers/__tests__/pcn.helper.test.ts#L66):
  the default mock has VAT 0 on a 1,170 / 170 document, so snapshots show S records and a header
  with no VAT.
- **O24.**
  [`pcn.helper.test.ts:276`](../../packages/server/src/modules/reports/helpers/__tests__/pcn.helper.test.ts#L276),
  [`pcn.helper.test.ts:360`](../../packages/server/src/modules/reports/helpers/__tests__/pcn.helper.test.ts#L360):
  titles that do not match the data (a "VAT number exists" case with none; a "foreign business" case
  that uses the Palestinian-customer type).
- **O25.**
  [`pcn.helper.test.ts.snap`](../../packages/server/src/modules/reports/helpers/__tests__/__snapshots__/pcn.helper.test.ts.snap):
  fixtures dated 2024-01-15 carry 18% VAT; the rate then was 17%.
- **O26.**
  [`pcn.helper.test.ts:1409`](../../packages/server/src/modules/reports/helpers/__tests__/pcn.helper.test.ts#L1409):
  document 6,000, VAT 1,810.54 and before-VAT 5,084.74 do not add up.
- **O27.**
  [`depreciation-report-data.helper.test.ts:44`](../../packages/server/src/modules/reports/helpers/__tests__/depreciation-report-data.helper.test.ts#L44):
  total 240,373.4 against parts that sum to 240,373.0.
- **O28.**
  [`depreciation-form-1342.helper.test.ts:139`](../../packages/server/src/modules/reports/helpers/__tests__/depreciation-form-1342.helper.test.ts#L139):
  hand-written rows that the depreciation engine would not produce.
- **O29.**
  [`shaam6111.helper.test.ts:48`](../../packages/server/src/modules/reports/helpers/__tests__/shaam6111.helper.test.ts#L48):
  current tax 400 on taxable income of 1,900.
- **O30.**
  [`bank-deposit-ledger-generation.resolver.test.ts:75`](../../packages/server/src/modules/ledger/resolvers/ledger-generation/__tests__/bank-deposit-ledger-generation.resolver.test.ts#L75):
  withholding of 13.5% on interest, which matches no real rate.
- **O31.**
  [`ledger-scenario-b.integration.test.ts:362`](../../packages/server/src/modules/ledger/__tests__/ledger-scenario-b.integration.test.ts#L362):
  the "within tolerance" test multiplies fixture constants and checks nothing the ledger produced.
- **O32.**
  [`form.test.ts:222`](../../packages/server/src/modules/report-973/domain/__tests__/form.test.ts#L222):
  the override targets the 7.5% column for an enterprise outside area A.
- **O33.**
  [`eligibility.test.ts:240`](../../packages/server/src/modules/report-973/domain/__tests__/eligibility.test.ts#L240)
  and
  [`part-f.test.ts:500`](../../packages/server/src/modules/report-973/domain/__tests__/part-f.test.ts#L500):
  comment and title that do not match the data.
- **O34.**
  [`report-1214-profile.helper.test.ts:331`](../../packages/server/src/modules/report-1214/helpers/__tests__/report-1214-profile.helper.test.ts#L331):
  the title says the code does not allow zero; code 072 does.
- **O35.**
  [`security-market-prices.integration.test.ts:734`](../../packages/server/src/modules/foreign-securities/providers/__tests__/security-market-prices.integration.test.ts#L734):
  pins 12 × 104 = 1,248 for the day between a split and its booking; the true value is 1,144
  (flagged "unconfirmed" in the test). Same root as P2.
- **O36.** Buy executions have a positive net value in
  [`match-security-executions.helper.test.ts:45`](../../packages/server/src/modules/foreign-securities/helpers/__tests__/match-security-executions.helper.test.ts#L45)
  and a negative one in the cost-basis fixtures.

### Gaps

- **G6.** Ledger: no test of partially deductible input VAT, and none that crosses the 17% to 18%
  change.
  [`common-charge-ledger.helper.test.ts`](../../packages/server/src/modules/ledger/helpers/__tests__/common-charge-ledger.helper.test.ts)
- **G7.** Foreign securities: the only end-to-end capital-gain test has one lot and a gain; no
  multi-lot case with different purchase rates and no loss.
  [`security-capital-gain.helper.test.ts:159`](../../packages/server/src/modules/foreign-securities/helpers/__tests__/security-capital-gain.helper.test.ts#L159)
- **G8.** Form 1214: every test that maps tax data to a code uses a synthetic source table, so no
  real mapping of taxable income, tax, advances or losses is asserted.
  [`report-1214-amounts.helper.test.ts`](../../packages/server/src/modules/report-1214/helpers/__tests__/report-1214-amounts.helper.test.ts)

### Read depth

Files with no accounting content were confirmed as such from their test titles and a keyword search,
not read line by line: nine `reports` files (dynamic-report comments, approvals, locking, snapshots,
company identity) and nine `ledger` files (lock providers, record queries, four resolver plumbing
tests).
