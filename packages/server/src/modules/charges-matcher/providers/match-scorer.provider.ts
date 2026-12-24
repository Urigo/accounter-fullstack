import type { Injector } from 'graphql-modules';
import { DocumentType, type Currency } from '../../../shared/enums.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { IGetIssuedDocumentsStatusByChargeIdsResult } from '../../documents/__generated__/issued-documents.types.js';
import { IssuedDocumentsProvider } from '../../documents/providers/issued-documents.provider.js';
import { ExchangeProvider } from '../../exchange-rates/providers/exchange.provider.js';
import { ClientsProvider } from '../../financial-entities/providers/clients.provider.js';
import {
  calculateAmountConfidence,
  calculateConvertedAmountConfidence,
} from '../helpers/amount-confidence.helper.js';
import { calculateBusinessConfidence } from '../helpers/business-confidence.helper.js';
import { calculateCurrencyConfidence } from '../helpers/currency-confidence.helper.js';
import { calculateDateConfidence } from '../helpers/date-confidence.helper.js';
import { calculateOverallConfidence } from '../helpers/overall-confidence.helper.js';
import {
  applyReferenceMatch,
  findReferencedSerialNumber,
} from '../helpers/reference-match.helper.js';
import type {
  AggregatedDocument,
  AggregatedTransaction,
  ConfidenceScores,
  DocumentCharge,
  MatchReason,
  MatchScore,
  TransactionCharge,
} from '../types.js';
import { aggregateDocuments } from './document-aggregator.js';
import { aggregateTransactions } from './transaction-aggregator.js';

/**
 * Select appropriate transaction date based on document type
 * Per specification:
 * - INVOICE/CREDIT_INVOICE: Use event_date
 * - RECEIPT/INVOICE_RECEIPT: Use debit_date (debit_timestamp or debit_date)
 * - OTHER/PROFORMA/UNPROCESSED: Calculate both and use better score
 *
 * @param transaction - Aggregated transaction data
 * @param documentType - Document type being matched
 * @returns The date to use for matching
 */
export function selectTransactionDate(
  transaction: AggregatedTransaction,
  documentType: DocumentType,
): TimelessDateString {
  switch (documentType) {
    case DocumentType.Invoice:
    case DocumentType.CreditInvoice:
    case DocumentType.Receipt:
    case DocumentType.InvoiceReceipt:
      // For invoices, use event_date
      return transaction.date;

    case DocumentType.Other:
    case DocumentType.Proforma:
    case DocumentType.Unprocessed:
      // For flexible types, use event_date as default
      // (caller should calculate both and use better score)
      return transaction.date;

    default:
      // Fallback to event_date for unknown types
      return transaction.date;
  }
}

/**
 * Score a potential match between transaction charge and document charge
 * Aggregates data from both charges and calculates confidence score
 *
 * @param txCharge - Transaction charge to match
 * @param docCharge - Document charge candidate
 * @param userId - Current user UUID for business extraction
 * @param injector - Optional GraphQL modules injector for provider access (for client matching)
 * @returns Match score with confidence and component breakdown
 * @throws Error if aggregation fails (mixed currencies, multiple businesses, etc.)
 */
export async function scoreMatch(
  txCharge: TransactionCharge,
  docCharge: DocumentCharge,
  userId: string,
  injector: Injector,
): Promise<MatchScore> {
  // Aggregate transaction data
  const aggregatedTransaction = aggregateTransactions(txCharge.transactions);

  // Aggregate document data (includes business extraction and amount normalization)
  const aggregatedDocument = aggregateDocuments(docCharge.documents, userId);

  // // For flexible document types, try both dates and use the better score
  // if (
  //   aggregatedDocument.type === 'OTHER' ||
  //   aggregatedDocument.type === 'PROFORMA' ||
  //   aggregatedDocument.type === 'UNPROCESSED'
  // ) {
  //   // Calculate score with event_date
  //   const scoreWithEventDate = await calculateScoreWithDate(
  //     aggregatedTransaction,
  //     aggregatedDocument,
  //     aggregatedTransaction.date,
  //     docCharge.chargeId,
  //     injector,
  //   );

  //   // Calculate score with debit_date (if available)
  //   if (aggregatedTransaction.debitDate) {
  //     const scoreWithDebitDate = await calculateScoreWithDate(
  //       aggregatedTransaction,
  //       aggregatedDocument,
  //       aggregatedTransaction.debitDate,
  //       docCharge.chargeId,
  //       injector,
  //     );

  //     // Return the better score
  //     return scoreWithEventDate.confidenceScore > scoreWithDebitDate.confidenceScore
  //       ? scoreWithEventDate
  //       : scoreWithDebitDate;
  //   }

  //   return scoreWithEventDate;
  // }

  // For specific document types, use the appropriate date
  const transactionDate = selectTransactionDate(
    aggregatedTransaction,
    aggregatedDocument.type as DocumentType,
  );

  return calculateScoreWithDate(
    aggregatedTransaction,
    aggregatedDocument,
    transactionDate,
    docCharge.chargeId,
    injector,
  );
}

/** A date score from here up counts as "close": within three days of each other. */
const CLOSE_DATE_SCORE = 0.9;

/**
 * Score the amount of a payment made in another currency than its document, by converting it at
 * the transaction day's rate. 0 when both are in one currency, or when no rate is available.
 */
async function scoreConvertedAmount(
  transaction: Pick<AggregatedTransaction, 'amount' | 'currency'>,
  document: Pick<AggregatedDocument, 'amount' | 'currency'>,
  transactionDate: TimelessDateString,
  injector: Injector,
): Promise<number> {
  if (!transaction.currency || !document.currency || transaction.currency === document.currency) {
    return 0;
  }
  try {
    const rate = await injector
      .get(ExchangeProvider)
      .getExchangeRates(
        transaction.currency as Currency,
        document.currency as Currency,
        transactionDate,
      );
    return calculateConvertedAmountConfidence(transaction.amount * rate, document.amount);
  } catch {
    // No rate for the day, or no provider: the amounts stay incomparable
    return 0;
  }
}

/**
 * Helper function to calculate match score with a specific transaction date
 * @param transaction - Aggregated transaction
 * @param document - Aggregated document
 * @param transactionDate - Date to use from transaction
 * @param chargeId - Document charge ID
 * @param injector - Optional GraphQL modules injector for provider access
 * @returns Match score
 */
async function calculateScoreWithDate(
  transaction: Omit<AggregatedTransaction, 'debitDate'>,
  document: Omit<AggregatedDocument, 'businessIsCreditor'>,
  transactionDate: TimelessDateString,
  chargeId: string,
  injector: Injector,
): Promise<MatchScore> {
  // Check if transaction and document share the same business entity
  const businessesMatch =
    transaction.businessId != null && transaction.businessId === document.businessId;

  // If businesses match, verify if it's a registered CLIENT
  let isClientMatch = false;
  if (businessesMatch && transaction.businessId) {
    try {
      const client = await injector
        .get(ClientsProvider)
        .getClientByIdLoader.load(transaction.businessId);
      // isClientMatch is true only if business is a registered client
      isClientMatch = client != null;
    } catch (error) {
      console.error(`Error looking up client for business ID ${transaction.businessId}:`, error);
      isClientMatch = false;
    }
  }

  // Determine gentle eligibility for client matches
  // Conditions:
  // - Same business and registered client
  // - Document type is INVOICE or PROFORMA
  // - Document status is OPEN (via issued documents status by charge id)
  // - Document date <= transaction date (date-only compare)
  let isGentleEligible = false;
  if (isClientMatch) {
    // Type gating
    const typeIsEligible =
      document.type === DocumentType.Invoice || document.type === DocumentType.Proforma;

    // Date-only comparison: doc.date <= transactionDate
    const dateIsEligible = document.date <= transactionDate;

    // Status gating via DataLoader
    let statusIsEligible: boolean;
    try {
      const status = (await injector
        .get(IssuedDocumentsProvider)
        .getIssuedDocumentsStatusByChargeIdLoader.load(
          chargeId,
        )) as IGetIssuedDocumentsStatusByChargeIdsResult | null;
      // Expect shape with open_docs_flag boolean
      statusIsEligible = !!(status && status.open_docs_flag === true);
    } catch {
      // If status lookup fails, treat as ineligible (do not throw)
      statusIsEligible = false;
    }

    isGentleEligible = typeIsEligible && dateIsEligible && statusIsEligible;
  }

  // Calculate individual confidence scores
  // The document may state what the payer sent, not what arrived after the transfer's fees, so
  // the amount is scored both ways and the better one counts
  const receivedAmountScore = calculateAmountConfidence(transaction.amount, document.amount);
  const grossAmountScore =
    transaction.grossAmount == null
      ? 0
      : calculateAmountConfidence(transaction.grossAmount, document.amount);
  // A document in one currency paid in another (a dollar invoice on a shekel card): compare at
  // the day's rate
  const convertedAmountScore = await scoreConvertedAmount(
    transaction,
    document,
    transactionDate,
    injector,
  );
  const amountScore = Math.max(receivedAmountScore, grossAmountScore, convertedAmountScore);
  const currencyScore = calculateCurrencyConfidence(transaction.currency, document.currency);
  const businessScore = calculateBusinessConfidence(transaction.businessId, document.businessId);
  // Use gentle eligibility to compute date confidence
  const dateScore = calculateDateConfidence(transactionDate, document.date, isGentleEligible);

  // Create components object
  const components: ConfidenceScores = {
    amount: amountScore,
    currency: currencyScore,
    business: businessScore,
    date: dateScore,
  };

  // A transaction whose text (description, SWIFT remittance information) names the document's
  // serial number
  const referenceMatch =
    findReferencedSerialNumber(transaction.referenceText, document.serialNumbers) !== null;

  // Calculate overall confidence
  const weightedConfidence = calculateOverallConfidence(components);
  const confidenceScore = referenceMatch
    ? applyReferenceMatch(weightedConfidence)
    : weightedConfidence;

  // Money in against a supplier's invoice, or money out against one of our own: never a match
  const directionMismatch =
    transaction.amount !== 0 &&
    document.amount !== 0 &&
    Math.sign(transaction.amount) !== Math.sign(document.amount);

  const reasons: MatchReason[] = [];
  if (receivedAmountScore === 1) {
    reasons.push('SAME_AMOUNT');
  } else if (grossAmountScore === 1) {
    reasons.push('AMOUNT_BEFORE_FEES');
  } else if (convertedAmountScore > 0 && convertedAmountScore === amountScore) {
    reasons.push('CONVERTED_AMOUNT');
  }
  if (businessesMatch) {
    reasons.push('SAME_BUSINESS');
  }
  if (referenceMatch) {
    reasons.push('DOCUMENT_NUMBER');
  }
  // Under gentle scoring the date always scores high, whatever the dates are
  if (!isGentleEligible && dateScore >= CLOSE_DATE_SCORE) {
    reasons.push('CLOSE_DATE');
  }

  return {
    chargeId,
    confidenceScore,
    components,
    referenceMatch,
    directionMismatch,
    reasons,
    // Expose gentle flag for tie-breaker handling upstream
    // (optional property tolerated by consumer types)
    gentleMode: isGentleEligible,
  };
}
