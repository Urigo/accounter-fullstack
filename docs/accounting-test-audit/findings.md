# Accounting audit of the server tests

A review of every test file in `packages/server`, read as an Israeli accountant would: are the
accounting cases the tests encode coherent and correct? Purely functional cases (auth, plumbing,
database wiring) are out of scope.

Each finding has one of four statuses:

- **Fixed**: a definite error, corrected in this branch.
- **Accountant**: a judgement call or a rule we could not confirm. The question is phrased so that
  it can be sent to the accountant as it is.
- **Open**: incoherent or unrealistic test data that no assertion depends on. Not fixed yet.
- **Gap**: a case that matters in practice and no test covers.

Line numbers are those of the commit this document was written on; they drift as files change.

## Progress

| Batch | Scope                                                                  | Files | Status      |
| ----- | ---------------------------------------------------------------------- | ----- | ----------- |
| 1     | Cross-module and integration tests (`packages/server/src/__tests__`)   | 60    | Done        |
| 2     | `ledger`, `reports`, `foreign-securities`, `report-973`, `report-1214` | 133   | In progress |
| 3+    | The remaining modules                                                  | 300   | Not started |

## Batch 1: cross-module and integration tests

Every asserted figure was recomputed and is arithmetically correct. One fixture expectation was
wrong.

### Fixed

- **F1. Expense scenario B, debit side of the expected ledger.**
  [`expense-scenario-b.ts:185`](../../packages/server/src/__tests__/fixtures/expenses/expense-scenario-b.ts#L185)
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
- **O21.**
  [`expense-scenario-a.ts:174`](../../packages/server/src/__tests__/fixtures/expenses/expense-scenario-a.ts#L174):
  `totalDebitLocal` is a per-entity total here (500) and a whole-ledger total in scenario B (1,400).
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
