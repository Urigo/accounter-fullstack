import { differenceInTimelessDays } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type {
  Transaction,
  Document,
  ChargeMatchProto,
  AggregatedTransaction,
  AggregatedDocument,
  ConfidenceScores,
} from '../types.js';
import type { currency, document_type } from '../../documents/types.js';

/**
 * Factory for creating mock transactions for testing
 */
export function createMockTransaction(overrides: Partial<Transaction> = {}): Transaction {
  const defaultTransaction: Transaction = {
    id: `tx-${Math.random()}`,
    owner_id: 'owner-1',
    account_id: 'account-1',
    charge_id: 'charge-1',
    source_id: 'source-1',
    source_description: 'Test transaction',
    currency: 'USD' as currency,
    event_date: '2024-01-15',
    debit_date: '2024-01-16',
    debit_date_override: null,
    debit_timestamp: new Date('2024-01-16T10:00:00Z'),
    amount: '100.00',
    current_balance: '1000.00',
    business_id: 'business-a',
    created_at: new Date('2024-01-15T08:00:00Z'),
    updated_at: new Date('2024-01-15T08:00:00Z'),
    is_fee: false,
    counter_account: 'counter-1',
    currency_rate: '1.0',
    origin_key: 'test-origin',
    source_origin: 'test-bank',
    source_reference: 'test-ref-001',
  };

  return { ...defaultTransaction, ...overrides };
}

/**
 * Factory for creating mock documents for testing
 */
export function createMockDocument(overrides: Partial<Document> = {}): Document {
  const defaultDocument: Document = {
    id: `doc-${Math.random()}`,
    owner_id: 'owner-1',
    charge_id: 'charge-1',
    creditor_id: 'business-a',
    debtor_id: 'user-123',
    currency_code: 'USD' as currency,
    date: '2024-01-14',
    total_amount: 100.0,
    type: 'RECEIPT' as document_type,
    vat_amount: 17.0,
    no_vat_amount: '83.00',
    serial_number: 'REC-001',
    is_reviewed: false,
    created_at: new Date('2024-01-14T08:00:00Z'),
    updated_at: new Date('2024-01-14T08:00:00Z'),
    image_url: null,
    file_url: null,
    allocation_number: null,
    exchange_rate_override: null,
    file_hash: null,
    vat_report_date_override: null,
    description: 'REC-001',
    remarks: null,
  };

  return { ...defaultDocument, ...overrides };
}

/**
 * Factory for creating mock aggregated transaction data
 */
export function createMockAggregatedTransaction(
  overrides: Partial<AggregatedTransaction> = {},
): AggregatedTransaction {
  const defaultAggregated: AggregatedTransaction = {
    amount: 100.0,
    currency: 'USD' as currency,
    businessId: 'business-a',
    date: '2024-01-15',
    debitDate: '2024-01-16',
    description: 'Test transaction',
    grossAmount: null,
    referenceText: 'Test transaction',
  };

  return { ...defaultAggregated, ...overrides };
}

/**
 * Factory for creating mock aggregated document data
 */
export function createMockAggregatedDocument(
  overrides: Partial<AggregatedDocument> = {},
): AggregatedDocument {
  const defaultAggregated: AggregatedDocument = {
    amount: 100.0,
    currency: 'USD' as currency,
    businessId: 'business-a',
    date: '2024-01-14',
    description: 'INV-001',
    serialNumbers: ['INV-001'],
    type: 'INVOICE' as document_type,
    businessIsCreditor: false,
  };

  return { ...defaultAggregated, ...overrides };
}

/**
 * Factory for creating mock confidence scores
 */
export function createMockConfidenceScores(
  overrides: Partial<ConfidenceScores> = {},
): ConfidenceScores {
  const defaultScores: ConfidenceScores = {
    amount: 1.0,
    currency: 1.0,
    business: 1.0,
    date: 1.0,
  };

  return { ...defaultScores, ...overrides };
}

/**
 * Factory for creating mock charge matches
 */
export function createMockChargeMatch(overrides: Partial<ChargeMatchProto> = {}): ChargeMatchProto {
  const defaultMatch: ChargeMatchProto = {
    chargeId: '00000000-0000-0000-0000-000000000099',
    confidenceScore: 0.95,
  };

  return { ...defaultMatch, ...overrides };
}

/**
 * Helper to calculate expected overall confidence score
 * Formula: (amount × 0.4) + (currency × 0.2) + (business × 0.3) + (date × 0.1)
 */
export function calculateExpectedConfidence(scores: ConfidenceScores): number {
  return scores.amount * 0.4 + scores.currency * 0.2 + scores.business * 0.3 + scores.date * 0.1;
}

/**
 * Helper to round confidence score to 2 decimal places
 */
export function roundConfidence(score: number): number {
  return Math.round(score * 100) / 100;
}

/**
 * Helper to validate a confidence score is within valid range
 */
export function isValidConfidenceScore(score: number): boolean {
  return score >= 0.0 && score <= 1.0;
}

/**
 * Helper to check if a date is within N days of another date
 */
export function isWithinDays(
  date1: TimelessDateString,
  date2: TimelessDateString,
  days: number,
): boolean {
  return daysDifference(date1, date2) <= days;
}

/**
 * Helper to calculate days difference between two dates
 */
export function daysDifference(date1: TimelessDateString, date2: TimelessDateString): number {
  return Math.abs(differenceInTimelessDays(date1, date2));
}
