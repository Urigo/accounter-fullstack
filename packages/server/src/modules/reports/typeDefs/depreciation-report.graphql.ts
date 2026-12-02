import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    depreciationReport(filters: DepreciationReportFilter): DepreciationReportResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
    " the depreciation report as Tax Authority form 1342 (יא), in an Excel workbook "
    depreciationReportXlsx(filters: DepreciationReportFilter!): DepreciationReportXlsxFile!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " an Excel (.xlsx) file of the depreciation report "
  type DepreciationReportXlsxFile {
    id: ID!
    " suggested file name, 1342_depreciation_<year>.xlsx "
    fileName: String!
    " the file's MIME type "
    mimeType: String!
    " the file, as base64 "
    encodedContent: String!
  }

  " input variables for depreciationReport "
  input DepreciationReportFilter {
    year: Int!
    financialEntityId: UUID
  }

  " depreciation report result; assets in categories that are not depreciated (0%) are left out "
  type DepreciationReportResult {
    id: ID!
    categories: [DepreciationReportCategory!]!
    summary: DepreciationReportSummaryRecord!
    year: Int!
    " the report laid out as Tax Authority form 1342 (יא), the one model its print view and XLSX export render from "
    form1342: DepreciationForm1342!
  }

  " form 1342 (יא): assets that depreciation can be claimed for, and the depreciation claimed, laid out as the official form; amounts are whole shekels "
  type DepreciationForm1342 {
    " the form's fixed Hebrew texts "
    texts: DepreciationForm1342Texts!
    " columns 1 to 11, in order "
    columns: [DepreciationForm1342Column!]!
    " the header box "
    header: DepreciationForm1342Header!
    " per category: a heading row, its asset rows and its total row; then the grand total row "
    rows: [DepreciationForm1342Row!]!
    " the total depreciation box (texts.totalDepreciationLabel): the grand total of column 7 "
    totalYearDepreciation: Int!
    " instructions, notes key, representative and generation stamp "
    footer: DepreciationForm1342Footer!
  }

  " the fixed Hebrew texts of form 1342 "
  type DepreciationForm1342Texts {
    " טופס 1342 (יא) "
    formNumber: String!
    " פקודת מס הכנסה "
    ordinance: String!
    " תקנות מס הכנסה (פחת) "
    regulations: String!
    " the long title under the regulations line "
    subtitle: String!
    " משרד פקיד השומה: (with the trailing colon, as the template has it) "
    assessingOfficeLabel: String!
    " מספר תיק: (with the trailing colon) "
    taxFileNumberLabel: String!
    " שם: (with the trailing colon) "
    nameLabel: String!
    " שנת המס: (with the trailing colon) "
    taxYearLabel: String!
    " the headings above groups of columns, in column order "
    groupHeadings: [DepreciationForm1342GroupHeading!]!
    " the label of the total depreciation box "
    totalDepreciationLabel: String!
    " the label of the representative line (שם המייצג לזיהוי בלבד:), for printing a blank line when there is no representative "
    representativeLabel: String!
  }

  " a heading above a range of columns "
  type DepreciationForm1342GroupHeading {
    label: String!
    " the first column it spans, from 1 "
    firstColumn: Int!
    " the last column it spans, inclusive "
    lastColumn: Int!
  }

  " a numbered column of form 1342 "
  type DepreciationForm1342Column {
    " 1 to 11 "
    number: Int!
    " the column heading, without the formula hint "
    label: String!
    " the formula under the heading, e.g. '(טור 2+3)'; null when the column has none "
    formulaHint: String
    " column 1 only: its three sub-columns (description, purchase date, activation date); null otherwise "
    subColumns: [DepreciationForm1342SubColumn!]
  }

  " a sub-column of column 1 "
  type DepreciationForm1342SubColumn {
    " the row field it shows "
    key: DepreciationForm1342SubColumnKey!
    label: String!
  }

  " the row field a sub-column of column 1 shows "
  enum DepreciationForm1342SubColumnKey {
    " DepreciationForm1342Row.description "
    DESCRIPTION
    " DepreciationForm1342Row.purchaseDate "
    PURCHASE_DATE
    " DepreciationForm1342Row.activationDate "
    ACTIVATION_DATE
  }

  " the header box of form 1342 "
  type DepreciationForm1342Header {
    " מספר תיק: the business's government ID "
    taxFileNumber: String
    " שם: the business's Hebrew name, or its name when it has none "
    name: String!
    " שנת המס "
    taxYear: Int!
    " משרד פקיד השומה "
    assessingOffice: String
  }

  " the kind of a form 1342 row "
  enum DepreciationForm1342RowKind {
    " a category heading: label and statutory rate only "
    CATEGORY_HEADER
    " one asset "
    ASSET
    " a category's total "
    CATEGORY_TOTAL
    " the total of all categories "
    GRAND_TOTAL
  }

  " a row of the form 1342 table; amounts are whole shekels, rates are percent (33 is 33%) "
  type DepreciationForm1342Row {
    " unique to the row within the report's business and year "
    id: ID!
    kind: DepreciationForm1342RowKind!
    " column 1 text of a heading or total row; null on asset rows "
    label: String
    " the category's number, from 1; null on the grand total row "
    categoryNumber: Int
    " column 1, asset rows: the asset's description "
    description: String
    " column 1, asset rows: date of purchase or change "
    purchaseDate: TimelessDate
    " column 1, asset rows: activation date "
    activationDate: TimelessDate
    " column 2, original cost; null when 0 (bought during the year) "
    originalCost: Int
    " column 3, the year's changes: column 4 minus column 2; null when 0 "
    yearChanges: Int
    " column 4, total depreciable cost "
    totalDepreciableCost: Int
    " column 5, statutory rate in percent; asset and category heading rows only "
    statutoryRate: Float
    " column 6, claimed (effective) rate in percent, unrounded: column 7 / column 4 x 100; asset rows with a cost only "
    claimedRate: Float
    " column 7, depreciation claimed this year "
    yearDepreciation: Int
    " column 8, depreciation accumulated in earlier years: column 9 minus column 7 "
    pastAccumulatedDepreciation: Int
    " column 9, total depreciation "
    totalDepreciation: Int
    " column 10, depreciated cost: column 4 minus column 9 "
    netValue: Int
    " column 11, remarks (asset rows only), in this order: sale (מכ) and write-off (גר) notes by date; then the cost refund note (מ), whose amount is the cost on the books before the year's refunds were offset, i.e. column 4 plus the cost the year's refunds removed (the year's sales and write-offs stay deducted); then the reason, with no code, for a claimed rate that differs from the statutory one "
    notes: [DepreciationForm1342Note!]!
  }

  " a remark in column 11, or an entry of the notes key "
  type DepreciationForm1342Note {
    " the notes key code (מכ, גר, מ, ...); null for a free-text reason "
    code: String
    text: String!
  }

  " the footer of form 1342 "
  type DepreciationForm1342Footer {
    " heading of the column instructions "
    instructionsHeading: String!
    " instructions for columns 1, 3, 4 and 6 "
    instructions: [DepreciationForm1342Instruction!]!
    " heading of the notes key "
    notesKeyHeading: String!
    " every notes key code, including those the system does not generate yet "
    notesKey: [DepreciationForm1342Note!]!
    representative: DepreciationForm1342Representative!
    " when the form was produced "
    generatedAt: DateTime!
    " the production date, dd/MM/yyyy in Asia/Jerusalem "
    generatedDate: String!
    " the production time, HH:mm in Asia/Jerusalem "
    generatedTime: String!
    " הופק בתאריך "
    generatedDateLabel: String!
    " בשעה "
    generatedTimeLabel: String!
    " the producing system, after the time "
    generatedBy: String!
    " the whole production line: label, date, label, time and generatedBy "
    generatedLine: String!
  }

  " an instruction for one column "
  type DepreciationForm1342Instruction {
    " the column number: 1, 3, 4 or 6 "
    column: Int!
    " the instruction's label, as the official form prefixes it: טור N "
    label: String!
    text: String!
  }

  " the business's tax representative "
  type DepreciationForm1342Representative {
    name: String
    " the CPA licence number (מ.ר.) "
    license: String
    " the full identification line; null when there is no representative name "
    line: String
  }

  " Depreciation report category group "
  type DepreciationReportCategory {
    id: ID!
    category: DepreciationCategory!
    records: [DepreciationReportRecord!]!
    summary: DepreciationReportSummaryRecord!
  }

  " Depreciation report record core fields "
  interface DepreciationCoreRecord {
    id: ID!
    originalCost: Int
    reportYearDelta: Int
    " cost removed by sales and write-offs during the report year "
    reportYearDisposedCost: Int
    " cost removed by cost refunds during the report year "
    reportYearRefundedCost: Int
    " closing cost: originalCost + reportYearDelta - reportYearDisposedCost - reportYearRefundedCost "
    totalDepreciableCosts: Int!
    reportYearClaimedDepreciation: Int!
    pastYearsAccumulatedDepreciation: Int!
    " accumulated depreciation removed with the parts sold or written off during the report year "
    reportYearDisposedDepreciation: Int
    " accumulated depreciation reversed by the report year's cost refunds: the depreciation correction, booked as ordinary income "
    reportYearDepreciationCorrection: Int
    " closing accumulated depreciation, net of disposals and depreciation corrections "
    totalDepreciation: Int!
    netValue: Int!
    " proceeds of the report year's sales "
    reportYearDisposalProceeds: Int
    " gain (positive) or loss (negative) on the report year's sales and write-offs "
    reportYearDisposalGainLoss: Int
  }

  " Depreciation report summary record "
  type DepreciationReportSummaryRecord implements DepreciationCoreRecord {
    id: ID!
    originalCost: Int
    reportYearDelta: Int
    " cost removed by sales and write-offs during the report year "
    reportYearDisposedCost: Int
    " cost removed by cost refunds during the report year "
    reportYearRefundedCost: Int
    " closing cost: originalCost + reportYearDelta - reportYearDisposedCost - reportYearRefundedCost "
    totalDepreciableCosts: Int!
    reportYearClaimedDepreciation: Int!
    pastYearsAccumulatedDepreciation: Int!
    " accumulated depreciation removed with the parts sold or written off during the report year "
    reportYearDisposedDepreciation: Int
    " accumulated depreciation reversed by the report year's cost refunds: the depreciation correction, booked as ordinary income "
    reportYearDepreciationCorrection: Int
    " closing accumulated depreciation, net of disposals and depreciation corrections "
    totalDepreciation: Int!
    netValue: Int!
    " proceeds of the report year's sales "
    reportYearDisposalProceeds: Int
    " gain (positive) or loss (negative) on the report year's sales and write-offs "
    reportYearDisposalGainLoss: Int
  }

  " Depreciation report record "
  type DepreciationReportRecord implements DepreciationCoreRecord {
    id: ID!
    chargeId: UUID!
    description: String
    purchaseDate: TimelessDate!
    activationDate: TimelessDate
    originalCost: Int
    reportYearDelta: Int
    reportYearDisposedCost: Int
    reportYearRefundedCost: Int
    totalDepreciableCosts: Int!
    statutoryDepreciationRate: Float!
    claimedDepreciationRate: Float
    reportYearClaimedDepreciation: Int!
    pastYearsAccumulatedDepreciation: Int!
    reportYearDisposedDepreciation: Int
    reportYearDepreciationCorrection: Int
    totalDepreciation: Int!
    netValue: Int!
    reportYearDisposalProceeds: Int
    reportYearDisposalGainLoss: Int
    " date of the sale or write-off that removed the last of the asset's cost, if it is fully disposed of "
    disposalDate: TimelessDate
    " the asset's sales and write-offs during the report year "
    disposals: [DepreciationDisposal!]!
    " the asset's cost refunds during the report year "
    costRefunds: [DepreciationDisposal!]!
  }
`;
