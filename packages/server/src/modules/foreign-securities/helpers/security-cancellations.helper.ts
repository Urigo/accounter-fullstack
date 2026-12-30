import { Currency, SecurityTradeType } from '../../../shared/enums.js';
import { compareTimelessDates } from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import type { SecurityExecutionRow } from '../types.js';
import {
  currencyOfSecurityLabel,
  isCancelledExecution,
  tradeTypeToRaw,
  tryToSecurityTradeType,
} from './security-execution-enums.helper.js';

/** Amounts closer than this are the same amount */
const MIN_AMOUNT = 0.005;

const INCOME_PAYMENT_TYPES = new Set<SecurityTradeType | null>([
  SecurityTradeType.DividendPayment,
  SecurityTradeType.InterestPayment,
]);

export type CancellableExecution = Pick<
  SecurityExecutionRow,
  | 'id'
  | 'trade_date'
  | 'trade_type'
  | 'security'
  | 'is_cancel_transaction'
  | 'trade_currency'
  | 'settlement_currency'
  | 'trade_gross_value_trade_currency'
  | 'net_value_trade_currency'
  | 'net_value_settlement_currency'
  | 'net_value_nis'
  | 'nv'
  | 'bank_number'
  | 'branch_number'
  | 'account_number'
> &
  // optional, so that callers and tests that do not read them need not carry them
  Partial<Pick<SecurityExecutionRow, 'settlement_date' | 'value_date'>>;

/**
 * The day the bank posted an execution to the account: its settlement date, else its value date,
 * else its trade date.
 *
 * A correction of a dividend's withholding keeps the original payment's trade and value dates, so
 * the original, its cancellation and its re-payment share them; only the settlement date (the day
 * the bank posted the correction) tells the original apart from the re-payment.
 */
export function postingDate(
  execution: Pick<CancellableExecution, 'trade_date' | 'settlement_date' | 'value_date'>,
): TimelessDateString {
  return execution.settlement_date ?? execution.value_date ?? execution.trade_date;
}

export type CancellationPairing<T> = {
  /** The executions that stand: neither a cancellation nor an execution one cancels */
  live: T[];
  /** Each cancellation with the execution it cancels */
  pairs: { original: T; cancellation: T }[];
  /** Cancellations whose original is not among the executions */
  orphanCancellations: T[];
};

const absAmount = (value: string | null) => {
  if (value == null) {
    return null;
  }
  const amount = Math.abs(Number(value));
  return Number.isFinite(amount) ? amount : null;
};

type NetAmountField =
  | 'trade_currency'
  | 'settlement_currency'
  | 'net_value_trade_currency'
  | 'net_value_settlement_currency'
  | 'net_value_nis';

/**
 * The net amount an execution reports, for its sign: the first non-zero of the trade currency's,
 * the settlement currency's and — on a shekel execution only — the shekel net, as the matcher
 * reads it (`executionAmountInCurrency`). The bank may leave the trade currency's net empty. On a
 * foreign-currency execution the shekel net is the commission, whose sign is the fee's.
 */
function reportedNet(execution: Pick<CancellableExecution, NetAmountField>): number {
  const isShekelExecution =
    currencyOfSecurityLabel(execution.trade_currency) === Currency.Ils ||
    currencyOfSecurityLabel(execution.settlement_currency) === Currency.Ils;
  const reported = [
    execution.net_value_trade_currency,
    execution.net_value_settlement_currency,
    isShekelExecution ? execution.net_value_nis : null,
  ].map(Number);
  return reported.find(value => Number.isFinite(value) && value !== 0) ?? 0;
}

/**
 * The trade type of the execution a cancellation cancels.
 *
 * The bank reports a cancellation in one of two ways:
 * - under the original's trade type, with its values negated (a cancelled dividend: money going
 *   back out);
 * - as the opposite trade, with positive values (a cancelled buy reported as a sale: money coming
 *   back in).
 *
 * The sign of the net amount tells them apart (`reportedNet`). A sale that brings money in, or a
 * buy that takes it out, is the opposite trade, so it cancels a buy (or a sale). Anything else,
 * and any row with no net amount, keeps its own trade type.
 */
export function cancelledTradeType(
  cancellation: Pick<CancellableExecution, 'trade_type' | NetAmountField>,
): string {
  const net = reportedNet(cancellation);
  const tradeType = tryToSecurityTradeType(cancellation.trade_type);
  if (tradeType === SecurityTradeType.Sell && net > 0) {
    return tradeTypeToRaw[SecurityTradeType.Buy];
  }
  if (tradeType === SecurityTradeType.Buy && net < 0) {
    return tradeTypeToRaw[SecurityTradeType.Sell];
  }
  return cancellation.trade_type;
}

/** The amount a cancellation and its original share: the gross when reported, else the net */
function sameAmount(a: CancellableExecution, b: CancellableExecution): boolean {
  const grossA = absAmount(a.trade_gross_value_trade_currency);
  const grossB = absAmount(b.trade_gross_value_trade_currency);
  if (grossA && grossB) {
    return Math.abs(grossA - grossB) < MIN_AMOUNT;
  }
  const netA = absAmount(a.net_value_trade_currency);
  const netB = absAmount(b.net_value_trade_currency);
  return netA != null && netB != null && Math.abs(netA - netB) < MIN_AMOUNT;
}

/**
 * Whether a cancellation and its original are for the same number of units. A transfer or a
 * distribution carries no cash amount (a net of 0), so the units are what tells two of them apart,
 * as ingestion and the ledger pair a cancelled distribution (`findDistributionCancellation`).
 */
function sameUnits(a: CancellableExecution, b: CancellableExecution): boolean {
  const unitsA = absAmount(a.nv);
  const unitsB = absAmount(b.nv);
  if (unitsA == null || unitsB == null) {
    return unitsA === unitsB;
  }
  return Math.abs(unitsA - unitsB) < MIN_AMOUNT;
}

const sameAccount = (a: CancellableExecution, b: CancellableExecution) =>
  a.bank_number === b.bank_number &&
  a.branch_number === b.branch_number &&
  a.account_number === b.account_number;

/**
 * Pairs each cancellation with the execution it cancels.
 *
 * The bank reports a cancellation as a row of its own (`is_cancel_transaction` = "כן") and leaves
 * the original as it was — so dropping only the cancellation leaves a trade that never happened.
 * The original is the latest live execution at or before the cancellation of the same security, in
 * the same account, of the trade type it cancels (`cancelledTradeType`), amount and number of
 * units (as the ledger pairs a cancelled payment, `findCancelledPayment`); of two on the same day,
 * the later id. A cancelled dividend or interest payment takes a payment posted before it
 * (`postingDate`) over one posted with it, which is the payment made again (`isIncomeRepayment`).
 * Each original is cancelled once: cancellations are paired oldest first.
 */
export function pairCancellations<T extends CancellableExecution>(
  executions: readonly T[],
): CancellationPairing<T> {
  const cancellations = executions
    .filter(isCancelledExecution)
    .sort((a, b) => compareTimelessDates(a.trade_date, b.trade_date) || a.id.localeCompare(b.id));
  const candidates = executions.filter(execution => !isCancelledExecution(execution));
  const cancelled = new Set<string>();
  const pairs: CancellationPairing<T>['pairs'] = [];
  const orphanCancellations: T[] = [];

  for (const cancellation of cancellations) {
    const tradeType = cancelledTradeType(cancellation);
    const matching = candidates.filter(
      candidate =>
        !cancelled.has(candidate.id) &&
        candidate.trade_type === tradeType &&
        candidate.security === cancellation.security &&
        sameAccount(candidate, cancellation) &&
        sameAmount(candidate, cancellation) &&
        sameUnits(candidate, cancellation) &&
        compareTimelessDates(candidate.trade_date, cancellation.trade_date) <= 0,
    );
    // A correction of a dividend's withholding cancels the payment and pays it again, both posted
    // on one day and both under the original's trade date: the re-payment is what stands, so the
    // original is the payment posted before the cancellation, when there is one
    const postedBefore = INCOME_PAYMENT_TYPES.has(tryToSecurityTradeType(tradeType))
      ? matching.filter(
          candidate => compareTimelessDates(postingDate(candidate), postingDate(cancellation)) < 0,
        )
      : [];
    let original: T | null = null;
    for (const candidate of postedBefore.length > 0 ? postedBefore : matching) {
      if (
        !original ||
        compareTimelessDates(candidate.trade_date, original.trade_date) > 0 ||
        (candidate.trade_date === original.trade_date && candidate.id > original.id)
      ) {
        original = candidate;
      }
    }
    if (original) {
      cancelled.add(original.id);
      pairs.push({ original, cancellation });
    } else {
      orphanCancellations.push(cancellation);
    }
  }

  return {
    live: candidates.filter(execution => !cancelled.has(execution.id)),
    pairs,
    orphanCancellations,
  };
}

export type ReversalPairing<T> = {
  /** The executions that stand: neither a reversing sale nor the buy it reverses */
  live: T[];
  /** Each reversing sale with the buy it reverses */
  pairs: { buy: T; sale: T }[];
};

/**
 * Whether an unflagged sale is the bank undoing a buy of the same day: same security and account,
 * same units, and the same net amount, money in on the sale and out on the buy (and the same
 * gross, when both report one). An ordinary
 * round trip at one price differs in its net by the commissions on both legs, so an identical net
 * on both sides is the reversal, not a trade.
 */
function reversesBuy(sale: CancellableExecution, buy: CancellableExecution): boolean {
  if (
    sale.trade_date !== buy.trade_date ||
    sale.security !== buy.security ||
    !sameAccount(sale, buy) ||
    !(absAmount(sale.nv) ?? 0) ||
    !sameUnits(sale, buy)
  ) {
    return false;
  }
  const saleNet = reportedNet(sale);
  const buyNet = reportedNet(buy);
  if (saleNet <= 0 || buyNet >= 0 || Math.abs(saleNet + buyNet) >= MIN_AMOUNT) {
    return false;
  }
  const saleGross = absAmount(sale.trade_gross_value_trade_currency);
  const buyGross = absAmount(buy.trade_gross_value_trade_currency);
  return !saleGross || !buyGross || Math.abs(saleGross - buyGross) < MIN_AMOUNT;
}

/**
 * Pairs a sale that reverses a buy of the same day, when the bank does not flag it as a
 * cancellation (`pairCancellations` handles the flagged ones).
 *
 * The bank sometimes books a buy, and on the same day a sale of exactly its units for exactly its
 * amount, next to another buy: a buy that was undone. Left to FIFO, the sale draws on whichever lot
 * ranks first, so the cost left depends on which buy that is; what is really still held is the
 * buy that was not undone.
 *
 * Kept narrow on purpose. A sale is paired only with a buy (neither flagged as a cancellation)
 * that `reversesBuy` holds for, and only when the match is one to one: the sale matches that single
 * buy and the buy that single sale. Anything ambiguous is left for FIFO.
 */
export function pairSameDayReversals<T extends CancellableExecution>(
  executions: readonly T[],
): ReversalPairing<T> {
  const ofType = (type: SecurityTradeType) =>
    executions.filter(
      execution =>
        tryToSecurityTradeType(execution.trade_type) === type && !isCancelledExecution(execution),
    );
  const buys = ofType(SecurityTradeType.Buy);
  const sales = ofType(SecurityTradeType.Sell);
  const pairs: ReversalPairing<T>['pairs'] = [];
  const paired = new Set<string>();

  for (const sale of sales) {
    const candidates = buys.filter(buy => reversesBuy(sale, buy));
    if (candidates.length !== 1) {
      continue;
    }
    const [buy] = candidates;
    if (sales.filter(other => reversesBuy(other, buy)).length !== 1) {
      continue;
    }
    pairs.push({ buy, sale });
    paired.add(buy.id).add(sale.id);
  }

  return { live: executions.filter(execution => !paired.has(execution.id)), pairs };
}

/** A cancellation of a dividend or interest payment, and the same payment paid again */
export type IncomeCorrectionPair<T> = { cancellation: T; repayment: T };

/**
 * Whether `candidate` pays again the dividend or interest payment that `cancellation` cancels: the
 * bank's way of correcting the tax it withheld (to the treaty rate, say). It cancels the payment
 * and pays it again on one posting date, often months after the original.
 *
 * "The same payment" is the same security and account, the same trade type and the same gross. The
 * bank keeps the original's trade date on both, so the original payment shares it too; what sets
 * the re-payment apart is that it is posted on the cancellation's day (`postingDate`). Only the
 * gross is compared, as the net is what the correction changes, so both have to report one.
 */
export function isIncomeRepayment(
  cancellation: CancellableExecution,
  candidate: CancellableExecution,
): boolean {
  if (
    candidate.id === cancellation.id ||
    !isCancelledExecution(cancellation) ||
    isCancelledExecution(candidate)
  ) {
    return false;
  }
  const tradeType = cancelledTradeType(cancellation);
  const kind = tryToSecurityTradeType(tradeType);
  if (!kind || !INCOME_PAYMENT_TYPES.has(kind) || candidate.trade_type !== tradeType) {
    return false;
  }
  const cancelledGross = absAmount(cancellation.trade_gross_value_trade_currency);
  const repaidGross = absAmount(candidate.trade_gross_value_trade_currency);
  return (
    candidate.security === cancellation.security &&
    sameAccount(candidate, cancellation) &&
    candidate.trade_date === cancellation.trade_date &&
    postingDate(candidate) === postingDate(cancellation) &&
    !!cancelledGross &&
    !!repaidGross &&
    Math.abs(cancelledGross - repaidGross) < MIN_AMOUNT
  );
}

/**
 * Pairs each cancelled dividend or interest payment with its re-payment on the same posting date
 * (`isIncomeRepayment`), one to one. The original payment it corrects is never taken for the
 * re-payment, as it was posted earlier. Cancellations and re-payments are taken in id order, so the
 * pairing does not depend on row order; a cancellation with no re-payment beside it is left out.
 */
export function pairIncomeCorrections<T extends CancellableExecution>(
  executions: readonly T[],
): IncomeCorrectionPair<T>[] {
  const byId = (a: T, b: T) => a.id.localeCompare(b.id);
  const cancellations = executions.filter(isCancelledExecution).sort(byId);
  const candidates = executions.filter(execution => !isCancelledExecution(execution)).sort(byId);
  const taken = new Set<string>();
  const pairs: IncomeCorrectionPair<T>[] = [];

  for (const cancellation of cancellations) {
    const repayment = candidates.find(
      candidate => !taken.has(candidate.id) && isIncomeRepayment(cancellation, candidate),
    );
    if (repayment) {
      taken.add(repayment.id);
      pairs.push({ cancellation, repayment });
    }
  }

  return pairs;
}
