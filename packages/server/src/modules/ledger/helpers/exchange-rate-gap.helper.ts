import type { Currency } from '../../../shared/enums.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { ChargeDocumentsMeta } from '../../charges/helpers/common.helper.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import type { TransactionsMeta } from '../../transactions/helpers/common.helper.js';

/**
 * Applied rates further than this from the official rate are flagged: 2%, above the usual bank
 * spread, so a conversion priced with a wider margin of its own stands out.
 */
export const EXCHANGE_RATE_GAP_THRESHOLD = 0.02;

/**
 * A charge whose main documents are in one currency and whose main transactions paid them in
 * another: the case the charge's "Invoice-Payment currency difference" switch marks, and the
 * ledger balances against the local currency. `toAmount / fromAmount` is the rate the payment was
 * actually made at.
 */
export type InvoicePaymentConversion = {
  /** the main documents' currency: what was invoiced */
  from: Currency;
  /** the main transactions' currency: what was paid */
  to: Currency;
  fromAmount: number;
  toAmount: number;
  /** the payment's date: the latest debit date of the main transactions, else their event date */
  date: TimelessDateString;
};

/**
 * The invoice-payment conversion of a charge, from the same documents and transactions metadata the
 * "Invoice-Payment currency difference" check compares. Only a charge with that switch on has one.
 * Null as well when either side has more than one currency, either amount is missing or zero, or
 * the two point opposite ways (a refund against an invoice is not a conversion).
 */
export function invoicePaymentConversion(
  charge: Pick<IGetChargesByIdsResult, 'invoice_payment_currency_diff'>,
  documents: Pick<ChargeDocumentsMeta, 'documentsAmount' | 'documentsCurrency'>,
  transactions: Pick<
    TransactionsMeta,
    | 'transactionsAmount'
    | 'transactionsCurrency'
    | 'transactionsMaxDebitDate'
    | 'transactionsMaxEventDate'
  >,
): InvoicePaymentConversion | null {
  if (!charge.invoice_payment_currency_diff) {
    return null;
  }
  const { documentsAmount, documentsCurrency } = documents;
  const { transactionsAmount, transactionsCurrency } = transactions;
  if (!documentsCurrency || !transactionsCurrency || documentsCurrency === transactionsCurrency) {
    return null;
  }
  if (!documentsAmount || !transactionsAmount) {
    return null;
  }
  if (Math.sign(documentsAmount) !== Math.sign(transactionsAmount)) {
    return null;
  }
  const date = transactions.transactionsMaxDebitDate ?? transactions.transactionsMaxEventDate;
  if (!date) {
    return null;
  }
  return {
    from: documentsCurrency,
    to: transactionsCurrency,
    fromAmount: Math.abs(documentsAmount),
    toAmount: Math.abs(transactionsAmount),
    date,
  };
}

/** The parent of the GraphQL `ExchangeRateGap` type. */
export type ExchangeRateGapProto = InvoicePaymentConversion & {
  /** the charge's main business, the one that was paid */
  entityId: string;
  appliedRate: number;
  officialRate: number;
  gapPercent: number;
  exceedsThreshold: boolean;
  thresholdPercent: number;
};

/** How far an applied rate is from the official one, as a fraction: 0.04 is 4% above it. */
export function rateGap(appliedRate: number, officialRate: number): number {
  return appliedRate / officialRate - 1;
}
