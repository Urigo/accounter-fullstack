import { gql } from 'graphql-modules';

export default gql`
  extend type Query {
    " Find potential matches for a single unmatched charge: up to 5 charges it could be merged with, highest confidence first, each with the reasons it was suggested. An unmatched charge has bank / card transactions and no receipt-type document, or accounting documents (invoices, receipts) and no transactions; the suggestions are charges of the other kind that score 0.5 or more, so a charge with no plausible match gets an empty list. A payment received is never matched to a supplier's document, nor a payment made to one of the business's own. A charge with one side of a transfer between two of the business's own accounts (a Payoneer withdrawal, or the bank deposit it arrived as) also gets the charges that hold the other side, listed first. Other candidates are the common and business-trip charges (by the resolved type, the charge's __typename) of the request's primary business dated within 12 months before or after the charge. Fails when the charge is not found, is already matched, or has neither transactions nor accounting documents. To accept a suggestion call mergeCharges. "
    findChargeMatches(
      " The unmatched charge to find matches for "
      chargeId: UUID!
    ): ChargeMatchesResult! @requiresAuth
    " Paginated queue of unmatched charges awaiting match review, each carrying its scored match suggestions. Queued are charges with bank / card transactions that still wait for their first document (no invoice, receipt or proforma, and not marked as needing none), and charges with accounting documents (invoices, receipts) and no transactions. A charge that has transactions and an invoice is not queued: a receipt that arrives for it is queued as a document charge, with that charge among its suggestions. Only common and business-trip charges (by the resolved type, the charge's __typename) of the request's primary business are queued, so a credit card company's debit, a bank deposit, a securities trade or a transfer between own accounts never is; newest first by default. To accept a suggestion call mergeCharges. "
    chargesAwaitingMatchQueue(
      " Maximum number of base charges to return per page "
      limit: Int = 20
      " Number of base charges to skip (pagination offset) "
      offset: Int = 0
      " Include only charges involving this business "
      businessId: UUID
      " Include only charges with main date occurred on or after this date "
      fromDate: TimelessDate
      " Include only charges with main date occurred on or before this date "
      toDate: TimelessDate
      " Include only base charges of this kind (document-based or transaction-based). Omitted: both kinds "
      mode: ChargeMatchQueueMode
      " Ordering of the queue "
      sortBy: ChargeMatchQueueSortBy = BY_DATE
    ): ChargesAwaitingMatchResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  extend type Mutation {
    " Automatically match all unmatched charges above the confidence threshold: every unmatched charge of the request's primary business that has exactly one match candidate with confidence 0.95 or more is merged with it. Covers charges with any date in the last year and takes no arguments, so it cannot be limited to some charges. The merged-away charge of each pair is deleted. Charges with several high-confidence candidates are skipped and listed. To review suggestions one by one use chargesAwaitingMatchQueue or findChargeMatches, then mergeCharges. "
    autoMatchCharges: AutoMatchChargesResult!
      @requiresAuth
      @requiresAnyRole(roles: ["business_owner", "accountant"])
  }

  " Kind of base charge to include in the awaiting-match queue "
  enum ChargeMatchQueueMode {
    " Base charges built from documents: accounting documents and no transactions (e.g. invoices from email ingestion) "
    DOC_BASE
    " Base charges built from transactions: bank / card transactions and no invoice, receipt or proforma yet (e.g. bank feed scraper) "
    TRANSACTION_BASE
  }

  " Ordering options for the awaiting-match queue "
  enum ChargeMatchQueueSortBy {
    " Order by the base charge's date, newest first (default) "
    BY_DATE
    " Order by top match confidence score, highest first. Evaluates only the 100 most recent unmatched charges "
    BY_SCORE
  }

  " Paginated result of the awaiting-match queue query "
  type ChargesAwaitingMatchResult {
    " The requested page of unmatched base charges, each with its match suggestions "
    baseCharges: [ChargeWithSuggestions!]!
    " Total number of unmatched base charges available for pagination. When sorting BY_SCORE, capped at the 100-charge evaluation window "
    totalCount: Int!
  }

  " An unmatched base charge together with its scored match suggestions "
  type ChargeWithSuggestions {
    " UUID of the unmatched base charge "
    id: ID!
    " The unmatched base charge under review "
    baseCharge: Charge!
    " Match suggestions for the base charge, ordered by confidence score (highest first) "
    suggestions: [ChargeMatch!]!
  }

  " Result of finding matches for a single charge "
  type ChargeMatchesResult {
    " Array of up to 5 matches, ordered by confidence score (highest first) "
    matches: [ChargeMatch!]!
  }

  " A single charge match with its confidence score "
  type ChargeMatch {
    " UUID of the matched charge "
    chargeId: UUID!
    " The suggested charge to merge with "
    charge: Charge!
    " Confidence score between 0.00 and 1.00 "
    confidenceScore: Float!
    " Why the charge was suggested: what it has in common with the unmatched charge. Empty when the score comes from weaker signals only (the same currency, a nearby date) "
    reasons: [ChargeMatchReason!]!
  }

  " Something a suggested charge has in common with the unmatched charge "
  enum ChargeMatchReason {
    " The documents' total equals the amount of the transactions "
    SAME_AMOUNT
    " The documents' total equals what the payer sent: the amount received plus the fees taken out of it on the way, such as the bank's fee on a foreign (SWIFT) transfer "
    AMOUNT_BEFORE_FEES
    " The documents are in another currency than the payment, and the two amounts agree at that day's exchange rate (within 5%) "
    CONVERTED_AMOUNT
    " Both charges are with the same business (the same vendor or customer) "
    SAME_BUSINESS
    " The bank's text for the payment (its description, or a foreign transfer's remittance information) names a document's serial number, such as the invoice or proforma number the payer quoted "
    DOCUMENT_NUMBER
    " The document is dated within three days of the payment "
    CLOSE_DATE
    " The two charges hold the two sides of one transfer between the business's own accounts "
    OWN_ACCOUNT_TRANSFER
  }

  " Result of the auto-match operation "
  type AutoMatchChargesResult {
    " Total number of charges that were successfully matched and merged "
    totalMatches: Int!
    " One entry per merge: the charge that was kept, with the confidence score that triggered the merge "
    mergedCharges: [MergedCharge!]!
    " Array of charge UUIDs that had multiple high-confidence matches and were skipped "
    skippedCharges: [UUID!]!
    " Array of error messages encountered during the operation "
    errors: [String!]!
  }

  " One merge made by auto-match "
  type MergedCharge {
    " UUID of the charge that was kept. The other charge of the pair was merged into it and deleted; its id is not returned "
    chargeId: UUID!
    " Confidence score that triggered the merge "
    confidenceScore: Float!
  }
`;
