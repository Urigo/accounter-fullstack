import { GraphQLError } from 'graphql';
import {
  Currency,
  SecurityPaymentType,
  SecurityTradeType,
  SecurityTransactionType,
} from '../../../shared/enums.js';
import { formatCurrency } from '../../../shared/helpers/amount.js';

/**
 * `accounter_schema.poalim_securities_transactions` stores the bank's own Hebrew vocabulary
 * verbatim. These maps are the GraphQL-facing translation of the closed enums the scraper
 * already validates against — `TRADE_TYPES`, `TRANSACTION_TYPES` and `PAYMENT_TYPES` in
 * `packages/modern-poalim-scraper/src/zod-schemas/hapoalim-securities-transactions-schema.ts`.
 * Keep the two in step: a value the scraper accepts but this file does not know about would
 * reach the database and then fail to serialize.
 */

const TRADE_TYPES: Record<string, SecurityTradeType> = {
  קניה: SecurityTradeType.Buy,
  מכירה: SecurityTradeType.Sell,
  'דבידנד תשלום': SecurityTradeType.DividendPayment,
  'ריבית תשלום': SecurityTradeType.InterestPayment,
  פדיון: SecurityTradeType.Redemption,
  'הטבה חלוקת מניות': SecurityTradeType.StockDistribution,
  'העברה לזכות הפקדון': SecurityTradeType.TransferIn,
  'העברה לחובת הפקדון': SecurityTradeType.TransferOut,
  'העברה לזכות הפקדון (דו צדדית)': SecurityTradeType.TransferInTwoSided,
  'העברה לחובת הפקדון (דו צדדית)': SecurityTradeType.TransferOutTwoSided,
};

const TRANSACTION_TYPES: Record<string, SecurityTransactionType> = {
  קניה: SecurityTransactionType.Buy,
  מכירה: SecurityTransactionType.Sell,
  'תשלומים ואירועי חברה': SecurityTransactionType.PaymentsAndCorporateActions,
  העברות: SecurityTransactionType.Transfers,
  אחר: SecurityTransactionType.Other,
};

// Note `פידיון` here against `פדיון` in TRADE_TYPES — the bank spells the same word two ways.
const PAYMENT_TYPES: Record<string, SecurityPaymentType> = {
  דיבידנד: SecurityPaymentType.Dividend,
  'דיבידנד בעין': SecurityPaymentType.DividendInKind,
  ריבית: SecurityPaymentType.Interest,
  פידיון: SecurityPaymentType.Redemption,
  פקיעה: SecurityPaymentType.Expiration,
  'איחוד מניות': SecurityPaymentType.ShareConsolidation,
  'הצעת רכש כפויה': SecurityPaymentType.CompulsoryTenderOffer,
  'איחוד/הפחתת הון': SecurityPaymentType.ConsolidationOrCapitalReduction,
};

function translate<T>(map: Record<string, T>, raw: string, field: string, zodConstant: string): T {
  const value = map[raw];
  if (!value) {
    // Loud rather than null: the scraper's zod schema is meant to reject unknown vocabulary
    // before it is stored, so a value landing here means the two definitions drifted apart.
    throw new GraphQLError(
      `Unknown ${field} "${raw}" on a securities execution — add it to ${zodConstant} in the scraper schema and to the matching map in security-execution-enums.helper.ts.`,
    );
  }
  return value;
}

export const toSecurityTradeType = (raw: string): SecurityTradeType =>
  translate(TRADE_TYPES, raw, 'trade type', 'TRADE_TYPES');

/**
 * The same translation for callers that must not fail on drift.
 *
 * Throwing is right when an execution is being *served* — the value would otherwise be
 * silently dropped from the response. It is wrong while deciding whether a row is even
 * relevant: one unknown trade type in the table would take down every charge that looks at
 * the same account, including those the row has nothing to do with. Rows that do surface
 * still reach `toSecurityTradeType` in the resolver, so the drift stays loud where it counts.
 */
export const tryToSecurityTradeType = (raw: string): SecurityTradeType | null =>
  TRADE_TYPES[raw] ?? null;

/** The bank's `IsCancelTransaction` flag, which reads "כן" (yes) on a cancelled execution. */
export const CANCELLED_EXECUTION_FLAG = 'כן';

/**
 * Whether the bank cancelled this execution. A cancellation's cash moves the other way from the
 * original's: a cancelled dividend takes money out, a cancelled buy brings it back. The bank
 * reports it either under the original's trade type or as the opposite trade
 * (`cancelledTradeType`).
 */
export const isCancelledExecution = (execution: {
  is_cancel_transaction: string | null;
}): boolean => execution.is_cancel_transaction === CANCELLED_EXECUTION_FLAG;

export const toSecurityTransactionType = (raw: string): SecurityTransactionType =>
  translate(TRANSACTION_TYPES, raw, 'transaction type', 'TRANSACTION_TYPES');

export const toSecurityPaymentType = (raw: string | null): SecurityPaymentType | null =>
  raw === null ? null : translate(PAYMENT_TYPES, raw, 'payment type', 'PAYMENT_TYPES');

/**
 * The translation run backwards, so a filter can push a GraphQL enum into SQL without
 * hand-writing the bank's Hebrew.
 *
 * Built by inverting the maps above rather than written out again — a value added to one and
 * forgotten in the other is exactly the drift these maps exist to make loud. The inverses are
 * kept per-map for the same reason the forward maps are: the bank spells the same word two ways
 * (`פדיון` as a trade type, `פידיון` as a payment type), so a single shared inverse would
 * silently resolve one to the other.
 *
 * Every enum member is covered because each forward map is a bijection today; the
 * `Record<Enum, string>` assertion is what will fail the build if a new member arrives without
 * its label.
 */
function invert<T extends string>(map: Record<string, T>): Record<T, string> {
  return Object.fromEntries(Object.entries(map).map(([raw, value]) => [value, raw])) as Record<
    T,
    string
  >;
}

export const tradeTypeToRaw = invert(TRADE_TYPES);
export const transactionTypeToRaw = invert(TRANSACTION_TYPES);
export const paymentTypeToRaw = invert(PAYMENT_TYPES);

/**
 * A stock distribution paid as a dividend in kind: shares received instead of cash, booked as
 * dividend income at their value, and costing that value in the FIFO cost basis.
 *
 * Only this kind of distribution is booked. A bonus issue or a split of the same company is not
 * income — it spreads the cost of the existing holding over more units. The bank books a split as
 * a deposit transfer rather than a distribution (see `isUnitRestatementCandidate`); a bonus issue
 * filed as a distribution has not been seen yet, so it is left to be handled when one is.
 */
export function isDividendInKindDistribution(execution: {
  trade_type: string;
  payment_type: string | null;
}): boolean {
  return (
    tryToSecurityTradeType(execution.trade_type) === SecurityTradeType.StockDistribution &&
    execution.payment_type === paymentTypeToRaw[SecurityPaymentType.DividendInKind]
  );
}

/**
 * The payment types the bank puts on a corporate action that restates a holding's unit count. The
 * labels name a consolidation, yet the bank uses them for a forward split too, booked as an
 * unpaired `העברה לזכות הפקדון` credit at price 0 under corporate events.
 */
const UNIT_RESTATEMENT_PAYMENT_TYPES: ReadonlySet<string> = new Set([
  paymentTypeToRaw[SecurityPaymentType.ShareConsolidation],
  paymentTypeToRaw[SecurityPaymentType.ConsolidationOrCapitalReduction],
]);

/**
 * Whether a one-sided deposit transfer reads, from the row alone, like the bank restating the
 * holding's unit count in place (a split, a bonus issue, a reverse split) rather than units moving
 * in or out. The row has to say so on every count:
 * - it is filed under `תשלומים ואירועי חברה` with a consolidation payment type, where a transfer
 *   between accounts carries no payment type (and is usually filed under `העברות`);
 * - its trade price is reported, and is zero: no value changed hands. A consolidation into another
 *   security credits the new one at a price.
 *
 * Not enough by itself: the units must also fit the holding they restate (a whole multiple of it
 * on a credit, all but a whole fraction of it on a debit), which only the caller can check.
 */
export function isUnitRestatementCandidate(execution: {
  trade_type: string;
  transaction_type: string;
  payment_type: string | null;
  trade_price: string | null;
}): boolean {
  const tradeType = tryToSecurityTradeType(execution.trade_type);
  return (
    (tradeType === SecurityTradeType.TransferIn || tradeType === SecurityTradeType.TransferOut) &&
    execution.transaction_type ===
      transactionTypeToRaw[SecurityTransactionType.PaymentsAndCorporateActions] &&
    execution.payment_type != null &&
    UNIT_RESTATEMENT_PAYMENT_TYPES.has(execution.payment_type) &&
    execution.trade_price != null &&
    execution.trade_price.trim() !== '' &&
    Number(execution.trade_price) === 0
  );
}

/**
 * Whether an execution is the bank removing units with no cash: a one-sided transfer out filed
 * under `תשלומים ואירועי חברה` with payment type `פקיעה` (expiration), whose net values are all
 * zero or missing. It reports a price and a gross value, but nothing was paid for the units.
 *
 * The row alone does not show that the units left the owner — a cancellation, a restatement or a
 * move between accounts does not take them out of the owner's hands. `classifyUnitRemoval` decides
 * that from the history. Other unexplained removals are not booked yet: only expirations have
 * been seen.
 *
 * `getUnlinkedCashlessRemovals` in `security-execution-charges.provider.ts` applies the same
 * rule in SQL.
 */
export function isCashlessUnitExpiration(execution: {
  trade_type: string;
  transaction_type: string;
  payment_type: string | null;
  net_value_trade_currency: string | null;
  net_value_settlement_currency: string | null;
  net_value_nis: string | null;
}): boolean {
  const isZero = (value: string | null) => value == null || Number(value) === 0;
  return (
    tryToSecurityTradeType(execution.trade_type) === SecurityTradeType.TransferOut &&
    execution.transaction_type ===
      transactionTypeToRaw[SecurityTransactionType.PaymentsAndCorporateActions] &&
    execution.payment_type === paymentTypeToRaw[SecurityPaymentType.Expiration] &&
    isZero(execution.net_value_trade_currency) &&
    isZero(execution.net_value_settlement_currency) &&
    isZero(execution.net_value_nis)
  );
}

/**
 * The currency of one of the feed's (Hebrew) currency labels, or null when there is none.
 * `formatCurrency` reads a missing label as the local currency, which would make an unreported
 * currency look like shekels.
 */
export function currencyOfSecurityLabel(label: string | null | undefined): Currency | null {
  return label?.trim() ? formatCurrency(label, true) : null;
}
