import { SecurityTradeType, type Currency } from '../../../shared/enums.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  calculateFifoHolding,
  type CostBasisExecution,
  type CostBasisOptions,
} from './security-cost-basis.helper.js';
import { currencyOfSecurityLabel, toSecurityTradeType } from './security-execution-enums.helper.js';

/**
 * How each kind of execution moves the holding. Cash-only actions — a dividend or an interest
 * payment — leave the position untouched, which is why this is not the same map as the
 * matcher's cash direction.
 */
export const QUANTITY_DIRECTION: Record<SecurityTradeType, -1 | 0 | 1> = {
  [SecurityTradeType.Buy]: 1,
  [SecurityTradeType.Sell]: -1,
  [SecurityTradeType.Redemption]: -1,
  [SecurityTradeType.StockDistribution]: 1,
  [SecurityTradeType.TransferIn]: 1,
  [SecurityTradeType.TransferOut]: -1,
  [SecurityTradeType.TransferInTwoSided]: 1,
  [SecurityTradeType.TransferOutTwoSided]: -1,
  [SecurityTradeType.DividendPayment]: 0,
  [SecurityTradeType.InterestPayment]: 0,
};

export type PositionExecution = {
  trade_date: TimelessDateString;
  trade_type: string;
  nv: string | null;
  net_value_trade_currency: string | null;
  trade_currency: string | null;
};

export type SecurityPositionProto = {
  /** Units held, derived from the ingested executions alone. */
  quantity: number;
  /**
   * Weighted average price paid per unit bought, in the trade currency. Null with no buys. A
   * "paid for" figure: units that came at no cash cost (a dividend in kind, a transfer in) are not
   * in it, and neither are sales — the cost of what is held is `calculatePositionCostBasis`.
   */
  averageCost: number | null;
  /** What the buys paid, in the trade currency; a "paid for" figure like `averageCost` */
  totalBought: number;
  totalSold: number;
  /** The currency the amounts above are in — the trade currency the executions report. */
  currency: string | null;
  /**
   * The earliest ingested execution. The position is only as complete as history from this
   * day on, which is what the UI has to say out loud: it is derived from executions alone, so
   * anything bought before the first scraped execution is invisible here.
   */
  historyStartDate: TimelessDateString | null;
  lastExecutionDate: TimelessDateString | null;
};

/**
 * How close to zero counts as zero. Units are fractional for ETFs and mutual funds, so a
 * fully-sold position lands on a floating-point residue rather than on 0, and `quantity !== 0`
 * would keep every closed position in a holdings list. The threshold sits two orders of
 * magnitude below the four decimals the UI prints, so nothing visible on screen is ever hidden.
 */
export const QUANTITY_EPSILON = 1e-6;

/**
 * Whether anything is still held.
 *
 * `Math.abs` on purpose: a negative quantity means the ingested history starts mid-life — units
 * were sold that were never seen bought — and that is a data-quality signal worth surfacing,
 * not a closed position to filter away.
 */
export const isOpenPosition = (position: Pick<SecurityPositionProto, 'quantity'>): boolean =>
  Math.abs(position.quantity) > QUANTITY_EPSILON;

const toNumber = (value: string | null): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * The holding a security's ingested executions add up to, plus what was paid for it.
 *
 * Derived, not reported. A corporate action counts only as far as the bank books it as an
 * execution row — Poalim books a split as a deposit transfer of the new units, so the quantity
 * follows it, while `averageCost` stays per unit bought. A history that starts mid-life starts from
 * zero — hence `historyStartDate`. The bank's own balances are compared with it separately (see
 * `security-bank-balance.helper.ts`).
 */
export function calculateSecurityPosition(
  executions: readonly PositionExecution[],
): SecurityPositionProto {
  let quantity = 0;
  let boughtQuantity = 0;
  let totalBought = 0;
  let totalSold = 0;
  let currency: string | null = null;
  let historyStart: TimelessDateString | null = null;
  let lastExecution: TimelessDateString | null = null;

  for (const execution of executions) {
    const tradeType = toSecurityTradeType(execution.trade_type);
    const units = toNumber(execution.nv);
    const netValue = Math.abs(toNumber(execution.net_value_trade_currency));

    quantity += QUANTITY_DIRECTION[tradeType] * units;

    if (tradeType === SecurityTradeType.Buy) {
      boughtQuantity += units;
      totalBought += netValue;
    }
    if (tradeType === SecurityTradeType.Sell || tradeType === SecurityTradeType.Redemption) {
      totalSold += netValue;
    }

    currency ??= execution.trade_currency;
    if (!historyStart || execution.trade_date < historyStart) {
      historyStart = execution.trade_date;
    }
    if (!lastExecution || execution.trade_date > lastExecution) {
      lastExecution = execution.trade_date;
    }
  }

  return {
    quantity,
    averageCost: boughtQuantity > 0 ? totalBought / boughtQuantity : null,
    totalBought,
    totalSold,
    currency,
    historyStartDate: historyStart,
    lastExecutionDate: lastExecution,
  };
}

/** What the units still held cost, first in, first out */
export type PositionCostBasis = {
  /** The currency the cost is in: the position's */
  currency: Currency;
  /** What the units held with a known cost cost */
  amount: number;
  /** Units held with a known cost */
  coveredQuantity: number;
  /** Units held with no known cost: transfers in from outside, other distributions, other currencies */
  unknownCostQuantity: number;
  /** An account holding units has a history that starts mid-position, so the cost may be short */
  openingPositionUnknown: boolean;
};

/**
 * The cost of the units held after every execution, as the FIFO replay (`calculateFifoHolding`)
 * has it — the figure the books carry. Unlike `totalBought` it counts a dividend in kind at its
 * gross value, leaves out what sales took, and drops cancelled and reversed buys.
 *
 * `history` is every execution of the security across the owner's accounts, so lots moved between
 * them keep their cost; `inAccount` narrows the holding to one account's lots. Null when the
 * position's currency is not one we know, or there is no history.
 */
export function calculatePositionCostBasis(
  history: readonly CostBasisExecution[],
  currencyLabel: string | null,
  inAccount?: (execution: CostBasisExecution) => boolean,
  options: CostBasisOptions = {},
): PositionCostBasis | null {
  const currency = currencyOfSecurityLabel(currencyLabel);
  if (!currency || history.length === 0) {
    return null;
  }
  const lastDate = history.reduce<TimelessDateString>(
    (latest, execution) => (execution.trade_date > latest ? execution.trade_date : latest),
    history[0].trade_date,
  );
  const holding = calculateFifoHolding(history, lastDate, currency, options, inAccount);
  return {
    currency,
    amount: holding.costForeign,
    coveredQuantity: holding.coveredUnits,
    unknownCostQuantity: holding.unknownCostUnits,
    openingPositionUnknown: holding.openingPositionUnknown,
  };
}
