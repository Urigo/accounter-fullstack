import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " The settings of a business's annual financial statements (דוחות כספיים) for one year: the document the auditor signs, with the balance sheet (statement of financial position), the profit and loss statement, the retained earnings movement and the notes. The settings say which rows each statement has, which headings of the year's dynamic report templates each row adds up, the notes and their texts, and who signs. Also tells which earlier year a new year would copy its settings from, and which dynamic report templates the statements are built from. Nothing is computed here: no amounts are returned "
    financialStatementsSettings(
      " the year of the statements, such as 2025 "
      year: Int!
      " the business; omitted = the request's active business. An explicit one must be within your read scope, with you as its owner or accountant "
      ownerId: UUID
    ): FinancialStatementsSettings!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])

    " The annual financial statements (דוחות כספיים) of a business for one year, as the document prints: the balance sheet (מאזן, statement of financial position), the profit and loss statement (דוח רווח והפסד) with the retained earnings movement, the notes (ביאורים), the auditor's report and who signs, with the prior year beside the current one (comparatives), and the checks that say whether the document is ready. By default a draft: computed on every read from the ledger, the year's balance sheet and profit and loss dynamic report templates and the saved settings. With version FINAL, the copy that was stored when the year was finalized (finalizeFinancialStatements), unchanged by later changes to the books or the settings. The prior-year figures are those the prior year's finalized statements printed, once that year is finalized. Null when the year has no settings yet (start them with initializeFinancialStatementsSettings), and for version FINAL when the year is not finalized. Amounts are in the business's local currency "
    financialStatements(
      " the year of the statements, such as 2025: the profit and loss covers the year, the balance sheet is as of its 31 December "
      year: Int!
      " the business; omitted = the request's active business. An explicit one must be within your read scope, with you as its owner or accountant "
      ownerId: UUID
      " DRAFT (the default): the statements as computed now. FINAL: the finalized copy as it was stored, null when the year is not finalized "
      version: FinancialStatementsVersion = DRAFT
    ): FinancialStatements @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Saves the settings of a business's annual financial statements (דוחות כספיים) for one year, in place of what the year had; the year's row is created when it has none. Send the whole settings: rows, notes and texts left out are removed. Refused, with one sentence per problem, when the settings are not shaped as documented on the settings argument, when a key is used twice, or when a key points at a row or a note that does not exist or is of the wrong kind. A finalized copy of the statements is not changed. The save replaces everything, so when the year already has settings expectedUpdatedAt is required, and the save is refused when someone else saved in between. An AI agent may change the rows, their links, the notes' texts and tables and the rest of the settings, and may not change three things a person stands behind, which it sends back as they are stored: whether a note is reviewed (notes.reviewed), the approval (approval: the date and the signatories) and the auditor's report (auditorReport: title, body, signerName, signerTitle, date, signatureLine). A save by an agent that changes one of them is refused with a sentence that names it. A note an agent adds must have reviewed false, and a note whose title or blocks an agent changes is stored with reviewed false, since the review was of the text as it was "
    saveFinancialStatementsSettings(
      " the year of the statements, such as 2025 "
      year: Int!
      " the business; omitted = the request's active business, which an explicit one must equal for the write to go through "
      ownerId: UUID
      " the whole settings as a JSON string, shaped like FinancialStatementsSettings.settings (read it first and change what you need). Unknown keys are rejected "
      settings: String!
      " the updatedAt of the settings as you read them (FinancialStatementsSettings.updatedAt). Required when the year already has settings: a save without it is refused. The save is also refused if the stored settings were changed since, or if the year has none: read them again and repeat your change. Omit it only for a year that has no settings yet. Each save returns the new updatedAt, to pass to the next one "
      expectedUpdatedAt: DateTime
    ): FinancialStatementsSettings!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Starts the settings of a year's annual financial statements (דוחות כספיים) for a business that has none for that year. They are copied from another year (fromYear, else the latest earlier year that has settings), with every note marked as not reviewed and the prior-year overrides, the approval date, the auditor's report date and the template choice cleared; the signatories and the text of the auditor's report are copied as that year has them. With no year to copy, or when fromStandardLayout is true, the year starts from the usual layout of a small Israeli company: the standard Hebrew line names, no texts. Then each row that is not linked yet is linked to the heading of the same name in the year's balance sheet and profit and loss dynamic report templates, when exactly one heading has that name; a statement with no template is left unlinked. Refused when the year already has settings: use saveFinancialStatementsSettings to change them "
    initializeFinancialStatementsSettings(
      " the year to start, such as 2025 "
      year: Int!
      " the business; omitted = the request's active business, which an explicit one must equal for the write to go through "
      ownerId: UUID
      " the year to copy the settings from; it must have saved settings. Omitted = the latest earlier year that has settings, or the standard layout when there is none "
      fromYear: Int
      " true = start from the standard layout of a small Israeli company even when an earlier year has settings, copying no year. Refused together with fromYear. Omitted or false = copy as fromYear says "
      fromStandardLayout: Boolean
    ): FinancialStatementsSettings!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Finalizes the annual financial statements (דוחות כספיים) of a business for one year: computes the document as financialStatements does at that moment and stores it as the year's final copy, with who finalized it and when. The final copy no longer changes with the books or the settings, it is what financialStatements returns for version FINAL, and its figures are the prior-year figures (comparatives) of the next year's statements. Also marks step 12 of the year's annual audit as completed. Refused when the year has no settings. When a check of the document is FAIL it is refused unless a reason is given, and the reason is stored. A year that has not ended (today is not after its 31 December) is refused the same way, unless a reason is given. Finalizing a year again replaces its final copy: the replaced copy is kept in the server's records with who finalized it and when, is no longer what financialStatements returns, and the replacement is recorded in the audit log. Returns the final copy "
    finalizeFinancialStatements(
      " the year to finalize, such as 2025 "
      year: Int!
      " the business; omitted = the request's active business, which an explicit one must equal for the write to go through "
      ownerId: UUID
      " why the statements are finalized although a check fails, or although the year has not ended yet, in a few words; required only then. One reason covers both. Stored with the final copy "
      reason: String
    ): FinancialStatements!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
  }

  " The settings of a business's annual financial statements (דוחות כספיים) for one year, and what a year with no settings would start from "
  type FinancialStatementsSettings {
    " the owner ID and the year, joined with a colon "
    id: ID!
    " the business the statements are of "
    ownerId: UUID!
    " the year of the statements "
    year: Int!
    " The saved settings as a JSON string; null when nothing is saved for the year (start them with initializeFinancialStatementsSettings). An object with: version (1); templates { balanceSheet, profitAndLoss }: dynamic report template names, null for the year's own; statements { balanceSheet, profitAndLoss }: the rows of each statement in print order; retainedEarnings (or null): title, balanceSheetKey (the balance sheet item holding retained earnings), profitKey (the profit and loss row that is the year's result), dividendNodeIds, labels { opening, profit, loss, dividend, closing }; notes; comparatives (auto prints the prior year, none hides it); company { nameOverride }; approval { date as yyyy-mm-dd or null, signatories [{ name, title }] }; auditorReport { title, body, signerName, signerTitle, date }; priorOverrides: by row key, { amount, remark } replacing the prior-year figure with the one that was filed (amount is positive on the row's own side; for retainedEarningsMovement.dividend it is the amount distributed, never negative, and prints in brackets or plain as dividendInBrackets says; remark is optional: with one, the line takes a footnote that prints it; without, no footnote); and optionally titles { document, balanceSheet, profitAndLoss, notes, contents, note, currency } (captions that replace the document's own, such as another name for the balance sheet or באור for the word before a note's number), texts { integralNotesLine } (the line under each statement saying the notes are part of the statements; an empty string prints none) and zeroText { statements, notes } (each 0 or -, how zero prints beside a figure; - when omitted). retainedEarnings also takes dividendInBrackets (true when omitted; false prints the dividend as a plain figure, for a label that says it is deducted) and auditorReport takes signatureLine (true prints a line for the auditor to sign on). A row has kind, key (unique among all rows and note rows) and label (a subtotal may have an empty one). kind heading: a caption. kind item: side (debit or credit, where the amount is positive), nodeIds (IDs of the template nodes it adds up), and optionally labelWhenNegative, splitBySignTo (key of the item or note row of the same statement that takes the accounts whose balance is on the other side), splitBy (only with splitBySignTo: account, the default, moves each account by its own balance; net moves the row's own accounts in a year when its line, its own accounts and its note rows together, is on the other side, and nothing otherwise), noteKey (key of the note that details it), noteRows [{ key, label, nodeIds, splitBySignTo, splitBy }] and alwaysShow. kind subtotal or total: side, optional labelWhenNegative, and terms [{ key, sign: 1 or -1 }] naming items, subtotals or totals of the same statement. A note has key, title, reviewed and blocks, each one of { type text, body }, { type breakdown, itemKey } (the note rows of that item) or { type table, columns, rows } (cells as text; optionally totalRow: true when the last row is the table's total, and headerGroups [{ label, span }], a second header level above the columns whose spans add up to the number of columns) "
    settings: String
    " the latest earlier year that has saved settings: the year initializeFinancialStatementsSettings copies from when no fromYear is given. Null when no earlier year has any "
    inheritFromYear: Int
    " the name of the dynamic report template the balance sheet is built from: the one the settings name, else the year's final template (annual audit step 9), else its working template (step 5). Null when none is chosen "
    balanceSheetTemplateName: String
    " the name of the dynamic report template the profit and loss statement is built from, chosen the same way as the balance sheet's. Null when none is chosen "
    profitAndLossTemplateName: String
    " when the year's statements were finalized, which stores the document as it was computed then; null while they are a draft "
    finalizedAt: DateTime
    " when the year's settings or finalized copy last changed; null when nothing is saved for the year. Pass it as expectedUpdatedAt to saveFinancialStatementsSettings which requires it when the year has settings, so that a save does not overwrite a change made since "
    updatedAt: DateTime
  }

  " Whether a year's financial statements are a draft, computed on every read, or the final copy that was stored "
  enum FinancialStatementsStatus {
    " computed now from the books and the settings; changes when they change "
    DRAFT
    " the copy stored when the year was finalized "
    FINAL
  }

  " Which copy of a year's financial statements to read "
  enum FinancialStatementsVersion {
    " the statements as computed now from the books and the settings "
    DRAFT
    " the copy stored when the year was finalized "
    FINAL
  }

  " Where the prior-year figures (comparatives) of the financial statements come from "
  enum FinancialStatementsPriorSource {
    " the figures the prior year's finalized statements printed; a line they did not print takes its figure from the books, and the prior-year check names it "
    FINALIZED
    " computed from the ledger with this year's templates and settings, because the prior year was not finalized here "
    BOOKS
    " no prior year is shown "
    NONE
  }

  " The kind of a line of the financial statements "
  enum FinancialStatementsRowKind {
    " a caption with no amount, such as current assets "
    HEADING
    " a line that adds up accounts of the books, such as cash or revenues "
    ITEM
    " a sum of lines within a statement, such as total current assets or gross profit "
    SUBTOTAL
    " a closing sum, such as total assets or the profit for the year "
    TOTAL
    " a line of a note's table that details an item "
    NOTE_ROW
  }

  " The outcome of a check of the financial statements "
  enum FinancialStatementsCheckStatus {
    " nothing to fix "
    PASS
    " something to fix before the statements are final "
    FAIL
    " for information: nothing is wrong with the books "
    INFO
  }

  " The annual financial statements (דוחות כספיים) of a business for one year, as the document prints "
  type FinancialStatements {
    " the owner ID and the year, joined with a colon; the final copy adds :final, so the draft and the final copy of a year are two objects "
    id: ID!
    " the version of the document's shape "
    version: Int!
    " the business the statements are of "
    ownerId: UUID!
    " the year of the statements "
    year: Int!
    " DRAFT: computed now from the books. FINAL: the stored copy of a finalized year "
    status: FinancialStatementsStatus!
    " when the year's statements were finalized, on the draft as on the final copy; null when the year was never finalized "
    finalizedAt: DateTime
    " why the year was finalized although a check failed, as typed by whoever finalized it; null when no reason was given or the year is not finalized "
    finalizeReason: String
    " on a draft of a finalized year: whether the document as computed now prints differently from the final copy (a line, a caption, a printed figure, a note, the contents, the auditor's report, the approval or a footnote; the checks do not count, and neither does a figure whose amount is the same and that only rounds to the other whole shekel, as a copy finalized by an earlier rounding method can), so the year would need finalizing again to match. Null when the year is not finalized, and on the final copy itself "
    differsFromFinal: Boolean
    " on a draft of a finalized year: whether it differs from the final copy only by rounding: the same lines with the same exact amounts, some printed at another whole shekel, and differsFromFinal is false. For information: the year need not be finalized again. Null when differsFromFinal is null "
    differsFromFinalByRounding: Boolean
    " the balance sheet date and the end of the profit and loss year: 31 December of the year "
    periodEnd: TimelessDate!
    " the end of the prior year, the date of the comparatives "
    priorPeriodEnd: TimelessDate!
    " the company the statements are of "
    company: FinancialStatementsCompany!
    " the name of the dynamic report template the balance sheet was built from; null when none is chosen, and then its lines have no amounts "
    balanceSheetTemplateName: String
    " the name of the dynamic report template the profit and loss statement was built from; null when none is chosen, and then its lines have no amounts "
    profitAndLossTemplateName: String
    " whether the prior year prints beside the current one (comparatives). False when the settings turn it off, or when the prior year was not finalized and has no figure in the books; every prior amount is then null "
    hasComparatives: Boolean!
    " where the prior-year amounts come from "
    priorSource: FinancialStatementsPriorSource!
    " the Hebrew captions of the document: the standard ones, or those the settings give instead "
    titles: FinancialStatementsTitles!
    " the table of contents: the sections that print, in order "
    contents: [FinancialStatementsSection!]!
    " the balance sheet (מאזן, statement of financial position) as of the end of the year "
    balanceSheet: FinancialStatementsStatement!
    " the profit and loss statement (דוח רווח והפסד, income statement) of the year "
    profitAndLoss: FinancialStatementsStatement!
    " the retained earnings movement (תנועה ביתרת העודפים) printed under the profit and loss: opening balance, the year's profit or loss, the dividend and the closing balance. Null when the settings have none "
    retainedEarnings: FinancialStatementsRetainedEarnings
    " the notes (ביאורים) that print, numbered in order "
    notes: [FinancialStatementsNote!]!
    " the auditor's report (דוח רואה החשבון המבקר); null when the settings have no text for it "
    auditorReport: FinancialStatementsAuditorReport
    " when the statements were approved and who signs them "
    approval: FinancialStatementsApproval!
    " the footnotes the lines refer to by their marker: the remark of each prior-year figure the settings override with a remark, numbered in print order. An override with no remark has no footnote "
    footnotes: [FinancialStatementsFootnote!]!
    " the line that prints under each statement and says the notes are an integral part of the financial statements (הביאורים המצורפים מהווים חלק בלתי נפרד מהדוחות הכספיים), as the settings word it. Null when the settings turn it off with an empty text, when no note prints, and on a final copy stored before the line existed "
    integralNotesLine: String
    " the checks of the document: whether the balance sheet balances, every account is placed, the notes add up and are reviewed. A FAIL is something to fix before the statements are final "
    checks: [FinancialStatementsCheck!]!
  }

  " The company the financial statements are of "
  type FinancialStatementsCompany {
    " the company's name as the statements print it: the name the settings give, else the business's registered Hebrew name, else its name "
    name: String!
    " the company's registration number (ח.פ.), the business's tax file number; null when it has none "
    registrationNumber: String
  }

  " The Hebrew captions of the financial statements: the standard ones, each replaced by the caption the settings give for it "
  type FinancialStatementsTitles {
    " the document's name: דוחות כספיים unless the settings give another "
    document: String!
    " the caption of the balance sheet "
    balanceSheet: String!
    " the caption of the profit and loss statement "
    profitAndLoss: String!
    " the caption of the notes section "
    notes: String!
    " the caption of the table of contents "
    contents: String!
    " the caption of the note column, and the word before a note's number "
    note: String!
    " the currency the amounts are in, as the column headings print it "
    currency: String!
  }

  " A section of the financial statements, as the table of contents lists it "
  type FinancialStatementsSection {
    " auditorReport, balanceSheet, profitAndLoss or notes "
    key: String!
    " the section's caption "
    title: String!
  }

  " One of the two statements: its lines in print order "
  type FinancialStatementsStatement {
    " the lines that print. An item with no amount in either year is left out, and so is a heading with no item under it "
    rows: [FinancialStatementsRow!]!
  }

  " A line of a statement, of the retained earnings movement or of a note's table, with the amount of each year "
  type FinancialStatementsRow {
    " the line's key in the settings, the same every year "
    key: String!
    " heading, item, subtotal, total or a line of a note "
    kind: FinancialStatementsRowKind!
    " the caption as it prints. A line with a second caption for a negative amount (profit / loss) takes it when the current year's amount is negative "
    label: String!
    " the number of the note that details the line; null when it has no note, or its note does not print "
    noteNumber: Int
    " the current year's amount; null for a heading, and when the statement has no template "
    current: FinancialStatementsFigure
    " the prior year's amount (the comparative): the figure the settings override it with, else the one the prior year's finalized statements printed for this line, else computed from the books. Null for a heading, and when the prior year is not shown "
    prior: FinancialStatementsFigure
    " the marker of the footnote that belongs to the line, which a line has when its prior-year figure is overridden with a remark; null when it has none "
    footnote: String
  }

  " An amount of the financial statements "
  type FinancialStatementsFigure {
    " the exact amount with agorot, positive on the line's own side (an asset as a debit, a liability, equity or income as a credit) and negative on the other "
    exact: Float!
    " the amount as it prints, in whole units: rounded from the sum itself, not from exact, and together with the other figures of its column so that every printed total is the sum of the printed figures it adds up; it is always less than one unit away from the sum "
    shown: Float!
    " the printed text: 1,234 for a positive amount, (1,234) in brackets for a negative one, and for zero a dash (-) or, when the settings say so, 0 "
    text: String!
  }

  " The retained earnings movement of the year "
  type FinancialStatementsRetainedEarnings {
    " the caption of the movement "
    title: String!
    " the opening balance, the year's profit or loss, the dividend (a deduction: in brackets, or a plain figure when dividendInBrackets is false; left out when nothing was distributed) and the closing balance "
    rows: [FinancialStatementsRow!]!
    " how the dividend line shows that it is deducted. True, the default: its amount is negative and prints in brackets. False: its amount is positive and prints plain, under a caption that says it is deducted, and the closing balance is still the opening balance plus the result less the dividend "
    dividendInBrackets: Boolean!
  }

  " A note (ביאור) of the financial statements "
  type FinancialStatementsNote {
    " the note's key in the settings "
    key: String!
    " the note's number in this document; the lines of the statements refer to it "
    number: Int!
    " the note's caption "
    title: String!
    " what the note holds, in order: texts, typed tables and breakdowns of an item "
    blocks: [FinancialStatementsNoteBlock!]!
  }

  " A part of a note: a text, a table typed by a person, or the breakdown of a statement item "
  union FinancialStatementsNoteBlock =
    | FinancialStatementsTextBlock
    | FinancialStatementsTableBlock
    | FinancialStatementsBreakdownBlock

  " A text of a note, with its variables (company, year, dates) filled in "
  type FinancialStatementsTextBlock {
    " the paragraphs, in order "
    paragraphs: [String!]!
  }

  " A table of a note that a person typed, cell by cell "
  type FinancialStatementsTableBlock {
    " the column captions "
    columns: [String!]!
    " the rows of the table, each with one text per column. Named apart from the rows of a breakdown, so one query can ask for both kinds of block "
    tableRows: [[String!]!]!
    " whether the last of tableRows is the table's total row, to print set apart from the rows above it; false when the table has none "
    totalRow: Boolean!
    " a second header level printed above the column captions, left to right in the order of the columns: each caption spans a number of columns, and the spans add up to the number of columns. Empty when the table has one header level "
    headerGroups: [FinancialStatementsTableHeaderGroup!]!
  }

  " A caption of the upper header level of a note's typed table, over one or more columns "
  type FinancialStatementsTableHeaderGroup {
    " the caption; may be empty over columns that have no group "
    label: String!
    " how many columns the caption spans, counted from where the previous group ends "
    span: Int!
  }

  " The breakdown of a statement item in its note: the lines that make it up, with both years "
  type FinancialStatementsBreakdownBlock {
    " the lines that make up the item; one with no amount in either year is left out "
    rows: [FinancialStatementsRow!]!
    " the item's own amount, which the lines add up to "
    total: FinancialStatementsRow!
  }

  " The auditor's report printed before the statements "
  type FinancialStatementsAuditorReport {
    " the report's caption "
    title: String!
    " the report's text, with its variables filled in "
    paragraphs: [String!]!
    " the auditor or firm that signs the report "
    signerName: String!
    " the signer's title, such as certified public accountants "
    signerTitle: String!
    " the date of the report; null when not set "
    date: TimelessDate
    " whether a line for the auditor's signature prints under the report, above the signer's name; false unless the settings ask for it "
    signatureLine: Boolean!
  }

  " The approval of the financial statements "
  type FinancialStatementsApproval {
    " the date the statements were approved on; null when not set "
    date: TimelessDate
    " who signs the statements for the company "
    signatories: [FinancialStatementsSignatory!]!
  }

  " A person who signs the financial statements for the company "
  type FinancialStatementsSignatory {
    " the person's name "
    name: String!
    " the person's role, such as director "
    title: String!
  }

  " A footnote of the financial statements "
  type FinancialStatementsFootnote {
    " the mark the lines refer to it by "
    marker: String!
    " the footnote's text "
    text: String!
  }

  " A check of the financial statements: one thing that must hold for the document to be right "
  type FinancialStatementsCheck {
    " links (every linked template node exists, no account is claimed twice), all-placed (every account with a balance sits under a line), balance-sheet-equal (the debit side items equal the credit side items, total assets and total liabilities and equity each come to the items of their side and print the same figure, and the ledger itself balances to under one shekel), retained-earnings (the movement ends at the balance sheet's retained earnings), opening-retained-earnings (the retained earnings open the year at the balance the prior year closed with, in the finalized statements of that year or else in the books), profit-equals-ledger (the year's result equals the ledger's profit and loss accounts), note-totals (each note breakdown adds up to its item), prior-year (the prior year was finalized, and its figures are the ones printed here and add up), notes-reviewed (the notes are reviewed, the texts complete and no typed table is left without rows; it is INFO, and lists them, when all that is left is years typed by hand other than the year of the statements) or shown-sums (every printed total is the sum of the printed figures it adds up; it fails where a column still does not add up) "
    key: String!
    " PASS, FAIL or INFO "
    status: FinancialStatementsCheckStatus!
    " the outcome in one sentence, with the difference when amounts do not agree "
    message: String!
    " one sentence per account, line or note at fault; empty when the check passes "
    details: [String!]!
  }
`;
