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
  }

  extend type Mutation {
    " Saves the settings of a business's annual financial statements (דוחות כספיים) for one year, in place of what the year had; the year's row is created when it has none. Send the whole settings: rows, notes and texts left out are removed. Refused, with one sentence per problem, when the settings are not shaped as documented on the settings argument, when a key is used twice, or when a key points at a row or a note that does not exist or is of the wrong kind. A finalized copy of the statements is not changed "
    saveFinancialStatementsSettings(
      " the year of the statements, such as 2025 "
      year: Int!
      " the business; omitted = the request's active business, which an explicit one must equal for the write to go through "
      ownerId: UUID
      " the whole settings as a JSON string, shaped like FinancialStatementsSettings.settings (read it first and change what you need). Unknown keys are rejected "
      settings: String!
    ): FinancialStatementsSettings!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Starts the settings of a year's annual financial statements (דוחות כספיים) for a business that has none for that year. They are copied from another year (fromYear, else the latest earlier year that has settings), with every note marked as not reviewed and the prior-year overrides, the approval date, the auditor's report date and the template choice cleared. With no year to copy, the year starts from the usual layout of a small Israeli company: the standard Hebrew line names, no texts. Then each row that is not linked yet is linked to the heading of the same name in the year's balance sheet and profit and loss dynamic report templates, when exactly one heading has that name; a statement with no template is left unlinked. Refused when the year already has settings: use saveFinancialStatementsSettings to change them "
    initializeFinancialStatementsSettings(
      " the year to start, such as 2025 "
      year: Int!
      " the business; omitted = the request's active business, which an explicit one must equal for the write to go through "
      ownerId: UUID
      " the year to copy the settings from; it must have saved settings. Omitted = the latest earlier year that has settings, or the standard layout when there is none "
      fromYear: Int
    ): FinancialStatementsSettings!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
  }

  " The settings of a business's annual financial statements (דוחות כספיים) for one year, and what a year with no settings would start from "
  type FinancialStatementsSettings {
    " the owner ID and the year, joined with a colon "
    id: ID!
    " the business the statements are of "
    ownerId: UUID!
    " the year of the statements "
    year: Int!
    " The saved settings as a JSON string; null when nothing is saved for the year (start them with initializeFinancialStatementsSettings). An object with: version (1); templates { balanceSheet, profitAndLoss }: dynamic report template names, null for the year's own; statements { balanceSheet, profitAndLoss }: the rows of each statement in print order; retainedEarnings (or null): title, balanceSheetKey (the balance sheet item holding retained earnings), profitKey (the profit and loss row that is the year's result), dividendNodeIds, labels { opening, profit, loss, dividend, closing }; notes; comparatives (auto prints the prior year, none hides it); company { nameOverride }; approval { date as yyyy-mm-dd or null, signatories [{ name, title }] }; auditorReport { title, body, signerName, signerTitle, date }; priorOverrides: by row key, { amount, remark } replacing the prior-year figure. A row has kind, key (unique among all rows and note rows) and label. kind heading: a caption. kind item: side (debit or credit, where the amount is positive), nodeIds (IDs of the template nodes it adds up), and optionally labelWhenNegative, splitBySignTo (key of the item or note row of the same statement that takes the accounts whose balance is on the other side), noteKey (key of the note that details it), noteRows [{ key, label, nodeIds, splitBySignTo }] and alwaysShow. kind subtotal or total: side, optional labelWhenNegative, and terms [{ key, sign: 1 or -1 }] naming items, subtotals or totals of the same statement. A note has key, title, reviewed and blocks, each one of { type text, body }, { type breakdown, itemKey } (the note rows of that item) or { type table, columns, rows } (cells as text) "
    settings: String
    " the latest earlier year that has saved settings: the year initializeFinancialStatementsSettings copies from when no fromYear is given. Null when no earlier year has any "
    inheritFromYear: Int
    " the name of the dynamic report template the balance sheet is built from: the one the settings name, else the year's final template (annual audit step 9), else its working template (step 5). Null when none is chosen "
    balanceSheetTemplateName: String
    " the name of the dynamic report template the profit and loss statement is built from, chosen the same way as the balance sheet's. Null when none is chosen "
    profitAndLossTemplateName: String
    " when the year's statements were finalized, which stores the document as it was computed then; null while they are a draft "
    finalizedAt: DateTime
    " when the year's settings or finalized copy last changed; null when nothing is saved for the year "
    updatedAt: DateTime
  }
`;
