import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The settings of the printed tax adjustment report (דוח התאמה למס, דוח התאמה לצורכי מס) of a business for one year: the document the accountant signs and files, with a covering letter and the adjustment table. The settings hold the letter's text, who signs it and when, whether a person reviewed the text for this year, the captions of the table and who signs under it. Also tells which earlier year a new year would copy its settings from, and the standard captions. No amounts are returned: they are the tax report's (taxReport) "
    taxAdjustmentDocumentSettings(
      " the tax year of the report, such as 2025 "
      year: Int!
      " the business; omitted = the request's active business. An explicit one must be within your read scope, with you as its owner or accountant "
      ownerId: UUID
    ): TaxAdjustmentDocumentSettings!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])

    " The tax adjustment report (דוח התאמה למס, דוח התאמה לצורכי מס) of a business for one year as the document that is printed, signed and filed: page one is the accountant's covering letter, page two the table from the profit of the profit and loss statement, through the amounts added (הוסף) and deducted (הפחת), to the taxable income and its split by tax rate, in whole shekels, with who signs under it; and the checks that say whether the document is ready. The amounts are those of taxReport for the year, never typed. By default a draft, computed on every read. With version FINAL, the copy stored when the year was finalized (finalizeTaxAdjustmentDocument), unchanged by later changes to the books or the settings. Null when the year has no settings yet (start them with initializeTaxAdjustmentDocumentSettings), and for version FINAL when the year is not finalized "
    taxAdjustmentDocument(
      " the tax year of the report, such as 2025 "
      year: Int!
      " the business; omitted = the request's active business. An explicit one must be within your read scope, with you as its owner or accountant "
      ownerId: UUID
      " DRAFT (the default): the document as computed now. FINAL: the finalized copy as it was stored, null when the year is not finalized "
      version: TaxAdjustmentDocumentVersion = DRAFT
    ): TaxAdjustmentDocument @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Saves the settings of a year's printed tax adjustment report (דוח התאמה למס), in place of what the year had; the year's row is created when it has none. Send the whole settings. Refused, with one sentence per problem, when they are not shaped as documented on TaxAdjustmentDocumentSettings.settings. A finalized copy is not changed. Pass expectedUpdatedAt to have a save refused when someone else saved in between. An AI agent may word the letter (title, addressee, body) and the captions, and may not change what a person stands behind, which it sends back as stored: whether the texts are reviewed (letter.reviewed, which covers the letter, the table's title and its captions: a change an agent makes to any of them is stored as not reviewed), who signs the letter and when (letter.signerName, letter.signerTitle, letter.date) and who signs under the table and when (signature). A letter whose text an agent changes is stored as not reviewed "
    saveTaxAdjustmentDocumentSettings(
      " the tax year of the report, such as 2025 "
      year: Int!
      " the business; omitted = the request's active business, which an explicit one must equal for the write to go through "
      ownerId: UUID
      " the whole settings as a JSON string, shaped like TaxAdjustmentDocumentSettings.settings (read it first and change what you need). Unknown keys are rejected "
      settings: String!
      " the updatedAt of the settings as you read them. When given, the save is refused if the stored settings were changed since, or if the year has none: read them again and repeat your change. Omitted, the save replaces whatever is stored "
      expectedUpdatedAt: DateTime
    ): TaxAdjustmentDocumentSettings!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Starts the settings of a year's printed tax adjustment report (דוח התאמה למס) for a business that has none for that year. They are copied from another year (fromYear, else the latest earlier year that has settings): the letter's text, the captions and who signs are copied, the texts are marked as not reviewed and both dates are cleared. With no year to copy, or when fromStandardText is true, the year starts from a neutral standard letter that names the company, the year and the period's end through variables, with nobody set to sign. Refused when the year already has settings: use saveTaxAdjustmentDocumentSettings to change them "
    initializeTaxAdjustmentDocumentSettings(
      " the tax year to start, such as 2025 "
      year: Int!
      " the business; omitted = the request's active business, which an explicit one must equal for the write to go through "
      ownerId: UUID
      " the year to copy the settings from; it must have saved settings. Omitted = the latest earlier year that has settings, or the standard text when there is none "
      fromYear: Int
      " true = start from the standard text even when an earlier year has settings. Refused together with fromYear "
      fromStandardText: Boolean
    ): TaxAdjustmentDocumentSettings!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Finalizes the printed tax adjustment report (דוח התאמה למס) of a business for one year: computes the document as taxAdjustmentDocument does at that moment and stores it as the year's final copy, with who finalized it and when. The final copy no longer changes with the books or the settings, and it is what taxAdjustmentDocument returns for version FINAL. Also marks step 13 of the year's annual audit as completed. Refused when the year has no settings. When a check of the document is FAIL it is refused unless a reason is given, and the reason is stored. A year that has not ended is refused the same way. Finalizing a year again stores a new final copy; the earlier copies are kept in the server's records, and the replacement is recorded in the audit log. Returns the final copy "
    finalizeTaxAdjustmentDocument(
      " the tax year to finalize, such as 2025 "
      year: Int!
      " the business; omitted = the request's active business, which an explicit one must equal for the write to go through "
      ownerId: UUID
      " why the document is finalized although a check fails, or although the year has not ended yet, in a few words; required only then. Stored with the final copy "
      reason: String
    ): TaxAdjustmentDocument!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
  }

  " Which copy of a year's tax adjustment document to read, and which copy a document is "
  enum TaxAdjustmentDocumentVersion {
    " computed now from the books and the settings; changes when they change "
    DRAFT
    " the copy stored when the year was finalized "
    FINAL
  }

  " The outcome of a check of the tax adjustment document "
  enum TaxAdjustmentDocumentCheckStatus {
    " nothing to fix "
    PASS
    " something to fix before the document is signed "
    FAIL
    " for information: nothing is wrong "
    INFO
  }

  " The kind of a line of the tax adjustment table "
  enum TaxAdjustmentDocumentRowKind {
    " the first line: the profit or loss of the profit and loss statement "
    OPENING
    " a caption with no amount: add, deduct, or the caption of the split by tax rate or by kind of income "
    HEADING
    " an adjustment, under add or under deduct; a deduction prints as a positive amount "
    ITEM
    " the total of the amounts added, or of the amounts deducted "
    SUBTOTAL
    " the taxable income, or the loss for tax "
    TOTAL
    " a part of the taxable income, or of the loss for tax, that is taxed at one rate "
    SPLIT
    " the result of one kind of income, a taxable income or a loss for tax: the bottom lines of a year in which a loss stands beside another kind of income or loss, instead of a TOTAL and its SPLIT "
    BASKET
    " the loss of the year that is carried to the next years, of the kind the line names, as a positive amount; it is part of no total "
    CARRIED
  }

  " The settings of a year's printed tax adjustment report, and what a year with no settings would start from "
  type TaxAdjustmentDocumentSettings {
    " the owner ID and the year, joined with a colon "
    id: ID!
    " the business the report is of "
    ownerId: UUID!
    " the tax year of the report "
    year: Int!
    " The saved settings as a JSON string; null when nothing is saved for the year (start them with initializeTaxAdjustmentDocumentSettings). An object with: version (1); letter { title, addressee (who the letter is to, one line per line of text), body (paragraphs separated by a blank line), signerName, signerTitle, date as yyyy-mm-dd or null, reviewed (true once a person read the letter, the table's title and its captions for this year) }; table { title (empty prints the standard caption), labels: an object of captions that replace the standard ones, by the keys of defaultLabels; one left out prints the standard }; signature { date as yyyy-mm-dd or null, signatories [{ name, title (the role, such as director) }] }. The texts may use the variables {{company}}, {{year}}, {{priorYear}}, {{periodEnd}}, {{priorPeriodEnd}} and {{letterDate}}; the labels incomeAtTaxRate, incomeAtSpecialTaxRate, lossAtTaxRate and lossAtSpecialTaxRate may also use {{rate}}. Write a variable rather than a year or a date, so a text copied to the next year follows it "
    settings: String
    " the latest earlier year that has saved settings: the year initializeTaxAdjustmentDocumentSettings copies from when no fromYear is given. Null when no earlier year has any "
    inheritFromYear: Int
    " the standard Hebrew captions of the table, by the key the settings' table.labels replace them by "
    defaultLabels: [TaxAdjustmentDocumentLabel!]!
    " the standard caption of the table, printed when table.title is empty "
    defaultTableTitle: String!
    " when the year's document was last finalized; null while it was never finalized "
    finalizedAt: DateTime
    " when the year's settings last changed; null when nothing is saved for the year. Pass it as expectedUpdatedAt to saveTaxAdjustmentDocumentSettings "
    updatedAt: DateTime
  }

  " A standard caption of the tax adjustment table "
  type TaxAdjustmentDocumentLabel {
    " the key in the settings' table.labels "
    key: String!
    " the standard Hebrew caption "
    label: String!
  }

  " The tax adjustment report (דוח התאמה למס) of a business for one year, as the document prints "
  type TaxAdjustmentDocument {
    " the owner ID and the year, joined with a colon; the final copy adds :final, so the draft and the final copy of a year are two objects "
    id: ID!
    " the business the report is of "
    ownerId: UUID!
    " the tax year of the report "
    year: Int!
    " DRAFT: computed now from the books. FINAL: the stored copy of a finalized year "
    status: TaxAdjustmentDocumentVersion!
    " when the year's document was last finalized, on the draft as on the final copy; null when the year was never finalized "
    finalizedAt: DateTime
    " why the year was finalized although a check failed or the year had not ended, as typed by whoever finalized it; null when no reason was given or the year is not finalized "
    finalizeReason: String
    " on a draft of a finalized year: whether the document as computed now prints differently from the final copy (a caption, a printed figure, the letter or who signs; the checks do not count). Null when the year is not finalized, and on the final copy itself "
    differsFromFinal: Boolean
    " the end of the tax year: its 31 December "
    periodEnd: TimelessDate!
    " the company the report is of: the same name and registration number the financial statements and form 1214 print "
    company: TaxAdjustmentDocumentCompany!
    " page one: the accountant's covering letter "
    letter: TaxAdjustmentDocumentLetter!
    " page two: the adjustment table "
    table: TaxAdjustmentDocumentTable!
    " who signs under the table, and when "
    signature: TaxAdjustmentDocumentSignature!
    " the checks of the document: letter-reviewed (a person reviewed the letter and the table's captions for this year), letter-text (the letter has a text and every variable has a value), stale-dates (no text names a year or a date that is not the report's), signing (the signer of the letter, the signatories and both dates are set), company (the company has a name), report-warnings (the tax report has no warnings for the year), loss-presentation (every kind of income or loss the tax is computed on apart prints on a line of its own, and no printed total nets a loss against anything else), form-1344 (each loss, and what is carried forward of it, is what the year's form 1344 reports; it fails when a loss is printed and nobody entered the losses of earlier years, row 1 of form 1344: type them there, or 0 when there are none; INFO in a year with no loss printed when form 1344 could not be computed, or when there are losses of earlier years, on form 1344 or known only from the books, that this document does not show), form-6111 (the printed profit is line 100 of the year's form 6111, and the printed taxable income, or the incomes and losses together, is line 500; the form rounds its lines its own way and may hold manual amounts; INFO when the incomes and losses differ from line 500 by rounding alone), adds-up (the profit with the printed adjustments comes to the tax report's taxable income) and shown-sums (every printed total equals the sum of the printed figures that make it up; INFO when the incomes and losses differ from the rows above them by rounding alone, because a loss always prints as form 1344 has it). A FAIL is something to fix before the document is signed "
    checks: [TaxAdjustmentDocumentCheck!]!
  }

  " The company the tax adjustment report is of "
  type TaxAdjustmentDocumentCompany {
    " the company's name as the annual forms print it: the registered name of the year's 1214 profile, else the business's Hebrew name, else its name; empty when none is set "
    name: String!
    " the company's registration number (ח.פ.), the business's tax file number; null when it has none "
    registrationNumber: String
  }

  " The accountant's covering letter of the tax adjustment report, with its variables filled in "
  type TaxAdjustmentDocumentLetter {
    " the letter's caption "
    title: String!
    " who the letter is to, line by line; empty when the settings name nobody "
    addressee: [String!]!
    " the letter's paragraphs, in order "
    paragraphs: [String!]!
    " the accountant or firm that signs the letter; empty when not set "
    signerName: String!
    " the signer's title, such as certified public accountants; empty when not set "
    signerTitle: String!
    " the date of the letter; null when not set "
    date: TimelessDate
  }

  " The adjustment table of the tax adjustment report "
  type TaxAdjustmentDocumentTable {
    " the table's caption "
    title: String!
    " the line under the caption that names the year the report is for "
    subtitle: String!
    " the currency the amounts are in, as the column heading prints it "
    currency: String!
    " the lines that print, in order. An adjustment that rounds to zero is left out, and so are a group with no adjustment and a part of the split that is zero "
    rows: [TaxAdjustmentDocumentRow!]!
  }

  " A line of the tax adjustment table "
  type TaxAdjustmentDocumentRow {
    " the line's key, the same every year: profit, addHeading, deductHeading, an adjustment (rndByRecords, rndForTax, fines, untaxableGifts, businessTripsExcess, salaryExcess, reserves, nontaxableLinkage, donations, priorPeriodAdjustments, securitiesFairValue), addTotal, deductTotal, taxableIncome, splitHeading, incomeAtTaxRate or incomeAtSpecialTaxRate (also when they are a loss), basketsHeading, capitalLoss, businessLossCarried, regularRateLossCarried or capitalLossCarried "
    key: String!
    " what kind of line it is "
    kind: TaxAdjustmentDocumentRowKind!
    " the caption as it prints "
    label: String!
    " the line's amount; null for a heading "
    figure: TaxAdjustmentDocumentFigure
  }

  " An amount of the tax adjustment table, in the business's local currency "
  type TaxAdjustmentDocumentFigure {
    " the exact amount with agorot, as the tax report holds it. Under deduct it is positive, the amount deducted "
    exact: Float!
    " the amount as it prints, in whole shekels, half away from zero "
    shown: Float!
    " the printed text: 1,234 for a positive amount, (1,234) in brackets for a negative one "
    text: String!
  }

  " Who signs under the tax adjustment table "
  type TaxAdjustmentDocumentSignature {
    " the date of the signature; null when not set "
    date: TimelessDate
    " who signs for the company "
    signatories: [TaxAdjustmentDocumentSignatory!]!
  }

  " A person who signs the tax adjustment report for the company "
  type TaxAdjustmentDocumentSignatory {
    " the person's name "
    name: String!
    " the person's role, such as director or manager "
    title: String!
  }

  " A check of the tax adjustment document: one thing that must hold for it to be ready to sign "
  type TaxAdjustmentDocumentCheck {
    " which check it is; see TaxAdjustmentDocument.checks "
    key: String!
    " PASS, FAIL or INFO "
    status: TaxAdjustmentDocumentCheckStatus!
    " the outcome in one sentence "
    message: String!
    " one sentence per thing at fault; empty when the check passes "
    details: [String!]!
  }
`;
