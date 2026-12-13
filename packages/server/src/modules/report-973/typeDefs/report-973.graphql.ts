import { gql } from 'graphql-modules';

// The `@requiresAnyRole` role list below must match REPORT_973_ROLES (helpers/owner.helper.ts),
// which the resolver also uses to gate the caller's role in the requested business.
export default gql`
  extend type Query {
    " Form 973 (annual notice of a technological / preferred enterprise): Parts A, E and F (rows 36 and 38) and the declaration, computed from the regimes, the books, the salaries and the owner's form 973 profile. Read-only. A year the owner's regimes do not require it for is still computed, with required = false "
    report973(
      " The company to report for; the request's active business when omitted "
      ownerId: UUID
      " Tax year, 2017 or later and not after the current year "
      year: Int!
    ): Report973! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " The parts of form 973 (the declaration is listed as a part) "
  enum Report973Part {
    A
    B
    C
    D
    E
    F
    DECLARATION
  }

  " Where a cell value came from "
  enum Report973CellSource {
    " Derived from system data (books, settings, regimes) "
    COMPUTED
    " A person replaced the computed value; the computed one is in computedNumberValue / computedTextValue "
    OVERRIDE
    " An answer a person gave in the form 973 profile "
    INPUT
  }

  " How a cell prints and what it may hold "
  enum Report973CellKind {
    TEXT
    DATE
    NUMBER
    " A percentage: 12.5 means 12.5% "
    PERCENT
    " One option, by its Hebrew label (see Report973Cell.options) "
    CHOICE
    " One box: textValue is ☑ or ☐ "
    CHECKBOX
    " Filled by hand on the printed form (signature, stamp) "
    MANUAL
  }

  " How serious an issue of form 973 is "
  enum Report973IssueSeverity {
    " The form should not be filed until it is resolved "
    ERROR
    " Should be reviewed before filing "
    WARNING
    " For information only "
    INFO
  }

  " Whether the part is computed for the owner's regimes "
  enum Report973PartStatus {
    AVAILABLE
    " The part applies (a technological enterprise) but is not computed yet "
    NOT_YET_COMPUTED
    NOT_APPLICABLE
  }

  " The form 973 regimes an owner can have active: preferred (PFE), special preferred (SPFE), preferred technological (PTE) and special preferred technological (SPTE) "
  enum Report973RegimeCode {
    PFE
    SPFE
    PTE
    SPTE
  }

  " Whether the books (the tax report's taxable income) were read "
  enum Report973BooksStatus {
    LOADED
    " The owner is not the active business, so the tax computation cannot be read "
    SKIPPED
    FAILED
  }

  " The tax-rate columns of Part F, in the order the form prints them. In a cellId the column is the lowercase name: c5, c6, c7_5, c8, c12, c16, corp (so F.r36.c7_5 is row 36 at 7.5%, F.r38.corp is row 38 at מס חברות, and F.total.c7_5 is the 7.5% column total; a total cellId only identifies the cell, a total cannot be overridden) "
  enum Report973PartFColumn {
    C5
    C6
    C7_5
    C8
    C12
    C16
    " מס חברות: the regular corporate rate "
    CORP
  }

  " A finding about form 973: a rule of the form, or a source that could not be read "
  type Report973Issue {
    id: ID!
    " Stable identifier of the rule, e.g. 973.partF.lossYear "
    ruleId: String!
    severity: Report973IssueSeverity!
    " English message for the user "
    message: String!
    " The cellId the finding is about, or the name of the input; null for a finding about the report "
    path: String
    part: Report973Part
  }

  " One cell of the form. A cell holds a number or a text, never both (the other value is null); a blank cell has neither "
  type Report973Cell {
    " Unique across reports: use cellId as the key of an override "
    id: ID!
    " The stable layout ID of the cell (e.g. E.r31.baseline, F.r36.c7_5): the key a cell override is saved under with updateReport973Profile. Part F totals (F.total.<column>) are computed and cannot be overridden "
    cellId: String!
    part: Report973Part!
    " The label as the form prints it (Hebrew) "
    label: String!
    " The form's footnote number, when the label carries one "
    footnote: Int
    kind: Report973CellKind!
    " The Hebrew labels of a CHOICE cell. On a NUMBER or PERCENT cell it lists the texts the cell may print instead of a number (Part B: row 12 may show מעל 75, row 15 may show מעל 200); an override of such a cell is a number or one of these texts "
    options: [String!]
    " The unit of a number the form does not print in its label (NIS_BILLIONS) "
    unit: String
    " What the form shows, after overrides. Dates are printed dd/mm/yyyy (an override is ISO yyyy-mm-dd) "
    numberValue: Float
    textValue: String
    source: Report973CellSource!
    " What the domain computed without the override; null when nothing is computed (an INPUT cell, or a blank) "
    computedNumberValue: Float
    computedTextValue: String
  }

  " The company details printed in the header of the form. Derived from the Part A cells after overrides (A.companyName, A.fileNumber, A.address, A.assessingOffice, A.incorporationDate), so it always matches what Part A shows "
  type Report973Header {
    id: ID!
    companyName: String
    " The tax file number (מספר תיק) "
    fileNumber: String
    address: String
    assessingOffice: String
    " dd/mm/yyyy "
    incorporationDate: String
  }

  " Whether a part of the form applies to the owner's regimes, and whether it is computed "
  type Report973PartApplicability {
    id: ID!
    part: Report973Part!
    status: Report973PartStatus!
  }

  " A row of the Part F grid (35 to 38): whether it applies, the columns the paper form has for it, and the columns this company is expected to fill. Cross out every cell of the row that is NOT in formColumns: the paper form itself has no such cell. A cell in formColumns but not in allowedColumns is open on paper but not expected for this company (its regimes and place of activity cannot produce it): print it empty. A value in such a cell is still shown, and the report's issues explain it. Every cell of formColumns is in partF.cells, blank or not. The key to override a cell is F.r<row>.<column>, with the column in lowercase: c5, c6, c7_5, c8, c12, c16 or corp (e.g. F.r36.c7_5) "
  type Report973PartFRowApplicability {
    id: ID!
    row: Int!
    status: Report973PartStatus!
    " The columns the paper form has for this row, whatever the company: row 35 has C6, C7_5 and C12; row 36 has C5, C7_5, C8, C16 and CORP; rows 37 and 38 have CORP. In the order the form prints them "
    formColumns: [Report973PartFColumn!]!
    " The columns of formColumns this company is expected to use, from its regimes and place of activity, in the order the form prints them; empty for a row the company does not file "
    allowedColumns: [Report973PartFColumn!]!
  }

  " One row of Part E, after overrides. A figure that is not known is null "
  type Report973PartERow {
    id: ID!
    " The form's row number: 31 employees in Israel, 32 employees in the group, 33 salaries in Israel, 34 salaries in the group "
    row: Int!
    " The row's Hebrew label "
    label: String!
    " The two-year average before the first benefit year (28) "
    baseline: Float
    " The tax year "
    year: Float
    " Tax year minus baseline (29) "
    changeAmount: Float
    " Change over baseline, in percent (30); null when the baseline is 0 "
    changeRate: Float
  }

  " Part E, activity scope: the cells, and the same figures by row "
  type Report973PartE {
    id: ID!
    " The year of the profile the Part E baseline in force came from: the requested year or an earlier one (the baseline is a fixed fact, inherited by later years); null when no profile up to the year has one "
    effectiveBaselineSourceYear: Int
    cells: [Report973Cell!]!
    rows: [Report973PartERow!]!
  }

  " The total of one rate column of Part F: the sum of the cells of the column after overrides. A total is computed and cannot be overridden "
  type Report973PartFTotal {
    id: ID!
    " The layout ID of the total cell, F.total.<column> (e.g. F.total.c7_5), as in partF.cells. An identifier only: it is not an override key "
    cellId: String!
    column: Report973PartFColumn!
    " The column's heading, e.g. 7.5% or מס חברות "
    label: String!
    amount: Float!
  }

  " Part F, taxable income by rate: the cells (rows 35 to 38 by column, and the totals), the column totals and the grand total "
  type Report973PartF {
    id: ID!
    " Every cell of the form matrix in print order (each row of partFRows by its formColumns, then one total per column), blank or not: a blank cell has a null value and source COMPUTED. A cell outside the matrix appears only when it holds a value "
    cells: [Report973Cell!]!
    totals: [Report973PartFTotal!]!
    " The sum of the column totals. Null when the books were not read and nothing is placed or overridden in Part F "
    grandTotal: Float
  }

  " Part F against the tax report: the form's total taxable income must equal the books' taxable income plus the sort code 991 income "
  type Report973Reconciliation {
    id: ID!
    " taxableIncomeAmount + specialTaxableIncome.amount of the tax report "
    booksTotal: Float!
    " The Part F grand total "
    formTotal: Float!
    " formTotal minus booksTotal "
    difference: Float!
    " Whether the difference is within the tolerance (1 shekel, for the whole-shekel rounding of the rows) "
    withinTolerance: Boolean!
    " True when the comparison is not enforced because the row 36 default was withheld on purpose (a loss year, a technological enterprise, an unsplit distributed enterprise) and no override fills it: no mismatch issue is raised, an INFO issue names the reason. The figures are still reported "
    skipped: Boolean!
  }

  " Annual notice of a technological / preferred enterprise (form 973) for one tax year. Amounts are in whole shekels "
  type Report973 {
    id: ID!
    " The company the report is for "
    owner: AdminBusiness!
    year: Int!
    " Whether the owner's regimes require form 973 for the year (a preferred, special preferred, preferred technological or special preferred technological enterprise in force). When false the form is still built, with an INFO issue "
    required: Boolean!
    " The active form 973 regimes of the year "
    regimeCodes: [Report973RegimeCode!]!
    " The form layout version (the template's date, e.g. 2021-10); null when the year has no supported layout (the cells are then empty and an ERROR issue says so) "
    version: String
    " Which parts apply and are computed. Stage 1 computes A, E, F rows 36 and 38 and the declaration "
    applicableParts: [Report973PartApplicability!]!
    partFRows: [Report973PartFRowApplicability!]!
    header: Report973Header!
    " Part A: identity and status (fields 2 to 7) "
    partA: [Report973Cell!]!
    partE: Report973PartE!
    partF: Report973PartF!
    " The declaration: date, name and role are filled from the profile; the signature and the stamp are put on the printed form by hand "
    declaration: [Report973Cell!]!
    " Whether the tax report's taxable income could be read; Part F has no default and no reconciliation otherwise "
    booksStatus: Report973BooksStatus!
    " Null when there is nothing to compare: no layout for the year, or the books were not read "
    reconciliation: Report973Reconciliation
    " Errors first, then warnings, then information "
    issues: [Report973Issue!]!
  }
`;
