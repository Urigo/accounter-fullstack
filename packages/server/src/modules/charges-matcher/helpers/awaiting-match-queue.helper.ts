import type { ChargesMatcherModule } from '../types.js';

type ChargeMatchQueueMode = ChargesMatcherModule.ChargeMatchQueueMode;

/**
 * Max number of charges evaluated when sorting the queue BY_SCORE. Scoring is
 * calculated on the fly and each pass loads candidates, transactions and
 * documents, so the evaluation window is deliberately capped to bound request
 * latency and DB load.
 */
export const BY_SCORE_EVALUATION_CAP = 100;

/**
 * The subset of enriched charge fields the queue filtering relies on.
 * Counts are int8 aggregates, surfaced by pgtyped as strings.
 */
export interface QueueChargeCounts {
  transactions_count: string | null;
  invoices_count: string | null;
  receipts_count: string | null;
  /** Documents of any type, unprocessed files included */
  documents_count?: string | null;
  /** Total of the charge's proformas; null when it has none */
  documents_proforma_amount?: number | null;
  /** The charge is marked as not needing documents */
  documents_optional_flag?: boolean | null;
  /** The charge's business never issues invoices */
  no_invoices_required?: boolean | null;
}

function hasTransactions(charge: QueueChargeCounts): boolean {
  return Number(charge.transactions_count ?? 0) > 0;
}

function hasReceiptDocuments(charge: QueueChargeCounts): boolean {
  return Number(charge.receipts_count ?? 0) > 0;
}

function hasAccountingDocuments(charge: QueueChargeCounts): boolean {
  return Number(charge.invoices_count ?? 0) > 0 || hasReceiptDocuments(charge);
}

function hasProforma(charge: QueueChargeCounts): boolean {
  return charge.documents_proforma_amount != null;
}

function needsNoDocuments(charge: QueueChargeCounts): boolean {
  return charge.documents_optional_flag === true || charge.no_invoices_required === true;
}

/**
 * A charge is transaction-based when it has transactions and is still waiting for its first
 * document: no invoice, receipt or proforma, and documents are expected for it.
 *
 * A charge that already holds an invoice is not queued, though a receipt may still arrive for it:
 * most such charges are complete (a foreign supplier sends an invoice and nothing else), and a
 * receipt that does arrive is a document-based entry of the queue, with this charge among its
 * suggestions.
 */
export function isTransactionBaseCharge(charge: QueueChargeCounts): boolean {
  return (
    hasTransactions(charge) &&
    !hasAccountingDocuments(charge) &&
    !hasProforma(charge) &&
    !needsNoDocuments(charge)
  );
}

/**
 * Whether a charge can be the document side of a match, judged by its counts alone: documents and
 * no transactions. Loose on purpose (it counts files that are not accounting documents); the
 * classifier decides once the documents are loaded.
 */
export function mayBeDocumentCandidate(charge: QueueChargeCounts): boolean {
  return (
    !hasTransactions(charge) &&
    (Number(charge.documents_count ?? 0) > 0 || hasAccountingDocuments(charge))
  );
}

/**
 * Whether a charge can be the transaction side of a match, judged by its counts alone:
 * transactions and no receipt. A charge that holds an invoice still qualifies, for the receipt
 * that settles it.
 */
export function mayBeTransactionCandidate(charge: QueueChargeCounts): boolean {
  return hasTransactions(charge) && !hasReceiptDocuments(charge);
}

/**
 * A charge is document-based when it has accounting documents but no
 * transactions
 */
export function isDocumentBaseCharge(charge: QueueChargeCounts): boolean {
  return !hasTransactions(charge) && hasAccountingDocuments(charge);
}

/**
 * A charge belongs in the awaiting-match queue when it is unmatched:
 * transaction-based XOR document-based. Charges with both sides (matched) or
 * neither (empty) are excluded.
 */
export function isUnmatchedBaseCharge(charge: QueueChargeCounts): boolean {
  return isTransactionBaseCharge(charge) || isDocumentBaseCharge(charge);
}

/**
 * Apply the optional queue mode filter on top of the unmatched check
 */
export function matchesQueueMode(
  charge: QueueChargeCounts,
  mode?: ChargeMatchQueueMode | null,
): boolean {
  switch (mode) {
    case 'DOC_BASE':
      return isDocumentBaseCharge(charge);
    case 'TRANSACTION_BASE':
      return isTransactionBaseCharge(charge);
    default:
      return isUnmatchedBaseCharge(charge);
  }
}
