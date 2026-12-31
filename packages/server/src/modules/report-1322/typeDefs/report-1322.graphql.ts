import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Forms 1322 and 1325 (נספח ג, נספח ג(1)) of a company for one tax year: the capital gains and losses of its traded securities (רווח הון מניירות ערך סחירים), as attached to the annual corporate tax return, form 1214. One form 1322 per kind of sale (tax withheld or not, half-year, asset abroad), each with its form 1325 lines: one line per purchase a sale drew on, first in, first out, with its original price, index, consideration and real gain or loss, in whole shekels. By default the forms as computed now, from the trades read from the bank; with version FINAL, the copy stored when the year was finalized, and null when it was not "
    report1322(
      " the tax year, such as 2025 "
      year: Int!
      " the business; omitted = the request's active business. An explicit one must be within your read scope, with you as its owner or accountant "
      ownerId: UUID
      " DRAFT (the default): the forms as computed now. FINAL: the finalized copy as it was stored "
      version: Report1322Version = DRAFT
    ): Report1322 @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Changes what a person chose or typed for a year's forms 1322 and 1325: the two rules that say which form a sale goes on, and values typed over computed cells. Only what is sent changes. Allowed in a year whose ledger is locked. Refused once the year is finalized. Returns the forms as computed with the change "
    updateReport1322(
      " the tax year, such as 2025 "
      year: Int!
      " the business; omitted = the request's active business, which an explicit one must equal for the write to go through "
      ownerId: UUID
      " what to change "
      input: UpdateReport1322Input!
    ): Report1322! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Finalizes a year's forms 1322 and 1325: computes them as report1322 does at that moment and stores them as the year's final copy, with who finalized them and when. The final copy no longer changes with the trades or the typed values. Refused for a year with no forms, and when the file of form 1214 cannot take one of them: the message says what to fix, and a reason does not help. Also refused when a check of the forms is FAIL, or the year has not ended, unless a reason is given; the reason is stored. Allowed in a year whose ledger is locked. A year is finalized once: after that its values cannot be changed, and finalizing again is refused. Returns the final copy "
    finalizeReport1322(
      " the tax year, such as 2025 "
      year: Int!
      " the business; omitted = the request's active business, which an explicit one must equal for the write to go through "
      ownerId: UUID
      " why the forms are finalized although a check fails or the year has not ended; required only then "
      reason: String
    ): Report1322! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " Which copy of a year's forms 1322 and 1325 to read, and which copy the forms are "
  enum Report1322Version {
    " computed now from the trades and the typed values; changes when they change "
    DRAFT
    " the copy stored when the year was finalized "
    FINAL
  }

  " Which sales go on the form 1322 of sales tax was withheld on (נוכה מס במקור) "
  enum Report1322WithholdingRule {
    " the sales the bank withheld Israeli tax on, sale by sale "
    BY_SALE
    " all of the year's sales "
    ALL_WITHHELD
    " none of the year's sales, as with an exemption from withholding tax "
    NONE_WITHHELD
  }

  " Which sales go on the form 1322 of assets abroad (נכס בחו״ל) "
  enum Report1322ForeignAssetRule {
    " the sales of securities whose issuer is in another country "
    BY_ISSUER
    " none of the year's sales "
    NONE_FOREIGN
  }

  " The kind of sales a form 1322 is of "
  enum Report1322FormPeriod {
    " sales tax was withheld on, of the whole year "
    WITHHELD
    " sales no tax was withheld on, January to June "
    H1
    " sales no tax was withheld on, July to December "
    H2
  }

  " The outcome of a check of forms 1322 and 1325 "
  enum Report1322CheckStatus {
    " nothing to fix "
    PASS
    " something to fix or to look into before the forms are filed "
    FAIL
    " for information "
    INFO
  }

  " A change to a year's forms 1322 and 1325. A field left out, or null, stays as it is "
  input UpdateReport1322Input {
    " which sales go on the form of sales tax was withheld on "
    withholdingRule: Report1322WithholdingRule
    " which sales go on the form of assets abroad "
    foreignAssetRule: Report1322ForeignAssetRule
    " the cells to type a value over, or to put back to their computed value "
    cells: [Report1322CellInput!]
  }

  " A value typed over a computed cell of forms 1322 or 1325 "
  input Report1322CellInput {
    " The cell. A line of form 1325 is row:ROWID:FIELD, with the line's rowId and boughtBeforeListing, purchaseDate, originalPrice, indexRatio, consideration, realGain or loss. The form a sale goes on is sale:SALEID:FIELD, with the line's saleId and withheld or foreignAsset. A form 1322 is form:KEY:FIELD, with the form's key and 13, 33, 63, 85, 87, 56 (the numbers printed on it), lossesCarriedForward, forms867Count, soldToRelatedParty, boughtFromRelatedParty or reit "
    cellId: String!
    " whole shekels for an amount, a number from 1 up for indexRatio, YYYY-MM-DD for a date, true or false for a yes/no cell. Null puts the cell back to its computed value "
    value: String
  }

  " A value a person typed over a computed cell of forms 1322 or 1325 "
  type Report1322TypedCell {
    " the cell, as updateReport1322 takes it "
    cellId: String!
    " the typed value, as text "
    value: String!
  }

  " Forms 1322 and 1325 of a company for one tax year. Amounts are in whole shekels "
  type Report1322 {
    " the owner ID and the year, joined with a colon; the final copy adds :final "
    id: ID!
    " the business the forms are of "
    ownerId: UUID!
    " the tax year "
    year: Int!
    " DRAFT: computed now. FINAL: the stored copy of a finalized year "
    status: Report1322Version!
    " when the year was finalized, on the draft as on the final copy; null when it never was "
    finalizedAt: DateTime
    " why the year was finalized although a check failed or it had not ended; null when no reason was given or the year is not finalized "
    finalizeReason: String
    " on a draft of a finalized year: whether the forms as computed now print differently from the final copy. Null when the year is not finalized, and on the final copy itself "
    differsFromFinal: Boolean
    " whether the ledger of the year is locked; values can be typed either way "
    isYearLocked: Boolean!
      @deprecated(reason: "The lock of the ledger does not concern the values typed in the forms")
    " the company's name as form 1214 prints it; empty when none is set "
    companyName: String!
    " the company's tax file number (מספר תיק); null when it has none "
    taxFileNumber: String
    " the corporate tax rate of the year in percent, such as 23; null when it is not set "
    taxRate: Float
    " which sales go on the form of sales tax was withheld on "
    withholdingRule: Report1322WithholdingRule!
    " which sales go on the form of assets abroad "
    foreignAssetRule: Report1322ForeignAssetRule!
    " the forms 1322 the year needs, up to six; empty for a year without sales "
    forms: [Report1322Form!]!
    " field 56 (סכום המכירות) of all the forms together. The same as annualTurnover unless a person typed over a field 56, which does not change form 1214 "
    salesTotal: Float!
    " the year's securities turnover Accounter fills form 1214 code 029 with (securitiesAnnualTurnover). The computed fields 56 are its parts "
    annualTurnover: Float!
    " how many sales are left out of the forms and of code 029, because their securities are marked as Long-Term Investments (isTradable false); the not-traded check lists them "
    nonTradedSaleCount: Int!
    " the sales turnover of the sales left out as not traded "
    nonTradedTurnover: Float!
    " the securities losses left to carry forward (הפסדים להעברה) of all the forms together. Which code of form 1214 they go in is decided by form 1344, not here "
    lossesCarriedForward: Float!
    " how the forms' result relates to the securities result of the tax report; null on the final copy, and when the tax report of the year cannot be computed "
    taxReportComparison: Report1322TaxReportComparison
    " what to look at before the forms are filed. A FAIL is something to fix or to look into "
    checks: [Report1322Check!]!
    " the typed values whose cell now comes to something else than when they were typed, for example because of a new trade; the changed-values check says what changed. They are still used. Typing the same value again confirms it, and null goes back to the computed one "
    changedCells: [Report1322TypedCell!]!
    " the cellIds of typed values that nothing uses, because their line or form no longer exists; clear one by typing null in it "
    unusedCells: [String!]!
  }

  " A form 1322 (נספח ג) of one kind of sales, with the lines of its form 1325 (נספח ג(1)) "
  type Report1322Form {
    " unique among all forms of all years "
    id: ID!
    " the form's key within the year, such as LOCAL-H1: LOCAL or FOREIGN, and its period "
    key: String!
    " whether it is of assets abroad (נכס בחו״ל) "
    foreignAsset: Boolean!
    " whether tax was withheld on its sales, and if not, their half-year "
    period: Report1322FormPeriod!
    " the transaction symbol (סמל עסקה): 60 tax withheld, 65 not withheld, 64 a real estate investment fund "
    transactionSymbol: Int!
    " whether a sale was to a related party (מכירה לצד קשור); false until typed "
    soldToRelatedParty: Boolean!
    " whether a purchase was from a related party (רכישה מצד קשור); false until typed "
    boughtFromRelatedParty: Boolean!
    " whether the gain is from a real estate investment fund (קרן השקעות במקרקעין); false until typed "
    reit: Boolean!
    " the accounts tax was withheld in (part ב); empty when it was not withheld "
    withholdingAccounts: [Report1322Account!]!
    " the number of forms 867 attached; null until typed "
    forms867Count: Int
    " the lines of form 1325, in the order of the sales "
    rows: [Report1325Row!]!
    " the real gains of the lines: the total at the foot of form 1325 "
    totalRealGain: Float!
    " the losses of the lines: the total at the foot of form 1325 "
    totalLoss: Float!
    " field 13: the taxable gain before losses are offset "
    gain: Float!
    " field 33: the year's securities losses offset against it, those of the year's other forms included "
    currentLossOffset: Float!
    " field 63: securities losses brought forward that are offset; 0 until typed "
    carriedLossOffset: Float!
    " field 85: other capital losses offset; 0 until typed "
    otherCapitalLossOffset: Float!
    " field 87: the year's business losses offset; 0 until typed "
    businessLossOffset: Float!
    " line 6: the gain less the four offsets "
    taxableIncome: Float!
    " field 56: the sales turnover, before commissions: the form's part of code 029 of form 1214, in whole shekels that come to it exactly "
    salesTotal: Float!
    " the losses of this form that nothing was offset against (הפסדים להעברה מניירות ערך) "
    lossesCarriedForward: Float!
    " the fields a person typed over, as they are named in a cellId "
    overridden: [String!]!
  }

  " A securities account tax was withheld in "
  type Report1322Account {
    " the bank's number "
    bankNumber: Int!
    " the branch's number "
    branchNumber: Int!
    " the account's number "
    accountNumber: Int!
  }

  " A line of form 1325: what a sale took out of one purchase. A figure that cannot be worked out is null until it is typed "
  type Report1325Row {
    " unique among all lines of all years "
    id: ID!
    " the line's key in a cellId "
    rowId: String!
    " the sale's key in a cellId: the bank's execution "
    saleId: String!
    " the security: its name and ISIN "
    security: String!
    " whether it was bought before it was listed for trading; false until typed "
    boughtBeforeListing: Boolean!
    " the nominal value sold (ערך נקוב במכירה) "
    quantity: Float!
    " the day of purchase "
    purchaseDate: TimelessDate
    " column א: what was paid, the purchase commission included "
    originalPrice: Float
    " column ב: 1 + the rise of the consumer price index from the purchase to the sale "
    indexRatio: Float
    " column ג: the original price times the index "
    adjustedPrice: Float
    " the day of sale "
    saleDate: TimelessDate!
    " column ד: what the sale brought in, after its commission "
    consideration: Float
    " the real gain: the consideration less the adjusted price, or 0 "
    realGain: Float
    " the loss: the original price less the consideration, or 0; not linked to the index "
    loss: Float
    " the fields a person typed over, as they are named in a cellId "
    overridden: [String!]!
    " what a person typed on the line's sale to decide which form it goes on: withheld, foreignAsset, or both "
    saleOverridden: [String!]!
  }

  " How the forms' result relates to the securities result of the tax report. They differ by design: the tax report keeps commissions among the expenses and does not take the inflationary amount out "
  type Report1322TaxReportComparison {
    " unique by business and year "
    id: ID!
    " the gains less the losses of securities sales in the tax report "
    taxReportResult: Float!
    " the gains less the losses of the sales the forms leave out as not traded "
    nonTraded: Float!
    " the commissions the forms count in the prices "
    commissions: Float!
    " the inflationary part of the gains, which the forms leave out "
    inflation: Float!
    " the forms' gains less their losses "
    formsResult: Float!
    " what the lines above do not explain: typed values, rounding, or a sale the ledger books differently "
    difference: Float!
  }

  " A check of forms 1322 and 1325 "
  type Report1322Check {
    " which check it is, such as rows-complete or turnover "
    key: String!
    " PASS, FAIL or INFO "
    status: Report1322CheckStatus!
    " the outcome in a sentence or two "
    message: String!
    " what it is about, one text each: a sale, or a sentence; empty when the check passes "
    details: [String!]!
  }
`;
