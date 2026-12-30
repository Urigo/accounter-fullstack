import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Form 6111 (נספח 6111, the coded financial statements appendix to the annual income tax return) of a business for one tax year: profit and loss, tax adjustment and balance sheet lines by IRS code, computed from the ledger records by invoice date in local currency, with the file to upload to SHAAM and its validation issues. Profit and loss covers the tax year; the balance sheet is cumulative up to the year's end. An account reaches the report through its IRS code (its own, else the default of its sort code). Fails when the business has no VAT number "
    shaam6111(
      " the tax year, 2000 to 2100 "
      year: Int!
      " the business to report for, which must be within your read scope; the request's business when omitted "
      businessId: UUID
    ): Shaam6111Report! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Never implemented: always fails. Use shaam6111, once per year "
    shaam6111ByYear(businessId: UUID, fromYear: Int!, toYear: Int!): [Shaam6111Report!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @deprecated(reason: "Never implemented: always fails. Query shaam6111 once per year")
  }

  extend type Mutation {
    " Not implemented: the field has no resolver, so it always fails and saves nothing "
    updateShaam6111(businessId: UUID, year: Int!, content: String!): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @deprecated(reason: "Never implemented: use updateShaam6111Settings")
    " Stores what only form 6111 prints for a year (the audit opinion, amounts in thousands, the IFRS option and year, the partnership count and share) and/or the year's manual tax-adjustment amounts, audit-logged. Facts other forms share are not stored here: industry code, business type and methods are set on the admin business (updateAdminBusiness), the currency comes from the admin context, and whether IFRS applies or the company is a partner from the year's 1214 declarations (882, 876). Only the business you're working in can be written "
    updateShaam6111Settings(
      " the business; the request's business when omitted "
      businessId: UUID
      " the tax year, 2000 to 2100 "
      year: Int!
      " Fields to store for the year, merged into what it has. A null unsets a field for the year; fields left out keep the year's value, or come from earlier years (except the audit opinion) "
      header: Shaam6111HeaderInput
      " Replaces the year's manual tax-adjustment amounts; lines 100, 104 and the totals (370, 400, 500) are always computed "
      taxAdjustmentOverrides: [Shaam6111LineOverrideInput!]
    ): Boolean! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " The 6111 header fields only form 6111 prints, stored per year "
  input Shaam6111HeaderInput {
    " The year the company started applying accounting standards (4 digits); used when the year's 1214 declares that it applies them (882) "
    ifrsImplementationYear: String
    " The IFRS reporting alternative; used when the year's 1214 declares that the company applies accounting standards (882) "
    ifrsReportingOption: IFRSReportingOption
    " Number of partnerships; used when the year's 1214 declares a partner in a partnership (876) "
    partnershipCount: Int
    " Share of the partnerships' profit, in percent; used when the year's 1214 declares a partner in a partnership (876) "
    partnershipProfitShare: Int
    " Whether the report's amounts are in thousands of shekels "
    amountsInThousands: Boolean
    " Set every year, from the auditor's opinion "
    auditOpinionType: AuditOpinionType
  }

  " A manual amount for a tax-adjustment line "
  input Shaam6111LineOverrideInput {
    code: Int!
    amount: Int!
  }

  " record of Shaam6111 report "
  type Shaam6111Report {
    id: ID!
    " the business the report is for "
    business: Business!
    " The company's registered name (השם הרשום) as the annual forms print it: the registered name of the year's form 1214 profile, else the business's Hebrew name, else its name. The same name the financial statements and form 1214 show "
    companyName: String!
    " the tax year "
    year: Int!
    " The file to upload to SHAAM. Null (with an error) while the report has blocking validation issues, so data and validation still resolve alongside it "
    file: Shaam6111File
    " the report's figures: the header and the three sections "
    data: Shaam6111Data!
    " SHAAM validation rules applied to the report, plus data-quality diagnostics "
    validation: Shaam6111Validation!
    " The year's manual tax-adjustment amounts "
    taxAdjustmentOverrides: [Shaam6111LineOverride!]!
    " Who signs the printed form for the company: the signatories of the year's tax adjustment document, else those who approve the year's financial statements; empty when neither names anyone "
    signatories: [TaxFormSignatory!]!
  }

  " A manual amount for a 6111 line "
  type Shaam6111LineOverride {
    code: Int!
    amount: Int!
  }

  " Shaam6111 file content "
  type Shaam6111File {
    id: ID!
    " The report record (8612 characters), as text "
    reportContent: String!
    " always an empty string: not implemented "
    diffContent: String
    " the file name SHAAM expects for the upload; the same for every report "
    fileName: String!
    " The full file (record + CR LF + EOF marker), Windows-1255 encoded, as base64 "
    encodedContent: String!
    " SHA-256 of the file's bytes, in hex. The file holds no date, so the same figures always have the same hash "
    contentHash: String!
    " When the file was generated: this request "
    generatedAt: DateTime!
    " What the file holds, read back from its bytes. The form for signature prints these values "
    content: Shaam6111FileContent!
  }

  " The fields and lines of a form 6111 file, as the file holds them "
  type Shaam6111FileContent {
    " every header field, in the file's order "
    header: [Shaam6111FileField!]!
    " the profit and loss lines the file carries (part A of the form), without its empty filler lines "
    profitAndLoss: [Shaam6111FileEntry!]!
    " the tax adjustment lines the file carries (part B of the form), without its empty filler lines "
    taxAdjustment: [Shaam6111FileEntry!]!
    " the balance sheet lines the file carries (part C of the form), without its empty filler lines "
    balanceSheet: [Shaam6111FileEntry!]!
  }

  " A header field of a form 6111 file "
  type Shaam6111FileField {
    " the field's name, as in Shaam6111Header "
    key: String!
    " what the tax authority's specification calls the field, in Hebrew "
    label: String!
    " The value in the file; a choice is its number in the file, and nines (9999, 999999) are how the file says there is none. Null when the file leaves the field empty "
    value: String
  }

  " A line of a form 6111 file "
  type Shaam6111FileEntry {
    " the line's code in form 6111 "
    code: Int!
    " the amount in the file, a whole number that may be negative "
    amount: Float!
  }

  " Result of validating a Shaam6111 report "
  type Shaam6111Validation {
    " Whether the report has no blocking (ERROR) issue "
    isValid: Boolean!
    " SHAAM rule violations first, then the report's own diagnostics, such as accounts with a balance but no usable IRS code "
    issues: [Shaam6111ValidationIssue!]!
  }

  " Severity of a Shaam6111 validation issue "
  enum Shaam6111ValidationSeverity {
    " Blocks the file: SHAAM would reject it "
    ERROR
    " Does not block the file, but should be reviewed before filing "
    WARNING
    " A note that needs no action "
    INFO
  }

  " A single Shaam6111 validation issue "
  type Shaam6111ValidationIssue {
    severity: Shaam6111ValidationSeverity!
    " what is wrong, as text for a person to read "
    message: String!
    " Where the issue is, e.g. header.withholdingTaxFileNumber or balanceSheet "
    path: String
    " Stable rule ID of the issue (accounter.* for the report's own diagnostics), when it has one "
    ruleId: String
  }

  " Shaam6111 report data "
  type Shaam6111Data {
    id: ID!
    " the file header. The tax year, the file numbers and the entry counts come from the business and the report. Industry code, business type, reporting and accounting methods and accounting system come from the admin business (updateAdminBusiness); the business description from the year's form 1214 profile, else the admin business; the currency from the admin context's local currency; whether IFRS applies and whether the company is a partner in a partnership from the year's form 1214 declarations (882, 876); the audit opinion, amounts in thousands, the IFRS option and year and the partnership count and share from the year's 6111 settings (updateShaam6111Settings). An unset fact is null or empty and is named in validation.issues "
    header: Shaam6111Header!
    " profit and loss section for the tax year: one entry per code of the form, in code order, zero lines included "
    profitAndLoss: [Shaam6111ReportEntry!]!
    " tax adjustment section (דוח התאמה למס), from the same computation as taxReport "
    taxAdjustment: [Shaam6111ReportEntry!]!
    " balance sheet section: cumulative balances up to the end of the tax year, with retained earnings taken from the profit and loss of all years, since the ledger has no closing entries "
    balanceSheet: [Shaam6111ReportEntry!]
    " COMPANY when the business's registration number is a corporate one (9 digits starting with 5, except 55), otherwise INDIVIDUAL "
    individualOrCompany: IndividualOrCompany
  }

  " Business type enum (סוג עסק) "
  enum IndividualOrCompany {
    "Individual (יחיד)"
    INDIVIDUAL
    "Company (חברה)"
    COMPANY
  }

  " Business type enum (סוג עסק) "
  enum BusinessType {
    "Industrial (תעשייתי)"
    INDUSTRIAL
    "Commercial (מסחרי)"
    COMMERCIAL
    "Service providers (נותני שירותים)"
    SERVICE
    "Report includes more than one business (הדוח כולל יותר מעסק אחד)"
    MULTIPLE
    "Combination (שילוב)"
    COMBINATION
  }

  " Reporting method enum (שיטת דיווח) "
  enum ReportingMethod {
    "Cash basis (מזומן)"
    CASH
    "Accrual basis (מצטבר)"
    ACCRUAL
    "According to dollar regulations (לפי תקנות דולריות)"
    DOLLAR_REGULATIONS
  }

  " Accounting method enum (שיטת חשבונאות) "
  enum AccountingMethod {
    "Single-entry (חד צידית)"
    SINGLE_ENTRY
    "Double-entry (כפולה)"
    DOUBLE_ENTRY
  }

  " Business accounting system enum (הנח''ש של העסק) "
  enum AccountingSystem {
    "Manual (ידני)"
    MANUAL
    "Computerized (ממוחשב)"
    COMPUTERIZED
  }

  " IFRS reporting option enum (דווח בחלופה - יישום תקני חשבונאות) "
  enum IFRSReportingOption {
    "Option 1 (חלופה 1)"
    OPTION_1
    "Accounting adjustments for those who implemented Option 2 per directive 7/2010 (התאמות חשבונאיות למי שיישם את חלופה 2 בהוראת ביצוע 7/2010)"
    OPTION_2_ADJUSTMENTS
    "Accounting adjustments for those who implemented Option 3 per directive 7/2010 (התאמות חשבונאיות למי שיישם את חלופה 3 בהוראת ביצוע 7/2010)"
    OPTION_3_ADJUSTMENTS
    "No IFRS implementation (במידה ואין יישום תקני חשבונאות)"
    NONE
  }

  " Currency reporting type enum (דיווח מטבע) "
  enum CurrencyType {
    "Amounts in shekels (הסכומים בשקלים)"
    SHEKELS
    "Amounts in dollars (הסכומים בדולרים)"
    DOLLARS
  }

  " Audit opinion type enum (חוות דעת) "
  enum AuditOpinionType {
    "Unqualified opinion (נוסח אחיד (בלתי מסוייג))"
    UNQUALIFIED
    "Unqualified opinion with emphasis on going concern (בנוסח אחיד עם הפניית תשומת לב להערת עסק חי)"
    UNQUALIFIED_WITH_GOING_CONCERN
    "Unqualified opinion with other emphases (בנוסח אחיד עם הפניות תשומת לב אחרת)"
    UNQUALIFIED_WITH_OTHER_EMPHASES
    "Qualified opinion (הסתייגות)"
    QUALIFIED
    "Adverse opinion (שלילית)"
    ADVERSE
    "Disclaimer of opinion (המנעות)"
    DISCLAIMER
    "No audit opinion (אין חוות דעת)"
    NONE
  }

  " Header Record containing metadata about the tax report (כותרת)"
  type Shaam6111Header {
    "Tax file number (9 digits) - mandatory field (מספר תיק)"
    taxFileNumber: String!
    "Tax year (4 digits) - mandatory field (שנת מס)"
    taxYear: String!
    "ID number or company registration number (9 digits) - mandatory field (מס' זהות/ח.פ)"
    idNumber: String!
    "VAT file number (9 digits) - if exists (מס' תיק מע''מ)"
    vatFileNumber: String
    "Withholding tax file number (9 digits) - if exists (מס' תיק ניכויים)"
    withholdingTaxFileNumber: String
    "Industry code (4 digits) - mandatory field (מס' ענף)"
    industryCode: String!
    "Business description (50 characters max) - right-aligned Hebrew text (תאור העסק)"
    businessDescription: String
    "Business type - mandatory field (סוג עסק)"
    businessType: BusinessType
    "Reporting method - mandatory field (שיטת דיווח)"
    reportingMethod: ReportingMethod!
    "Accounting method - mandatory field (שיטת חשבונאות)"
    accountingMethod: AccountingMethod!
    " Business accounting system - mandatory field (הנח''ש של העסק) "
    accountingSystem: AccountingSystem!
    "Is this report for a partnership (דוח זה בגין שותפות)"
    isPartnership: Boolean
    "Profit and Loss statement included - mandatory field (מצורף דוח רווח הפסד)"
    includesProfitLoss: Boolean!
    "Tax adjustment statement included - mandatory field (מצורף דוח התאמה)"
    includesTaxAdjustment: Boolean!
    "Balance sheet included - mandatory field (מצורף דוח מאזן)"
    includesBalanceSheet: Boolean!
    "Number of entries in profit and loss section (3 digits) - mandatory field (מספר נגררות פיסקת רווח הפסד)"
    profitLossEntryCount: Int
    "Number of entries in tax adjustment section (3 digits) - mandatory if entries exist (מספר נגררות פיסקת התאמה למס)"
    taxAdjustmentEntryCount: Int
    "Number of entries in balance sheet section (3 digits) - mandatory if entries exist (מספר נגררות פיסקת מאזן)"
    balanceSheetEntryCount: Int
    " Year when IFRS accounting standards were implemented (4 digits) (שנת מס - יישום תקני חשבונאות) Starting from 2006, or 9999 if not applicable "
    ifrsImplementationYear: String
    "IFRS reporting option (דווח בחלופה - יישום תקני חשבונאות)"
    ifrsReportingOption: IFRSReportingOption
    "Software registration certificate number (8 digits) - 99999999 if not applicable (מספר תעודת רישום - חייב ברישום תוכנה)"
    softwareRegistrationNumber: String
    "For partnership reports: number of partners (3 digits) - 999 if not applicable (דוח זה בגין שותפות: מספר השותפים)"
    partnershipCount: Int
    "For partnership reports: share in partnership profits (6 digits, 2 decimal places) - 999999 if not applicable (דוח זה בגין שותפות: חלקי ברווחי השותפות)"
    partnershipProfitShare: Int
    "Currency reporting type (דיווח מטבע)"
    currencyType: CurrencyType!
    "Audit opinion type (חוות דעת)"
    auditOpinionType: AuditOpinionType
    "Are amounts in thousands (הסכום באלפי שקלים/דולרים)"
    amountsInThousands: Boolean!
  }

  " Report Entry interface representing a single financial data entry in any report section "
  type Shaam6111ReportEntry {
    " the line's code in form 6111 (the IRS code of the accounts summed into it) "
    code: Int!
    " whole shekels. Profit and loss and balance sheet lines are oriented to their natural side, so income and expense lines are both positive in the normal case "
    amount: Int!
    " the line's name in the form, in Hebrew "
    label: String!
    " The amount before manual amounts were applied, when they changed this line "
    computedAmount: Int
  }
`;
