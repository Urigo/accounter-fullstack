import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Charges whose stored ledger records differ from a fresh generation, or whose generation fails: the charges that need regenerateLedgerRecords. A charge with records frozen by the ledger lock is checked for what a regeneration would post after the lock date. Costly: it generates the ledger of every candidate charge. The result is a stream of progress items; an item carries a charge only when that charge has changes. Every ChargeFilter field applies, as in allCharges; fromAnyDate is raised to the ledger lock date when earlier. "
    chargesWithLedgerChanges(
      " Which charges to check. Omitted: every charge after the ledger lock "
      filters: ChargeFilter
      " Check only this many charges, from the start of the filtered list. Omitted: all of them "
      limit: Int
    ): [ChargesWithLedgerChangesResult!]! @requiresAuth
    " Whether the ledger of the request's business can be locked up to a date (lockLedgerRecords makes the same check): lists the charges that block it. Costly: it generates the ledger of every charge with a date on or before the date and one on or after the current lock date, so it can take a while on a full year "
    ledgerLockReadiness(" The last day to be locked " date: TimelessDate!): LedgerLockReadiness!
      @requiresAuth
    " Ledger records of the request's primary business whose invoice date is within the range (both ends inclusive), oldest invoice date first. Not paginated. For other businesses, value dates, entities or charges use ledgerRecordsByFilters "
    ledgerRecordsByDates(
      " First invoice date to include. Later than toDate is an error "
      fromDate: TimelessDate!
      " Last invoice date to include "
      toDate: TimelessDate!
    ): [LedgerRecord!]! @requiresAuth
    " The ledger records that debit or credit one business or tax category "
    ledgerRecordsByFinancialEntity(financialEntityId: UUID!): [LedgerRecord!]!
      @requiresAuth
      @deprecated(reason: "use ledgerRecordsByFilters")
    " Search ledger records (double-entry bookkeeping lines) by a combination of date, financial entity, owner and charge filters, all of which must match. Use it for an account card of a business or tax category, or for the ledger of a period. At most filters.limit records are returned (10000 by default), oldest first unless filters.newestFirst. A from date later than its to date is an error. "
    ledgerRecordsByFilters(
      " Omitted: every readable ledger record, up to the default limit "
      filters: LedgerRecordsFilters
    ): [LedgerRecord!]! @requiresAuth
  }

  extend type Mutation {
    " Regenerates the ledger records of one or more charges from their current transactions, documents and misc expenses, and stores the result: stored records that differ are replaced, missing ones added, surplus ones deleted. Run it after changing a charge, or for the charges chargesWithLedgerChanges reports. Returns one result per charge, in order: a Ledger, or a CommonError when the charge is not found or its generation fails. Records frozen by the ledger lock are never changed: what the generation changes about them is posted as new records dated the day after the lock date, a reversal of each frozen record it no longer produces and each record no frozen one books. The description of a reversal starts with 'Storno', and that of a record posted for a closed period (also one that was reopened) with 'Storno correction'. One failure does not stop the others. A salary charge with no salary records, whose month's payroll pays exactly what the charge paid (SalaryCharge.calculatedPayroll is MATCHES), gets that payroll first, which finalizes the month. Only the business owner or the accountant can do that, in the app: for an agent such a charge answers a CommonError and nothing is stored for it. The salary charges of one call that have no salary records are generated oldest month first, because each month's payroll is calculated from the earlier months of its tax year. While one of those months is missing (EARLIER_MONTH_MISSING), a charge that its month's payroll pays exactly answers a CommonError that names the missing month, and nothing is stored for it. A charge whose ledger changed drops from APPROVED to PENDING accountant status. When records changed, the returned records are only the replaced and added ones, not re-read after the write: query the charge's ledger for the stored result. "
    regenerateLedgerRecords(chargeIds: [UUID!]!): [GeneratedLedgerRecords!]!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent
    " Locks the ledger up to a date, to close a bookkeeping period: stores the date as the ledger lock of the request's business and marks that business's ledger records with an invoice date or value date on or before it as locked. Nothing dated on or before the lock date can be written afterwards, and marked records can never be changed or deleted. A charge with marked records is not closed: a later change to it is posted by regenerateLedgerRecords as new records dated after the lock date. Marked records stay marked even if the period is reopened. The lock only moves forward: an earlier date is refused (use unlockLedger), and the current date is a no-op. Refused, with extensions.code LEDGER_LOCK_BLOCKED and the charge ids in extensions.chargeIds, while a charge dated on or before the date has no ledger, a ledger that differs from a fresh generation, a ledger that fails to generate, or is a year-end charge that is still an estimate: see ledgerLockReadiness, fix or regenerate those charges, or pass overrideReason to lock anyway. Costly for the same reason as ledgerLockReadiness. The date, the marks and an audit log entry are written in one transaction. "
    lockLedgerRecords(
      " The last locked day "
      date: TimelessDate!
      " Lock even though charges block it (see ledgerLockReadiness), for this written reason. The reason and the blocking charges are kept in the audit log "
      overrideReason: String
    ): Boolean!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
      @agent(destructive: true)
    " Reopens a closed period: moves the ledger lock date of the request's business back to an earlier date, and logs who, when, from, to and why. Entries such as audit adjustments can then be posted in the reopened period; records already marked locked stay locked. Not open to agents "
    unlockLedger(
      " The new last locked day, before the current lock date "
      date: TimelessDate!
      " Why the period is reopened, kept in the audit log "
      reason: String!
    ): Boolean! @requiresAuth @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " the account slots a ledger record holds financial entities in "
  enum LedgerRecordAccount {
    " primary debit side: where value goes to, such as the expense category. Always present "
    DEBIT_ACCOUNT_1
    " optional second debit side: the split-out portion, most often input VAT on a purchase "
    DEBIT_ACCOUNT_2
    " primary credit side: where value comes from, such as the supplier or revenue. Always present "
    CREDIT_ACCOUNT_1
    " optional second credit side: the split-out portion, typically output VAT on a sale or withheld tax "
    CREDIT_ACCOUNT_2
  }

  " filters for ledger records search "
  input LedgerRecordsFilters {
    " only records with invoice date on/after this date "
    fromInvoiceDate: TimelessDate
    " only records with invoice date on/before this date "
    toInvoiceDate: TimelessDate
    " only records with value date on/after this date "
    fromValueDate: TimelessDate
    " only records with value date on/before this date "
    toValueDate: TimelessDate
    " only records where the invoice date OR the value date is on/after this date "
    fromAnyDate: TimelessDate
    " only records where the invoice date OR the value date is on/before this date "
    toAnyDate: TimelessDate
    " only records referencing any of these financial entities "
    financialEntityIds: [UUID!]
    " which account slots financialEntityIds are matched against. defaults to all of them "
    financialEntityAccounts: [LedgerRecordAccount!]
    " only records owned by any of these businesses "
    ownerIds: [UUID!]
    " only records belonging to any of these charges "
    chargeIds: [UUID!]
    " cap the number of returned records. defaults to 10000 "
    limit: Int
    " return the newest records first (invoice date, value date, id descending), so a capped result leaves out the oldest. defaults to false: oldest first "
    newestFirst: Boolean
  }

  " A double-entry bookkeeping line: an atomic movement of funds, generated from a charge and never hand-entered. It has up to two debit and two credit slots; slot 2 holds the split-out portion of the same entry, such as VAT or withholding tax. To fix a record, fix its charge and call regenerateLedgerRecords "
  type LedgerRecord {
    id: UUID!
    " the business owning the record "
    ownerId: UUID
    " the charge the record belongs to "
    chargeId: UUID!
    " debit slot 1 amount in the record's original currency; null when the record has no original-currency amount for it "
    debitAmount1: FinancialAmount
    " debit slot 2 amount in the record's original currency; null when the slot is unused "
    debitAmount2: FinancialAmount
    " credit slot 1 amount in the record's original currency; null when the record has no original-currency amount for it "
    creditAmount1: FinancialAmount
    " credit slot 2 amount in the record's original currency; null when the slot is unused "
    creditAmount2: FinancialAmount
    " debit slot 1 amount in the local currency of the owning business. Aggregate on the local-currency amounts, never across original currencies "
    localCurrencyDebitAmount1: FinancialAmount!
    " debit slot 2 amount in local currency; null when the slot is unused "
    localCurrencyDebitAmount2: FinancialAmount
    " credit slot 1 amount in the local currency of the owning business "
    localCurrencyCreditAmount1: FinancialAmount!
    " credit slot 2 amount in local currency; null when the slot is unused "
    localCurrencyCreditAmount2: FinancialAmount
    " the accrual / recognition date: when the obligation arose. Accounting periods are cut on it "
    invoiceDate: TimelessDate!
    " the cash / settlement date: when the money actually moved "
    valueDate: TimelessDate!
    description: String
    " what the record was generated from. For a record made from a document: the document's serial number. For a record made from a bank or card transaction: the transaction's origin key, an internal key of the source row. That key is neither Transaction.id nor Transaction.referenceKey and Transaction does not expose it, so it cannot be used to look the transaction up "
    reference: String
  }

  " a ledger record as generating the charge's ledger again would write it; it is not stored, so it has no id of its own "
  type ProposedLedgerRecord {
    " the stored record this one would replace; null for a record that would be added "
    replacesRecordId: UUID
    debitAmount1: FinancialAmount
    debitAmount2: FinancialAmount
    creditAmount1: FinancialAmount
    creditAmount2: FinancialAmount
    localCurrencyDebitAmount1: FinancialAmount!
    localCurrencyDebitAmount2: FinancialAmount
    localCurrencyCreditAmount1: FinancialAmount!
    localCurrencyCreditAmount2: FinancialAmount
    invoiceDate: TimelessDate!
    valueDate: TimelessDate!
    description: String
    reference: String
  }

  extend interface Charge {
    " the charge's stored ledger records (newest invoice date first), with their balance and their validation against a fresh generation "
    ledger(
      " When the charge has no stored records, generate its ledger and store it first, so the records (and validate, compared against them) are the stored result. Not a pure read when true: like regenerateLedgerRecords, for the business owner or the accountant it can also finalize the month's payroll of a salary charge. Has no effect on a charge that reaches into the period closed by the ledger lock (see ChargeMetadata.isLedgerLocked) or one that already has records. Default false: the stored records as they are. Closed to agents: they read the stored ledger without it, and store one with regenerateLedgerRecords "
      generateIfMissing: Boolean = false
    ): Ledger!
  }

  extend type CommonCharge {
    ledger(generateIfMissing: Boolean = false): Ledger!
  }

  extend type FinancialCharge {
    ledger(generateIfMissing: Boolean = false): Ledger!
  }

  extend type ConversionCharge {
    ledger(generateIfMissing: Boolean = false): Ledger!
  }

  extend type SalaryCharge {
    ledger(generateIfMissing: Boolean = false): Ledger!
  }

  extend type InternalTransferCharge {
    ledger(generateIfMissing: Boolean = false): Ledger!
  }

  extend type DividendCharge {
    ledger(generateIfMissing: Boolean = false): Ledger!
  }

  extend type BusinessTripCharge {
    ledger(generateIfMissing: Boolean = false): Ledger!
  }

  extend type MonthlyVatCharge {
    ledger(generateIfMissing: Boolean = false): Ledger!
  }

  extend type BankDepositCharge {
    ledger(generateIfMissing: Boolean = false): Ledger!
  }

  extend type ForeignSecuritiesCharge {
    ledger(generateIfMissing: Boolean = false): Ledger!
  }

  extend type CreditcardBankCharge {
    ledger(generateIfMissing: Boolean = false): Ledger!
  }

  extend type ChargeMetadata {
    " true when the charge reaches into the period closed by the ledger lock: its earliest date (transactions, documents or ledger records) is on or before the lock date. Its frozen records never change, but the charge is not closed: regenerateLedgerRecords posts what changed as new records dated after the lock date "
    isLedgerLocked: Boolean!
  }

  " A financial entity whose debits and credits do not net to zero across a charge's ledger records "
  type LedgerBalanceUnbalancedEntity {
    entity: FinancialEntity!
    " the entity's net over the charge's ledger records, in local currency "
    balance: FinancialAmount!
  }

  " Whether a charge's ledger balances. Balancing is checked per financial entity: businesses must net to zero, tax categories are expected not to "
  type LedgerBalanceInfo {
    " false when a business that is not allowed to stay open has a non-zero net on the charge, or when the records do not sum to zero "
    isBalanced: Boolean!
    " every entity with a non-zero net, tax categories and allowed businesses included: a non-empty list does not by itself mean the charge is unbalanced "
    unbalancedEntities: [LedgerBalanceUnbalancedEntity!]!
  }

  " The ledger of one charge: its ledger records, their balance and their validation "
  type Ledger {
    " as Charge.ledger: the stored records of the charge. As a regenerateLedgerRecords result: the stored records when nothing changed, otherwise only the records that were replaced or added "
    records: [LedgerRecord!]!
    " balance of the charge's ledger as generating it again works it out; null when the generation fails "
    balance: LedgerBalanceInfo
    " compares the stored records with a fresh generation of the charge's ledger. Costly. To store the generated ledger of a charge that has none, ask for Charge.ledger(generateIfMissing: true) "
    validate: LedgerValidation!
    " when the charge's 'Invoice-Payment currency difference' switch is on: the rate its main transactions paid its main documents at, against the official rate of the payment's date. Empty for any other charge, and when the documents or the transactions are in more than one currency "
    exchangeRateGaps: [ExchangeRateGap!]!
  }

  " a charge whose main documents are in one currency and whose main transactions paid them in another, and the ledger balances the difference against the local currency "
  type ExchangeRateGap {
    " the charge's main business, the one that was paid or that paid "
    entity: FinancialEntity!
    " the main documents' currency "
    from: Currency!
    " the main transactions' currency "
    to: Currency!
    fromAmount: Float!
    toAmount: Float!
    " the payment's date: the latest debit date of the main transactions, else their event date "
    date: TimelessDate!
    " the rate the conversion was made at: units of 'to' per unit of 'from' "
    appliedRate: Float!
    " the official rate on that date, in the same units "
    officialRate: Float!
    " how far the applied rate is from the official one, in percent: positive when more of 'to' was paid than the official rate asks "
    gapPercent: Float!
    " whether the gap is wide enough to flag (see thresholdPercent) "
    exceedsThreshold: Boolean!
    " the gap, in percent either way, beyond which it is flagged "
    thresholdPercent: Float!
  }

  " Stored ledger records of a charge compared with a fresh generation of its ledger. For a charge with records frozen by the ledger lock, the generation is first reconciled with the lock: frozen records count as matching, and what the generation changes about them is proposed as new records dated after the lock date "
  type LedgerValidation {
    " true when every stored record matches the fresh generation and invoice and payment currencies raise no error. Errors of the generation itself do not make it false once the records match, so read errors too "
    isValid: Boolean!
    " ids of the stored records that match the fresh generation "
    matches: [UUID!]!
    differences: [LedgerRecord!]!
      @deprecated(
        reason: "use proposedRecords: each of these carries the id of the stored record it would replace (or an all-zero id), not an id of its own"
      )
    " what generating the ledger again would change: a replacement for each stored record that differs, and each record that would be added "
    proposedRecords: [ProposedLedgerRecord!]!
    " problems the generation reported, such as an unbalanced business or missing information, plus an invoice / payment currency mismatch. Empty when the generation fails outright "
    errors: [String!]!
    " what to know about the ledger although nothing is wrong with it, each a whole sentence, such as a year-end tax charge that books a smaller donations tax credit than the tax report shows. They do not make the ledger invalid and do not stop locking it. Null or empty when there are none "
    warnings: [String!]
    " securities tax categories the tenant has yet to configure to generate this ledger "
    missingSecuritiesTaxCategories: [SecuritiesTaxCategoryKey!]!
    " admin context tax categories the tenant has yet to configure, or must change, to generate this ledger (such as the deferred tax categories of a tax-loss year); set them with updateAdminContext "
    missingAdminContextTaxCategories: [AdminContextTaxCategoryRole!]!
    " financial accounts the ledger books in a currency they have no tax category for "
    missingFinancialAccountTaxCategories: [MissingFinancialAccountTaxCategory!]!
    " securities the ledger needs a year-end price for and has none; null when none is missing "
    missingSecurityPrices: MissingSecurityPrices
  }

  " Marketable securities held at the end of a year with no year-end price, which the securities fair value charge needs "
  type MissingSecurityPrices {
    " the year whose 31/12 prices are missing "
    year: Int!
    " how many securities have no price "
    count: Int!
  }

  " a financial account with no tax category for a currency the ledger books it in "
  type MissingFinancialAccountTaxCategory {
    account: FinancialAccount!
    currency: Currency!
    " the business whose accounts list sets the account's tax categories "
    ownerId: UUID!
    " whether it is the Long-Term Investments tax category of a securities account that is missing "
    nonTradable: Boolean!
  }

  " result type for ledger records "
  union GeneratedLedgerRecords = Ledger | CommonError

  " Whether the ledger can be locked up to a date, and what stands in the way. Returned by ledgerLockReadiness "
  type LedgerLockReadiness {
    " synthetic id built from the business and the date; not a charge id "
    id: ID!
    " the date asked about "
    date: TimelessDate!
    " the ledger lock date the check was made against; null when the ledger is not locked "
    currentLock: TimelessDate
    " true when no charge blocks the lock "
    canLock: Boolean!
    " how many charges were checked: those with a date on or before the date and one on or after the current lock date "
    checkedChargesCount: Int!
    " the charges that block the lock, each with why. lockLedgerRecords refuses while any is listed, unless it is given an overrideReason "
    blockers: [LedgerLockBlocker!]!
  }

  " A charge that blocks locking the ledger "
  type LedgerLockBlocker {
    " synthetic id built from the date and the charge; not a charge id "
    id: ID!
    charge: Charge!
    reason: LedgerLockBlockerReason!
  }

  " Why a charge blocks locking the ledger "
  enum LedgerLockBlockerReason {
    " the charge has no stored ledger records, and generating its ledger would write some: run regenerateLedgerRecords "
    NO_LEDGER
    " a stored record dated on or before the lock date differs from a fresh generation, or one is missing or surplus there: run regenerateLedgerRecords "
    STALE_LEDGER
    " generating the charge's ledger fails, reports errors or does not balance: fix the charge (Ledger.validate.errors says what is wrong) "
    GENERATION_FAILED
    " a year-end charge that is still an estimate: its period has not ended, or data it needs from the period's end is missing. Its ledger is what a generation produces now, but not the year's final entry. Lock after the period ends, once its yearEndSlot.inputs has none missing that is required and it is regenerated "
    ESTIMATE
  }

  " One item of the chargesWithLedgerChanges stream "
  type ChargesWithLedgerChangesResult {
    " share of the candidate charges checked so far, 0 to 100 "
    progress: Float!
    " a charge whose ledger differs from a fresh generation or fails to generate; null on a progress-only item "
    charge: Charge
  }
`;
