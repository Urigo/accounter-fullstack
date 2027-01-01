import type { Note } from '@accounter/yoga-plugin-agent-api';

/**
 * Domain knowledge that no single type or field owns: how the pieces fit together. Anything that
 * is about one type or field belongs in that definition's description instead, where search and
 * every other schema consumer finds it.
 *
 * A note is plain sentences, at most 700 characters, with a title that carries the words a caller
 * would search for. Names in a note (`chargesMissingInfo`, `regenerateLedger`) are catalog
 * operations unless they are written as a schema coordinate.
 */
export const notes: readonly Note[] = [
  {
    id: 'charge-anatomy',
    title: 'What a charge is: transactions, documents, ledger records and misc expenses',
    body:
      'A charge is one business event of one owning business, such as a purchase and its payment. ' +
      'It groups four kinds of records. Transactions are the bank or card movements, as the bank ' +
      'reported them. Documents are the papers: invoices, receipts, credit invoices, proformas. ' +
      'Ledger records are the double-entry lines generated from the charge, never typed in by ' +
      'hand. Misc expenses are hand-entered ledger entries for amounts that no transaction or ' +
      'document carries. A transaction or misc expense belongs to exactly one charge; a document ' +
      'to one or none. The counterparty, amount and dates of a charge are derived from these ' +
      'records, not stored on it.',
  },
  {
    id: 'missing-info',
    title: 'Missing info: why a charge is incomplete and how to fix each reason',
    body:
      'A charge is incomplete while validationData.missingInfo is not empty. The reasons: ' +
      'COUNTERPARTY (no single other party: set it on the transactions or documents), ' +
      'TRANSACTIONS (no transaction, or one without a counterparty or a debit date), DOCUMENTS ' +
      '(no invoice or receipt, or a document with missing fields), VAT (the documents carry no ' +
      'VAT), DESCRIPTION, TAGS and TAX_CATEGORY. The rules depend on the charge type, and a ' +
      'reason is reported only where it is required: internal transfers, payroll and financial ' +
      'charges need less. A charge that really needs no documents or no VAT can be marked ' +
      'optionalDocuments or optionalVAT with updateCharge. List them with chargesMissingInfo.',
  },
  {
    id: 'closing-a-month',
    title: 'Closing a month: what to check before the books of a period are done',
    body:
      'For one business and one month, in order. chargesMissingInfo with the first and last day ' +
      'of the month lists its incomplete charges and why. uncategorizedTransactionGroups shows ' +
      'bank transactions with no counterparty. chargesLedgerStatus says which ledgers are out of ' +
      'date (DIFF) or INVALID; regenerateLedger fixes the first kind. vatReportSummary gives the ' +
      'VAT totals and its own missingInfo, which can differ: chargesMissingInfo needs every ' +
      'document date of a charge (else transaction event date) in the month, the report adds ' +
      'charges with an invoice VAT-dated in it and omits business trip charges. ' +
      'accountantApprovalCounts gives the review progress. Each is one call; add reduce to count ' +
      'or total.',
  },
  {
    id: 'charge-types',
    title: 'Charge types: common, conversion, payroll, internal transfer, dividend, financial',
    body:
      'The type of a charge decides how its ledger is generated and which info it needs. Read ' +
      'it from __typename (CommonCharge, FinancialCharge, ...): a charge has no type field. ' +
      'COMMON is ordinary income or expense. Without a stored type one is derived per read: ' +
      'INTERNAL when its transactions are on more than one account, and VAT, DIVIDEND, ' +
      'CREDITCARD_BANK, BANK_DEPOSIT or FOREIGN_SECURITIES from well-known businesses. ' +
      'CONVERSION and PAYROLL are never derived: set them with updateCharge fields.type. ' +
      'FINANCIAL is accounting-only, with no bank transactions, made by the generate mutations:' +
      ' it is refused on a charge with transactions. Bank fees alone are COMMON on the general ' +
      'fees category.',
  },
  {
    id: 'business-scope',
    title: 'Business scope: which businesses a request reads and which one it writes to',
    body:
      'A user can belong to several businesses. The X-Business-Scope request header, a list of ' +
      'business ids that the adapter sets from the business you name, narrows what a request ' +
      'reads. Without it the request reads every business the caller belongs to; an id outside ' +
      'the memberships is refused with FORBIDDEN, and an API key is pinned to its one business. ' +
      'So a read can span businesses, and ownerId tells the rows apart. A write goes to one ' +
      'business: the single one in scope; with several, the primary business when it is among ' +
      'them, else the first listed. The local currency, ledger lock and admin context are per ' +
      'business, so scope a request to one business before writing. See myBusinesses.',
  },
  {
    id: 'dates',
    title: 'Dates: event date, debit date, document date, invoice date and value date',
    body:
      'Dates are YYYY-MM-DD with no time zone. A transaction has an event date, when the ' +
      'purchase happened, and a debit date (effectiveDate), when the money moved. A document has ' +
      'its document date and can have a VAT report date override. A ledger record has an invoice ' +
      'date (accrual: periods are cut on it) and a value date (cash). The main date of a charge ' +
      'is its earliest document date, else its earliest transaction event date. In ChargeFilter, ' +
      'fromDate and toDate keep the charges that belong to a period, by that main date, and ' +
      'leave out charges that have neither. fromAnyDate and toAnyDate test overlap: a charge ' +
      'whose dates span the period matches, even with no date inside it.',
  },
  {
    id: 'money-signs',
    title: 'Money: amounts, currencies and what the sign means',
    body:
      'Money is a FinancialAmount: raw, a number, and currency; formatted is for display only. ' +
      'What a sign means depends on the field. A transaction amount is positive for money in and ' +
      'negative for money out. The totalAmount of a charge is positive for income and negative ' +
      'for an expense. A document amount is the total including VAT and always positive: the ' +
      'owner as creditor means income, as debtor an expense. A ledger record carries debit and ' +
      'credit amounts in its original currency and in the local currency of the owning business; ' +
      'add up the local-currency ones, never across currencies. In ledgerBalances total is ' +
      'credit minus debit.',
  },
  {
    id: 'accountant-approval',
    title: 'Accountant approval: APPROVED, PENDING, UNAPPROVED and what resets it',
    body:
      'Each charge has an accountant status. UNAPPROVED: never reviewed. APPROVED: an accountant ' +
      'signed off. PENDING: it was approved and its data changed since, so it needs another ' +
      'look. The drop from APPROVED to PENDING is automatic: when the transactions, documents, ' +
      'misc expenses or ledger records of the charge change, when it is merged, and when ' +
      'updateCharge changes its type, tax category, VAT or document flags, business trip or year ' +
      'spread. Changing the tags or the description does not reset it, and neither does an ' +
      'update that sets accountantApproval itself. Approve with setChargesAccountantApproval; ' +
      'count the statuses of a period with accountantApprovalCounts.',
  },
  {
    id: 'moving-between-charges',
    title: 'Moving a transaction or document to another charge: split, regroup and merge',
    body:
      'To move bank transactions to another charge call updateTransactions with ' +
      'fields.chargeId; to move a document call updateDocument with fields.chargeId. The ' +
      'all-zero UUID (00000000-0000-0000-0000-000000000000) as chargeId creates a new charge: ' +
      'one for all the listed transactions, or one for the document. A move that would leave a ' +
      'charge with no transactions, documents or misc expenses is refused, as the empty charge ' +
      'would be deleted; one with discussions of its own is kept. To join two whole charges use ' +
      'mergeCharges, which asks for a confirmation: the merged charges are deleted and the base ' +
      'charge keeps its own description and tags. Run regenerateLedger on every charge involved ' +
      'afterwards.',
  },
  {
    id: 'ledger-regeneration',
    title: 'Ledger regeneration and validity: VALID, DIFF, INVALID and the ledger lock',
    body:
      'Ledger records are generated from a charge and stored. Changing the charge does not update ' +
      'them: run regenerateLedger. chargesLedgerStatus compares the stored records with a fresh ' +
      'generation: VALID when they match, DIFF when they differ (regenerate), INVALID when the ' +
      'generation fails, reports errors or does not balance (fix the charge first; the errors say ' +
      'what is wrong). NOT_CHECKED says nothing: the request read several businesses, so read the ' +
      'charge again with only its own in scope. A regenerate that returned a Ledger proves it only ' +
      'when isBalanced is true and validate.errors is empty. Records up to the ledger lock ' +
      'date never change: regenerating posts changes after it.',
  },
  {
    id: 'vat-report',
    title: 'VAT report: how the monthly report is built and how to read it',
    body:
      'The VAT report covers one business and one calendar month. It has one row per document, ' +
      'not per charge: the invoices, invoice-receipts and credit invoices whose VAT date (the ' +
      'VAT report date override, else the document date) is in the month. income is output VAT, ' +
      'where the business is the creditor; expenses is input VAT, where it is the debtor, and ' +
      'only documents with a VAT amount appear there. summary holds the totals as filed; ' +
      'totalVat is positive to pay and negative to receive. missingInfo lists charges of the ' +
      'month that fail validation, otherCharges valid charges that gave no row. See vatReport ' +
      'and vatReportSummary.',
  },
  {
    id: 'uploads',
    title: 'Uploading documents: attaching an invoice or receipt file to a charge',
    body:
      'An agent attaches files by URL with uploadDocumentsFromUrls: the server downloads each ' +
      'PDF or image (Google Drive file links work too), stores it and reads it with OCR to fill ' +
      'in the type, date, amounts and parties. Pass isSensitive false to get OCR: true or ' +
      'omitted stores the file UNPROCESSED with no data. With a chargeId the documents join that ' +
      'charge; without one a single new charge is created for the batch. Results come one per ' +
      'URL, in order. A file on your own disk: upload it with the curlCommand of ' +
      'createDocumentUploadTarget, then pass its fileUrl as a URL (stored once, not twice). ' +
      'Afterwards check what OCR read, fix it with updateDocument and run regenerateLedger.',
  },
  {
    id: 'duplicate-documents',
    title: 'Duplicate documents: the same invoice or receipt stored or booked twice',
    body:
      'Every document has possibleDuplicates: the other documents of the same business that look ' +
      'like the same paper, each with its reasons. SAME_FILE: the same file stored twice. ' +
      'SAME_SERIAL_NUMBER: the same issuer, kind and serial number. SAME_AMOUNT_AND_DATE: the ' +
      'same issuer, kind, total, currency and date, where one of the two has no serial number. A ' +
      'receipt is never matched with its invoice, nor a credit invoice or proforma with a tax ' +
      'invoice. An upload is never refused as a duplicate: the file is stored again and the new ' +
      'document lists the earlier one. An invoice booked twice claims its VAT twice, so tell the ' +
      'user, who decides which to keep. Delete one with deleteDocument only when they ask.',
  },
  {
    id: 'tags-tax-categories-sort-codes',
    title: 'Tags, tax categories and sort codes: three kinds of category',
    body:
      'Tags are free labels the user puts on charges, arranged in a tree; a charge can carry ' +
      'several, and one with no tags is reported as missing info. A tax category is a ' +
      'bookkeeping account (revenue, expense, VAT, reserves) that ledger records post to: a ' +
      'charge uses its own tax category when set, otherwise the default one of its counterparty. ' +
      'A sort code is the numeric chart-of-accounts group that businesses and tax categories are ' +
      'reported under in financial reports, with an IRS code for annual filings. Filters and ' +
      'updates take tag ids, tax category ids and sort code keys, never names: look them up with ' +
      'listTags, listTaxCategories and listSortCodes.',
  },
  {
    id: 'business-client-counterparty',
    title: 'Business, owner, counterparty, client and financial entity',
    body:
      'A business is any real party: your own companies and every supplier, customer, employee ' +
      'or institution. The owner of a charge, document or transaction is the business whose ' +
      'books it belongs to (ownerId), one of yours. The counterparty is the other party: ' +
      'on a transaction the user assigns it, on a document it is the creditor or debtor that is ' +
      'not the owner, and on a charge it is derived from those and cannot be set directly. A ' +
      'client is a business you sell to, with billing emails and contracts; its id is the ' +
      'business id. A financial entity is a business or a tax category: either can sit on a side ' +
      'of a ledger record. In ChargeFilter, byOwners is your business and byBusinesses the other ' +
      'party.',
  },
  {
    id: 'agent-writes',
    title: 'Agent writes: allowed mutations, confirming destructive ones, dry run and atomic',
    body:
      'A request from an agent runs a mutation only when the field is marked @agent in the ' +
      'schema. One marked @agent(destructive: true) is not applied the first time: the response ' +
      'is a preview with nothing saved, an error with code AGENT_CONFIRMATION_REQUIRED and a ' +
      'confirmation token in its extensions. Show the user what will change, then send the same ' +
      'operation and variables again with the token; it expires after a few minutes. Any ' +
      'mutation can be tried with the @dryRun operation directive (run, then rolled back) or ' +
      'made all-or-nothing with @atomic, except those marked external: true, whose effects ' +
      'outside the database cannot be undone; a destructive external one is confirmed without a ' +
      'preview.',
  },
  {
    id: 'discussions',
    title: 'Discussions: comments, notes and open issues on charges, documents and transactions',
    body:
      'A discussion is a comment thread on one charge, document or transaction. A NOTE explains ' +
      'a decision; an ISSUE is a question or work that stays open until a member resolves it. ' +
      'One on a document or transaction follows it when it moves, so a charge shows its own and ' +
      'those of the items it holds now (Charge.discussions); a deleted document leaves its ' +
      'discussions on its charge. List or search them with searchDiscussions. An assistant can start one and reply (startDiscussion, ' +
      'replyToDiscussion), marked as written by it for the member; it cannot resolve, reopen, ' +
      'change the kind, edit or remove. Text that an assistant wrote reads WITHHELD to assistants ' +
      'and is not searched for them.',
  },
  {
    id: 'paging',
    title: 'Paging: cursor connections, zero-based pages and lists with no paging',
    body:
      'Query.charges is a cursor connection: ask for first rows (up to 500), then pass ' +
      'pageInfo.endCursor as after while hasNextPage; totalCount is the whole match, and ' +
      'first: 0 returns it alone (several counts fit in one query under aliases). ' +
      'Query.allCharges, allBusinesses and securityExecutions take limit and a zero-based page ' +
      'and report pageInfo.totalPages and totalRecords; uncategorizedTransactionGroups takes ' +
      'limit and offset. Many lists have no paging and return every match: transactions, ' +
      'documents, ledger balances and statements, tags, tax categories, clients. Bound those ' +
      'with dates, ids or filters. Query.ledgerRecordsByFilters only has a limit.',
  },
  {
    id: 'errors',
    title: 'Errors: CommonError results versus GraphQL errors',
    body:
      'Failures arrive in two ways. Many mutations return a union with CommonError: an expected ' +
      'failure comes back inside data, with a message and nothing in errors, so select ' +
      '__typename and the CommonError message and check them before reporting success. Other ' +
      'failures are GraphQL errors with extensions.code, such as BAD_USER_INPUT, NOT_FOUND or ' +
      'FORBIDDEN; on an agent request a validation error also carries extensions.hint, the ' +
      'definition of the type it is about. Result lists, as from regenerateLedger or an upload, ' +
      'are positional: one entry per input, each a success or a CommonError. Several mutations ' +
      'write in more than one step, so after an error read the data again before retrying.',
  },
  {
    id: 'financial-statements',
    title: 'Annual financial statements: how templates, settings and the printed document fit',
    body:
      'The annual financial statements (דוחות כספיים) of a business and year are built on every ' +
      'read from three things. The dynamic report templates of the balance sheet and of the ' +
      'profit and loss say which accounts sit under which heading. The settings ' +
      '(financialStatementsSettings, saved with saveFinancialStatementsSettings) hold the layout: ' +
      'rows linked to template headings, notes, texts and who signs. The ledger gives the ' +
      'amounts, the same sums the dynamic report shows. annualFinancialStatements returns the ' +
      'document with the prior year beside it and its checks. A failing check names the account, ' +
      'row or note to fix in the settings, the template or the books; then read again.',
  },
  {
    id: 'financial-statements-finalizing',
    title: 'Finalizing financial statements, and where the prior-year figures come from',
    body:
      'finalizeAnnualFinancialStatements stores the document of a year as its final copy ' +
      '(annualFinancialStatements with version FINAL), which later changes to the books or the ' +
      'settings do not touch; differsFromFinal on the draft says when they have. The prior-year ' +
      'figure of a row is, in this order: the override in the settings (with a footnote when ' +
      'it has a remark), the figure the final copy of the prior year printed for the same row key, or ' +
      'the books when that year is not finalized (priorSource BOOKS, and the prior-year check ' +
      'fails). So finalize the years in order, earliest first. A year that has not ended is ' +
      'refused unless a reason is given, as a year with a failing check is.',
  },
];
