import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Form 1323 (נספח ד) of a company for one tax year: its income from abroad (הכנסות מחו״ל) and the foreign tax paid on it (מס ששולם בחו״ל), by kind of income, tax rate and country, with the losses from abroad carried forward, as attached to the annual corporate tax return, form 1214. Dividends, interest and sales of foreign securities are computed from the books; every other row is typed by a person. By default the form as computed now; with version FINAL, the copy stored when the year was finalized, and null when it was not "
    report1323(
      " the tax year, such as 2025 "
      year: Int!
      " the business; omitted = the request's active business. An explicit one must be within your read scope, with you as its owner or accountant "
      ownerId: UUID
      " DRAFT (the default): the form as computed now. FINAL: the finalized copy as it was stored "
      version: Report1323Version = DRAFT
    ): Report1323 @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Changes what a person typed for a year's form 1323, over computed cells or in the rows Accounter does not fill. Only the cells that are sent change. Allowed in a year whose ledger is locked. Refused once the year is finalized. Returns the form as computed with the change "
    updateReport1323(
      " the tax year, such as 2025 "
      year: Int!
      " the business; omitted = the request's active business, which an explicit one must equal for the write to go through "
      ownerId: UUID
      " what to change "
      input: UpdateReport1323Input!
    ): Report1323! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
    " Finalizes a year's form 1323: computes it as report1323 does at that moment and stores it as the year's final copy, with who finalized it and when. The final copy no longer changes with the books or the typed values. Refused for a form that states nothing, and when the file of form 1214 cannot take the form, such as when the question about a refund of foreign tax is not answered: the message says what to fix, and a reason does not help. Also refused when a check of the form is FAIL, or the year has not ended, unless a reason is given; the reason is stored. Allowed in a year whose ledger is locked. A year is finalized once: after that its values cannot be changed, and finalizing again is refused. Returns the final copy "
    finalizeReport1323(
      " the tax year, such as 2025 "
      year: Int!
      " the business; omitted = the request's active business, which an explicit one must equal for the write to go through "
      ownerId: UUID
      " why the form is finalized although a check fails or the year has not ended; required only then "
      reason: String
    ): Report1323! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " Which copy of a year's form 1323 to read, and which copy the form is "
  enum Report1323Version {
    " computed now from the books and the typed values; changes when they change "
    DRAFT
    " the copy stored when the year was finalized "
    FINAL
  }

  " The outcome of a check of form 1323 "
  enum Report1323CheckStatus {
    " nothing to fix "
    PASS
    " something to fix or to look into before the form is filed "
    FAIL
    " for information "
    INFO
  }

  " A kind of securities income that foreign tax is withheld on "
  enum Report1323IncomeKind {
    " dividends of foreign securities "
    DIVIDEND
    " interest of foreign bonds "
    INTEREST
  }

  " A change to a year's form 1323 "
  input UpdateReport1323Input {
    " the cells to type a value in, or to put back to their computed value "
    cells: [Report1323CellInput!]!
  }

  " A value typed in a cell of form 1323 "
  input Report1323CellInput {
    " The cell. amount:FIELD is an amount, by the number printed beside it (such as 403), or otherIncome, otherIncomeTax, totalIncome, totalLoss, participationExemption or refundAmount. country:FIELD:COUNTRY is the part of an income from one country, such as country:426:US, with the two-letter country code or UNKNOWN: the incomes the form states by country are typed only so. carried:FIELD is what earlier years left: unused foreign tax credit for a tax field, or capital losses for 425. text:otherIncomeDescription and answer:refundDeclared are the description of other income and the answer about refunds "
    cellId: String!
    " whole shekels for an amount, true or false for the answer, up to 50 characters for the description. Null puts the cell back to its computed value "
    value: String
  }

  " A value a person typed over a computed cell of form 1323 "
  type Report1323TypedCell {
    " the cell, as updateReport1323 takes it "
    cellId: String!
    " the typed value, as text "
    value: String!
  }

  " Form 1323 of a company for one tax year. Amounts are in whole shekels "
  type Report1323 {
    " the owner ID and the year, joined with a colon; the final copy adds :final "
    id: ID!
    " the business the form is of "
    ownerId: UUID!
    " the tax year "
    year: Int!
    " DRAFT: computed now. FINAL: the stored copy of a finalized year "
    status: Report1323Version!
    " when the year was finalized, on the draft as on the final copy; null when it never was "
    finalizedAt: DateTime
    " why the year was finalized although a check failed or it had not ended; null when no reason was given or the year is not finalized "
    finalizeReason: String
    " on a draft of a finalized year: whether the form as computed now prints differently from the final copy. Null when the year is not finalized, and on the final copy itself "
    differsFromFinal: Boolean
    " whether the ledger of the year is locked; values can be typed either way "
    isYearLocked: Boolean!
      @deprecated(reason: "The lock of the ledger does not concern the values typed in the form")
    " the company's name as form 1214 prints it; empty when none is set "
    companyName: String!
    " the company's tax file number (מספר תיק); null when it has none "
    taxFileNumber: String
    " the corporate tax rate of the year in percent, such as 23; null when it is not set "
    taxRate: Float
    " whether there is anything from abroad to state; a company with nothing files no form 1323 "
    hasContent: Boolean!
    " every amount of the form, empty ones included "
    amounts: [Report1323Amount!]!
    " what the other income is (הכנסה חייבת אחרת, פרט); null until typed "
    otherIncomeDescription: String
    " the directors' declaration: whether the company or its subsidiaries received a refund of foreign tax that was claimed as a credit; null until answered "
    refundDeclared: Boolean
    " how the foreign tax of the form relates to the foreign tax credit (זיכוי מס זר) of the year's tax computation, one line per kind of income; null when the tax computation could not be read "
    foreignTaxCredit: [Report1323ForeignTaxCredit!]
    " what to look at before the form is filed. A FAIL is something to fix or to look into "
    checks: [Report1323Check!]!
    " the typed values whose cell now comes to something else than when they were typed, for example because of a new dividend; the changed-values check says what changed. They are still used. Typing the same value again confirms it, and null goes back to the computed one "
    changedCells: [Report1323TypedCell!]!
    " the cellIds of typed values that nothing uses; clear one by typing null in it "
    unusedCells: [String!]!
  }

  " An amount of form 1323 "
  type Report1323Amount {
    " unique among all amounts of all years "
    id: ID!
    " the number printed beside the amount, such as 426, or its name where the form prints none: otherIncome, otherIncomeTax, totalIncome (which goes to code 290 of form 1214), totalLoss (code 299), participationExemption or refundAmount "
    field: String!
    " whole shekels; null when the form leaves it empty "
    amount: Float
    " whether a person typed it, or a part of it "
    typed: Boolean!
    " what earlier years left that is counted in it, typed: unused foreign tax credit, or capital losses; null for none "
    carried: Float
    " its parts by country, the largest first; empty for an amount the form does not state by country "
    countries: [Report1323CountryAmount!]!
  }

  " The part of an income of form 1323 that came from one country "
  type Report1323CountryAmount {
    " the country's two-letter code (ISO 3166-1), such as US; null when the bank does not give it "
    country: String
    " the cell to type the part in, as updateReport1323 takes it "
    cellId: String!
    " whole shekels "
    amount: Float!
    " whether a person typed it "
    typed: Boolean!
  }

  " The foreign tax of form 1323 on one kind of income, against the foreign tax credit of the year's tax computation. Whole shekels "
  type Report1323ForeignTaxCredit {
    " the kind of income "
    kind: Report1323IncomeKind!
    " the gross income the form is computed from "
    income: Float!
    " the gross income the tax computation counts "
    incomeCounted: Float!
    " the foreign tax the form states: field 404 for dividends, 403 for interest "
    taxOnForm: Float!
    " the tax the tax computation takes as foreign tax "
    taxCounted: Float!
    " Israeli tax withheld on the same income that the tax computation takes as foreign tax: only in a year whose ledger is locked, which stays as it was reported "
    israeliTax: Float!
    " tax booked on the same tax category that is of no dividend or interest: booked by hand, or withheld on a redemption in a year whose ledger is locked "
    otherTax: Float!
    " the foreign tax withheld on the income in the year, as the books have it "
    taxInBooks: Float!
    " unused credit of earlier years that a person typed on the form "
    carriedTax: Float!
    " any other tax a person typed on the form beyond the foreign tax in the books; negative for less "
    typedTax: Float!
    " the foreign tax credit the tax computation gives "
    credited: Float!
    " the foreign tax in the books that is not credited this year "
    unused: Float!
  }

  " A check of form 1323 "
  type Report1323Check {
    " which check it is, such as foreign-tax-credit or country-known "
    key: String!
    " PASS, FAIL or INFO "
    status: Report1323CheckStatus!
    " the outcome in a sentence or two "
    message: String!
    " what it is about, one text each; empty when the check passes "
    details: [String!]!
  }
`;
