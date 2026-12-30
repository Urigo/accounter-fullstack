import { gql } from 'graphql-modules';

// The `@requiresAnyRole` role lists below must match REPORT_1344_ROLES (helpers/owner.helper.ts),
// which the resolvers also use to gate the caller's role in the requested business.
export default gql`
  extend type Query {
    " Form 1344 (הפסדים מועברים), the statement of tax losses carried forward that a company attaches to its annual return (form 1214): per kind of loss, the losses of earlier years, of the year, offset this year, and carried to the next year. The year's losses come from the tax report; what a person typed on the form replaces them. Reads the whole ledger up to the year, so it is slow "
    report1344(
      " The company to report for; the request's active business when omitted "
      ownerId: UUID
      " Tax year, 2000 or later and not after the current year "
      year: Int!
    ): Report1344! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Type amounts on form 1344 (losses carried forward) of a tax year, or clear them so that the form shows the computed ones again. Only the cells given are changed. A locked ledger does not stop it: forms are filled in after the ledger is locked. Returns the form, computed again "
    updateReport1344(
      " Must be the active business; the active business when omitted "
      ownerId: UUID
      " Tax year, 2000 or later and not after the current year "
      year: Int!
      " The cells and the text to save "
      input: Report1344Input!
    ): Report1344! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " The kinds of loss of form 1344, one per column of the form "
  enum Report1344Column {
    " Business loss; goes to form 1214 field 086 "
    BUSINESS
    " Capital losses, but not those on traded securities made until 31.12.2005; field 225 "
    CAPITAL
    " Capital losses on traded securities made until 31.12.2005; field 160 "
    SECURITIES_UNTIL_2005
    " Real loss on securities under the inflationary adjustments law, 1985; field 096 "
    REAL_SECURITIES
    " Loss on renting out a building; field 126 "
    BUILDING_RENTAL
    " Loss of a technology enterprise; field 164 "
    TECHNOLOGY_ENTERPRISE
    " Another loss whose offset is restricted, which the form asks to specify; field 065 "
    OTHER
  }

  " The rows of form 1344 a person can type. Rows 3 (total) and 5 (carried to the next year) are always computed "
  enum Report1344Row {
    " Row 1: losses carried from earlier years "
    OPENING
    " Row 2: losses of the tax year "
    CURRENT_YEAR
    " Row 4: losses offset in the tax year in the tax adjustment report "
    UTILIZED
  }

  " Where the amount of a form 1344 cell came from "
  enum Report1344CellSource {
    " From the tax report "
    COMPUTED
    " Typed by a person "
    MANUAL
    " Nothing computed and nothing typed: the cell is empty "
    EMPTY
  }

  " Which form of last year a suggested amount of form 1344 is from "
  enum Report1344SuggestionSource {
    " Row 5 of last year's form 1344, when row 1 was typed there and its column has no error "
    FORM_1344
    " The field typed on last year's form 1214, when its form 1344 cannot be relied on "
    FORM_1214
  }

  " How serious an issue of form 1344 is "
  enum Report1344IssueSeverity {
    " The form should not be filed until it is resolved "
    ERROR
    " Should be reviewed before filing "
    WARNING
    " For information only "
    INFO
  }

  " Form 1344 of a company and tax year, in whole shekels "
  type Report1344 {
    " The owner and the tax year "
    id: ID!
    " The company "
    ownerId: UUID!
    " The tax year "
    year: Int!
    " Whether the form has to be filed: one of its columns has a loss, of the year or of earlier years "
    required: Boolean!
    " The company name printed on the form "
    companyName: String
    " The tax file number (מספר תיק) "
    fileNumber: String
    " What the loss in the column OTHER is, as the form asks to specify; null when not entered "
    otherLossDetails: String
    " All seven columns, in the order of the form "
    columns: [Report1344ColumnAmounts!]!
    " What to check before the form is filed "
    issues: [Report1344Issue!]!
  }

  " One column of form 1344: a kind of loss, from what was carried in to what is carried on. Losses are positive amounts "
  type Report1344ColumnAmounts {
    id: ID!
    " The kind of loss "
    column: Report1344Column!
    " The field of form 1214 the loss carried to the next year is copied to "
    field1214: String!
    " Row 1: losses carried from earlier years. Never computed: a person types it "
    opening: Report1344Cell!
    " Row 2: losses of the tax year "
    currentYear: Report1344Cell!
    " Row 3: losses that can be offset, row 1 + row 2; null when both are empty "
    total: Float
    " Row 4: losses offset in the tax year. In a year with a profit it is a proposal to confirm "
    utilized: Report1344Cell!
    " Row 5: losses carried to the next year, row 3 - row 4; null when the column is empty, or when row 4 is more than row 3. Fills the field of form 1214, unless one is typed there, once row 1 is typed (0 when there are no earlier losses) and the column has no error "
    carriedForward: Float
  }

  " A cell of form 1344 that a person can type "
  type Report1344Cell {
    id: ID!
    " What the form shows; null for an empty cell "
    amount: Float
    " What the tax report says, also when a typed amount replaces it; null when it says nothing "
    computedAmount: Float
    " For row 1: what last year carried forward. Not on the form until it is typed "
    suggestedAmount: Float
    " Which form of last year the suggested amount is from; null when there is none "
    suggestedFrom: Report1344SuggestionSource
    " Whether the amount is computed or typed "
    source: Report1344CellSource!
  }

  " Something to check before form 1344 is filed "
  type Report1344Issue {
    id: ID!
    " A stable identifier of the kind of issue "
    code: String!
    " How serious it is "
    severity: Report1344IssueSeverity!
    " What is wrong, in a sentence "
    message: String!
    " The column it is about; null when it is about the whole form "
    column: Report1344Column
  }

  " What to save on form 1344. What is left out stays as it is "
  input Report1344Input {
    " The cells to change, each at most once "
    cells: [Report1344CellInput!]
    " What the loss in the column OTHER is, up to 200 characters; null or empty clears it "
    otherLossDetails: String
  }

  " One cell of form 1344 to type or to clear "
  input Report1344CellInput {
    " The kind of loss "
    column: Report1344Column!
    " The row "
    row: Report1344Row!
    " The loss as a positive amount, rounded to whole shekels; null clears the typed amount "
    amount: Float
  }
`;
