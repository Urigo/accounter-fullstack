import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The owner's annual company report (form 1214, דוח שנתי לחברה) for a tax year: its data, validation and the file to upload to SHAAM. Built on each call from the books, the 1214 profile (report1214Profile), the year's shareholders and the tax incentive regimes; nothing is saved. Amounts are computed from the books only when the owner is the request's active business; for a year outside report1214SupportedYears the validation carries an error and there is no file "
    report1214(
      " the company; the request's active business when omitted. An explicit one must be within your read scope, with you as its owner or accountant "
      ownerId: UUID
      " the tax year, 2000 to 2100 "
      year: Int!
    ): Report1214! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Tax years form 1214 can be generated for "
    report1214SupportedYears: [Int!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " The annual company report (form 1214) of an owner and tax year "
  type Report1214 {
    id: ID!
    " The reporting company "
    owner: Business!
    " The tax year "
    year: Int!
    " The stored form 1214 profile of the year (empty defaults when nothing is saved) "
    profile: Report1214Profile!
    " The answers the report gives by itself to declarations the profile leaves unset: item 9 (Capital Investment Law) from the business's tax incentive regimes of the year, and items 7 (losses carried forward, form 1344) and 10 (dividend distributed) from the books "
    declarationDefaults: Report1214DeclarationDefaults!
    " The turnover, in shekels without VAT, above which a company must attach form 6111 in this tax year, as the tax authority prints it on form 1214 next to 834. It is the same for every company. The report answers 834 (declarations.form6111Obligation) from the turnover (code 094) against it while the profile leaves 834 unset. Null for a tax year whose form 1214 is not supported yet "
    form6111TurnoverThreshold: Int
    " The company details the DB gives for the year (business and admin business), which the report uses where the profile saves no company override "
    companyDbValues: Report1214CompanyDetails!
    " The shareholders of the year, in report order "
    shareholders: [Shareholder!]!
    " The record 1000 amounts of the report, sorted by code: the amounts Accounter computes (code 094 is the year's revenue, code 029 its securities sales turnover), replaced by the profile's overrides, and the codes' defaults where nothing else sets them "
    amounts: [Report1214Amount!]!
    " Issues found while building the report from the books and the profile, and the form's validation rules "
    validation: Report1214Validation!
    " The file to upload to SHAAM. Null (with a REPORT_1214_VALIDATION_FAILED error) while validation has errors, so the other fields still resolve "
    file: Report1214File
    " Who signs the printed form for the company (הצהרת מנהלי החברה): the signatories of the year's tax adjustment document, else those who approve the year's financial statements; empty when neither names anyone "
    signatories: [TaxFormSignatory!]!
  }

  " What the business's tax incentive regimes and books of the tax year say about form 1214 declarations. The report uses a value of true where the profile leaves the declaration unset; a stored answer wins, and one that disagrees raises a warning "
  type Report1214DeclarationDefaults {
    " Field 849 (item 9, benefits under the Capital Investment Law are claimed): a tax incentive regime is active in the year "
    claimsCapitalInvestmentLawBenefits: Boolean!
    " Field 850 (item 9א, preferred or technological enterprise): a preferred, special preferred, preferred technology or special preferred technology regime is active in the year. Not used while the profile answers field 849 with no "
    preferredEnterprise: Boolean!
    " Field 862 (item 10, a dividend was distributed in the year): the year's ledger debits the admin context's dividend tax category, as line 585 of form 6111 reports. Null when the books cannot tell: no such category is set, or nothing is booked in the year "
    dividendDistributed: Boolean
    " Field 848 (item 7, form 1344, losses carried forward): a tax loss is carried into the year (an opening deferred tax asset, or a manual amount on line 480 of form 6111) or the year has a loss, a capital loss included. Null when the books cannot tell: no loss shows, and no deferred tax asset category is set or nothing is booked in the year "
    form1344Attached: Boolean
  }

  " Form 1214 company details as the DB gives them for a tax year; null where the DB has no value "
  type Report1214CompanyDetails {
    " Hebrew name of the business, else its name "
    registeredName: String
    " The business phone number, when it parses as an Israeli number form 1214 accepts "
    phone: Report1214Phone
    " The admin business fax number, when it parses as an Israeli number form 1214 accepts "
    fax: Report1214Phone
    email: String
    " The admin business line of business (תיאור העיסוק) "
    occupationDescription: String
    " The admin business mailing address, else the business address "
    mailingAddress: String
    " The business address (Hebrew address first), composed with its city and zip code "
    businessAddress: String
    " The admin business books address; no fallback "
    booksAddress: String
    " The withholding (deductions) file number the 6111 report also prints: the admin business withholding tax company ID, never the company's own number. The yearly withholding tax annual IDs are not used "
    withholdingFileNumber: String
  }

  " Where a form 1214 amount comes from "
  enum Report1214AmountSource {
    " Computed by Accounter from the books or the profile "
    COMPUTED
    " Set in the 1214 profile's amount overrides "
    OVERRIDE
    " Filled in from the business's tax incentive regimes (codes 018 and 102), as nothing computed or overridden sets it "
    REGIME
    " The code's fixed default (0 for codes 072 and 081, the not-applicable value for codes 122, 162 and 263), as nothing computed, overridden or filled in from the regimes sets it "
    DEFAULT
  }

  " A record 1000 amount of a form 1214 report "
  type Report1214Amount {
    " The 3-digit record 1000 code "
    code: String!
    " The amount the report uses for the code "
    amount: Float!
    " Whether the amount is computed by Accounter, set in the profile's overrides (an override always wins), filled in from the tax incentive regimes or the code's default "
    source: Report1214AmountSource!
    " The amount Accounter computed for the code, also when an override replaces it. Null for override-only codes, for codes filled in from the tax incentive regimes (source REGIME), and when the computed amount is 0 for a code that does not allow 0 (such a code is left out) "
    computedAmount: Float
    " The code's fixed default (codes 072, 081, 122, 162 and 263), also when an override replaces it; null for the other codes "
    defaultAmount: Float
    " The code's Hebrew name, for the codes Accounter computes; null for override-only codes "
    label: String
  }

  " Result of validating a form 1214 report "
  type Report1214Validation {
    " Whether the report has no error (warnings do not block the file) "
    isValid: Boolean!
    " The issues that block the file "
    errors: [Report1214Issue!]!
    " The issues that do not block the file "
    warnings: [Report1214Issue!]!
  }

  " Severity of a form 1214 issue "
  enum Report1214IssueSeverity {
    " Blocks the file "
    ERROR
    " Does not block the file, but should be reviewed before filing "
    WARNING
    " A note that needs no action, e.g. a declaration filled in from the tax incentive regimes "
    INFO
  }

  " A single form 1214 issue "
  type Report1214Issue {
    " Stable rule ID: a generator rule (e.g. shareholders.dividendRights.total), or accounter.* for data missing from the books or the profile "
    ruleId: String!
    severity: Report1214IssueSeverity!
    " What is wrong, as text for a person to read "
    message: String!
    " Where the issue is, as a path into the report input (e.g. company.phone, shareholders[0].fullName); null for report-level issues "
    path: String
    " The record 1000 / appendix code the issue is about, when it is about one "
    code: String
    " The record type (1000, 1020, ...) the issue is about, when known "
    recordType: String
    " 0-based index of the record among the records of its type, when known "
    recordIndex: Int
    " Page (and note) of the SHAAM layout specification the rule comes from; null for accounter.* issues "
    specRef: String
  }

  " The form 1214 file to upload to SHAAM "
  type Report1214File {
    id: ID!
    " Suggested file name, 1214_<file number>_<tax year>.txt "
    fileName: String!
    " The file, Windows-1255 encoded, as base64 "
    encodedContent: String!
    " Warnings of the generated report "
    warnings: [Report1214Issue!]!
    " Codes with a 0 amount left out of the file (a 0 is written only for codes that allow it) "
    omittedZeroCodes: [Report1214OmittedZeroCode!]!
    " SHA-256 of the file's bytes, in hex. The file holds the day it was generated, so the same report generated on another day has another hash "
    contentHash: String!
    " When the file was generated: this request "
    generatedAt: DateTime!
    " What the file holds, read back from its bytes: every record in the file's order, the closing 9999 record included. The form for signature prints these values "
    records: [Report1214FileRecord!]!
  }

  " One record of the form 1214 file, as the file holds it "
  type Report1214FileRecord {
    " The record type: 1000 is the form itself, 1010 a related company, 1020 a shareholder, 1030 an R&D investment, 2000 and 2200 the foreign income appendix, 30xx a capital gains appendix, 9999 the closing record "
    recordType: String!
    " 0-based index of the record among the records of its type "
    recordIndex: Int!
    " Every field of the record that has a place of its own, the empty ones included, in the file's order "
    fields: [Report1214FileField!]!
    " The record's code and amount pairs, in the file's order "
    codes: [Report1214FileCode!]!
    " The income of each country (records 2200 only) "
    countries: [Report1214FileCountry!]!
  }

  " A field of a form 1214 file record "
  type Report1214FileField {
    " What the field is, such as company.fileNumber or declarations.dividendDistributed "
    key: String!
    " The field's 1-based position in the record; the form names the fields of its first page by it (834, 849) "
    position: Int!
    " What kind of value the field holds "
    kind: Report1214FileFieldKind!
    " The field's Hebrew name in the tax authority's file specification "
    label: String!
    " The value: a date as yyyy-mm-dd, a mark as 1, a yes/no as 1 (yes) or 2 (no), a number in its natural unit; null when the file leaves the field empty "
    value: String
  }

  " What a field of the form 1214 file holds "
  enum Report1214FileFieldKind {
    " Text, an id, a code from a list or a serial number, as written "
    TEXT
    " An amount in shekels, a percentage or a count "
    NUMBER
    " A date, yyyy-mm-dd "
    DATE
    " A mark (סימון): 1 when marked "
    MARK
    " A yes/no answer: 1 is yes, 2 is no "
    YES_NO
  }

  " A code and its amount in a form 1214 file record "
  type Report1214FileCode {
    " The 3-digit code "
    code: String!
    " The amount in shekels, or the number, rate or choice the code holds "
    value: Float!
  }

  " The income from one country in the form 1214 file "
  type Report1214FileCountry {
    " The country's code in the tax authority's list "
    country: String!
    " The country's Hebrew name; null for a code the list does not have "
    name: String
    " The income, in shekels "
    income: Float!
  }

  " A code-amount entry with a 0 amount that the file leaves out "
  type Report1214OmittedZeroCode {
    " The record type (1000, 2000, 30xx, ...) "
    record: String!
    " 0-based index of the record among the records of its type "
    recordIndex: Int!
    " The code that was left out "
    code: String!
  }
`;
