import type { Injector } from 'graphql-modules';
import {
  SecurityTradeType,
  SecurityTransactionType,
  type Currency,
} from '../../../shared/enums.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import { ForeignSecuritiesProvider } from '../providers/foreign-securities.provider.js';
import type { SecurityExecutionRow } from '../types.js';
import { pairCancellations } from './security-cancellations.helper.js';
import {
  fifoLotsLeftByTransferOut,
  type CarriedLots,
  type CostBasisExecution,
  type CostBasisOptions,
} from './security-cost-basis.helper.js';
import {
  isCancelledExecution,
  transactionTypeToRaw,
  tryToSecurityTradeType,
} from './security-execution-enums.helper.js';

/**
 * A fund series exchange: a fund moves its holders to a new series, with a new security number.
 * The bank books it as two rows of the same account on the same day, both filed under corporate
 * actions and with no cash: a transfer out of the old series and a transfer in of the same units of
 * the new one. The payment type varies (a compulsory tender offer, a share consolidation), and so
 * does the trade price (zero on the transfer out of a consolidation, the fund's price on the
 * transfer in).
 *
 * It is not a disposal: the new series takes over the cost, acquisition date and acquisition order
 * of the old series' lots. FIFO replays one security at a time, so the new series' replay is
 * seeded with the lots the old series' transfer out took away (`CostBasisOptions.carriedLots`),
 * replayed from the old series' own whole history — which may itself have come from an exchange.
 *
 * A pair is only taken when it is certain: equal units, and exactly one candidate on each side.
 * Anything less is left as a transfer in of unknown cost, with a note for the accountant's review
 * (`CostBasisOptions.reviewNotes`), so a disposal that needs that cost says why it may have one.
 */

/** Fractional units (funds, ETFs) leave float residue; anything below this counts as nothing */
const UNITS_EPSILON = 1e-6;

/** What pairing needs of an execution beyond its cost-basis fields */
export type SeriesExchangeExecution = CostBasisExecution & {
  isin?: string | null;
  symbol?: string | null;
};

const isZeroOrBlank = (value: string | null | undefined) =>
  value == null || value.trim() === '' || Number(value) === 0;

function unitsOf(execution: CostBasisExecution): number {
  const units = Number(execution.nv);
  return Number.isFinite(units) && units > 0 ? units : 0;
}

/**
 * A live one-sided transfer of units that moved no cash: the shape of either leg of a series
 * exchange, whatever bucket the bank filed it under
 */
function isNoCashTransfer(execution: CostBasisExecution): boolean {
  const tradeType = tryToSecurityTradeType(execution.trade_type);
  return (
    (tradeType === SecurityTradeType.TransferIn || tradeType === SecurityTradeType.TransferOut) &&
    !isCancelledExecution(execution) &&
    unitsOf(execution) > 0 &&
    isZeroOrBlank(execution.net_value_trade_currency) &&
    isZeroOrBlank(execution.net_value_settlement_currency) &&
    isZeroOrBlank(execution.net_value_nis) &&
    isZeroOrBlank(execution.trade_gross_value_trade_currency)
  );
}

const isCorporateAction = (execution: CostBasisExecution) =>
  execution.transaction_type ===
  transactionTypeToRaw[SecurityTransactionType.PaymentsAndCorporateActions];

/**
 * Whether an execution reads, from the row alone, like one leg of a fund series exchange: a
 * one-sided transfer in or out, filed under corporate actions, with no cash. Not enough by itself:
 * only `pairSeriesExchange` decides whether it is one. A split restatement has the same shape, so a
 * caller looking for something else (a removal of units to fees, say) should also leave out the
 * transfers `pairSeriesExchange` pairs.
 */
export function isSeriesExchangeLeg(execution: CostBasisExecution): boolean {
  return isNoCashTransfer(execution) && isCorporateAction(execution);
}

const isTransferIn = (execution: CostBasisExecution) =>
  tryToSecurityTradeType(execution.trade_type) === SecurityTradeType.TransferIn;

const isTransferOut = (execution: CostBasisExecution) =>
  tryToSecurityTradeType(execution.trade_type) === SecurityTradeType.TransferOut;

const sameAccount = (a: CostBasisExecution, b: CostBasisExecution) =>
  a.bank_number === b.bank_number &&
  a.branch_number === b.branch_number &&
  a.account_number === b.account_number;

/** Two rows of different securities: different bank keys, and not one ISIN under two keys */
function isOtherSecurity(a: SeriesExchangeExecution, b: SeriesExchangeExecution): boolean {
  return a.security !== b.security && !(a.isin && b.isin && a.isin === b.isin);
}

const sameUnits = (a: CostBasisExecution, b: CostBasisExecution) =>
  Math.abs(unitsOf(a) - unitsOf(b)) <= UNITS_EPSILON;

const accountOf = (execution: CostBasisExecution) =>
  `${execution.bank_number}-${execution.branch_number}-${execution.account_number}`;

const describeLeg = (execution: SeriesExchangeExecution) =>
  `${unitsOf(execution)} units of ${execution.symbol ?? execution.security}`;

function reviewNoteOf(transferIn: SeriesExchangeExecution, why: string): string {
  return `The transfer in of ${describeLeg(transferIn)} on ${transferIn.trade_date} into account ${accountOf(transferIn)} looks like a fund series exchange (a corporate action with no cash), but ${why}. Review it: if it is an exchange, its units take over the old series' purchase cost, date and order.`;
}

export type SeriesExchangePairing<T extends SeriesExchangeExecution> =
  | { kind: 'EXCHANGE'; transferOut: T }
  | { kind: 'NEAR_MISS'; reviewNote: string }
  | { kind: 'NONE' };

/**
 * Whether a transfer in is the new series' side of a fund series exchange, among the executions of
 * the owner's other securities traded the same day (any extra rows are ignored): paired with the
 * one transfer out of another security in the same account, both corporate actions with no cash, of
 * the same units, when nothing else that day could be either side. A near miss — no transfer out of
 * the same units, more than one, or one filed under another bucket — is reported, not paired. A
 * transfer in with no transfer out of another security beside it at all is not an exchange.
 */
export function pairSeriesExchange<T extends SeriesExchangeExecution>(
  transferIn: T,
  sameDay: readonly T[],
): SeriesExchangePairing<T> {
  if (!isTransferIn(transferIn) || !isSeriesExchangeLeg(transferIn)) {
    return { kind: 'NONE' };
  }
  const day = sameDay.filter(
    execution =>
      execution.id !== transferIn.id &&
      sameAccount(execution, transferIn) &&
      execution.trade_date === transferIn.trade_date &&
      isNoCashTransfer(execution),
  );
  const outs = day.filter(
    execution => isTransferOut(execution) && isOtherSecurity(execution, transferIn),
  );
  if (outs.length === 0) {
    return { kind: 'NONE' };
  }

  const matchingOuts = outs.filter(out => sameUnits(out, transferIn));
  if (matchingOuts.length === 0) {
    return {
      kind: 'NEAR_MISS',
      reviewNote: reviewNoteOf(
        transferIn,
        `the transfers out of other securities that day are of other units (${outs.map(describeLeg).join('; ')})`,
      ),
    };
  }
  if (matchingOuts.length > 1) {
    return {
      kind: 'NEAR_MISS',
      reviewNote: reviewNoteOf(
        transferIn,
        `more than one transfer out of another security that day is of the same units (${matchingOuts.map(describeLeg).join('; ')})`,
      ),
    };
  }
  const [transferOut] = matchingOuts;
  if (!isCorporateAction(transferOut)) {
    return {
      kind: 'NEAR_MISS',
      reviewNote: reviewNoteOf(
        transferIn,
        `the transfer out of ${describeLeg(transferOut)} that day is filed under "${transferOut.transaction_type}", not corporate actions`,
      ),
    };
  }
  // the transfer out must be the exchange of this transfer in alone
  const rivals = day.filter(
    execution =>
      isTransferIn(execution) &&
      isSeriesExchangeLeg(execution) &&
      isOtherSecurity(execution, transferOut) &&
      sameUnits(execution, transferOut),
  );
  if (rivals.length > 0) {
    return {
      kind: 'NEAR_MISS',
      reviewNote: reviewNoteOf(
        transferIn,
        `another transfer in that day (${rivals.map(describeLeg).join('; ')}) could be the new series of the same transfer out of ${describeLeg(transferOut)}`,
      ),
    };
  }
  return { kind: 'EXCHANGE', transferOut };
}

/** Where the executions a series exchange is resolved from come from */
export type SeriesExchangeSource<T extends SeriesExchangeExecution> = {
  /** The owner's executions of every security traded on an execution's trade date */
  executionsOnTradeDateOf(execution: T): Promise<readonly T[]>;
  /** Every execution of an execution's security across the owner's accounts */
  historyOf(execution: T): Promise<readonly T[]>;
};

/** What a security's replay needs to know of the series exchanges it came from */
export type SeriesExchanges<T extends SeriesExchangeExecution> = Required<CostBasisOptions> & {
  /** Each old series the carried lots came from, by the transfer in that took them, with its history */
  sources: Map<string, { transferOut: T; history: readonly T[] }>;
};

/**
 * The lots each series exchange in a security's history brings in, and the notes on the transfers
 * in that looked like one but could not be paired. Follows a chain of exchanges back to the
 * original purchases; a security already on the chain is not replayed again.
 */
export async function resolveSeriesExchanges<T extends SeriesExchangeExecution>(
  history: readonly T[],
  currency: Currency,
  source: SeriesExchangeSource<T>,
  visited: ReadonlySet<string> = new Set(),
): Promise<SeriesExchanges<T>> {
  const carriedLots = new Map<string, CarriedLots>();
  const reviewNotes = new Map<string, string>();
  const sources = new Map<string, { transferOut: T; history: readonly T[] }>();
  const onChain = new Set([...visited, ...history.map(execution => execution.security)]);

  const transfersIn = pairCancellations(history).live.filter(
    execution => isTransferIn(execution) && isSeriesExchangeLeg(execution),
  );
  for (const transferIn of transfersIn) {
    const pairing = pairSeriesExchange(
      transferIn,
      await source.executionsOnTradeDateOf(transferIn),
    );
    if (pairing.kind === 'NEAR_MISS') {
      reviewNotes.set(transferIn.id, pairing.reviewNote);
      continue;
    }
    if (pairing.kind === 'NONE') {
      continue;
    }
    const { transferOut } = pairing;
    const unexplained = (why: string) =>
      reviewNotes.set(
        transferIn.id,
        reviewNoteOf(transferIn, `its transfer out of ${describeLeg(transferOut)} ${why}`),
      );
    if (onChain.has(transferOut.security)) {
      unexplained('comes back to a security already on the chain of exchanges');
      continue;
    }
    const oldHistory = await source.historyOf(transferOut);
    if (!oldHistory.some(execution => execution.id === transferOut.id)) {
      unexplained('is not in the history of a known security');
      continue;
    }
    const nested = await resolveSeriesExchanges(oldHistory, currency, source, onChain);
    const carried = fifoLotsLeftByTransferOut(oldHistory, transferOut.id, currency, nested);
    if (!carried) {
      unexplained('is taken in by a transfer in of its own security, or restates its units');
      continue;
    }
    carriedLots.set(transferIn.id, carried);
    sources.set(transferIn.id, { transferOut, history: oldHistory });
    for (const [id, nestedSource] of nested.sources) {
      sources.set(id, nestedSource);
    }
  }
  return { carriedLots, reviewNotes, sources };
}

/**
 * Every execution of the old series the carried lots came from, along the whole chain: what a
 * caller looks a lot's acquisition up in
 */
export function seriesExchangeSourceExecutions<T extends SeriesExchangeExecution>(
  exchanges: SeriesExchanges<T>,
): T[] {
  return [...exchanges.sources.values()].flatMap(({ history }) => history);
}

/** Resolves series exchanges from the database, for one owner; memoised per day */
export function ownerSeriesExchangeSource(
  injector: Injector,
  ownerId: string,
): SeriesExchangeSource<SecurityExecutionRow> {
  return providerSeriesExchangeSource(injector.get(ForeignSecuritiesProvider), ownerId);
}

/** The same, from a provider directly: for another provider, which has no injector */
export function providerSeriesExchangeSource(
  provider: ForeignSecuritiesProvider,
  ownerId: string,
): SeriesExchangeSource<SecurityExecutionRow> {
  const byDate = new Map<TimelessDateString, Promise<SecurityExecutionRow[]>>();
  return {
    executionsOnTradeDateOf(execution) {
      let executions = byDate.get(execution.trade_date);
      if (!executions) {
        executions = provider.getOwnerExecutionsByTradeDates({
          ownerId,
          fromDate: execution.trade_date,
          toDate: execution.trade_date,
          tradeTypes: [SecurityTradeType.TransferIn, SecurityTradeType.TransferOut],
        });
        byDate.set(execution.trade_date, executions);
      }
      return executions;
    },
    historyOf: execution => provider.getSecurityOwnerHistory(execution, ownerId),
  };
}

/**
 * Resolves series exchanges from executions already loaded, grouped by security: every execution
 * of the owner (e.g. a whole portfolio's, for a year-end valuation)
 */
export function loadedSeriesExchangeSource<T extends SeriesExchangeExecution>(
  histories: Iterable<readonly T[]>,
): SeriesExchangeSource<T> {
  const historyByExecutionId = new Map<string, readonly T[]>();
  const byDate = new Map<TimelessDateString, T[]>();
  for (const history of histories) {
    for (const execution of history) {
      historyByExecutionId.set(execution.id, history);
      const day = byDate.get(execution.trade_date);
      if (day) {
        day.push(execution);
      } else {
        byDate.set(execution.trade_date, [execution]);
      }
    }
  }
  return {
    executionsOnTradeDateOf: async execution => byDate.get(execution.trade_date) ?? [],
    historyOf: async execution => historyByExecutionId.get(execution.id) ?? [],
  };
}
