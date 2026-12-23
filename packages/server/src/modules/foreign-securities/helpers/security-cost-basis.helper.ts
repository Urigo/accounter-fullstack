import { Currency, SecurityTradeType } from '../../../shared/enums.js';
import {
  addDaysToTimelessDate,
  compareTimelessDates,
} from '../../../shared/helpers/timeless-date.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  executionAmountInCurrency,
  type MatchableExecution,
} from './match-security-executions.helper.js';
import { pairCancellations, pairSameDayReversals } from './security-cancellations.helper.js';
import {
  currencyOfSecurityLabel,
  isCancelledExecution,
  isDividendInKindDistribution,
  isUnitRestatementCandidate,
  tryToSecurityTradeType,
} from './security-execution-enums.helper.js';

/**
 * The purchase cost of the units an execution takes out of a position, first in, first out —
 * replayed from the ingested executions of one security across the owner's portfolio accounts.
 *
 * FIFO is per account: a sale draws only on the lots of the account it was made in, which is how
 * the bank computes and withholds its tax, so its profit/loss figures stay comparable. The whole
 * owner's history is still replayed, because a transfer out of one of the owner's accounts and into
 * another — a move to a new account — carries its lots into the receiving account with their cost
 * and purchase-order place. A transfer in is only taken for such a move when it is of the same
 * units, into another account, within `TRANSFER_PAIRING_WINDOW_DAYS` of the transfer out; any other
 * transfer in came from outside, at no known cost, and a transfer out that nothing pairs with left
 * the owner.
 *
 * Cost is kept in the currency the units were paid in (the cash leg's currency), not converted to
 * shekels. Each lot names the acquisition it came from, so the caller prices it at the rate it
 * needs: the ledger at the rate it was booked into the securities account at, a tax computation at
 * the rate of its acquisition date.
 *
 * A cancelled execution never happened: the bank reports the cancellation as a row of its own and
 * leaves the original as it was, so both are dropped from the replay (`pairCancellations`). A sale
 * the bank does not flag, but that undoes a buy of the same day (same units, same amount), is paired
 * with that buy the same way (`pairSameDayReversals`): the pair leaves the other lots alone, and the
 * sale's own cost is the buy it undoes, so it gains nothing.
 *
 * Only the ingested history is known. Units bought before it starts, or that arrived with no cash
 * leg (a deposit transfer, a stock distribution other than a dividend in kind), have no known cost
 * — reported apart, so the caller can say which it is rather than guess.
 *
 * A dividend in kind is booked as income at the gross value of the shares received, so that value
 * is their cost. It is taken from the execution whether or not its ledger entry was actually
 * booked (a distribution can fail to book, e.g. on withheld tax) — the cost is the event's, not
 * the ledger's.
 *
 * A split or a bonus issue is not income and brings no new cost: the bank books it as a one-sided
 * transfer in of the new units, and it restates the existing lots instead — each lot holds `ratio`
 * times its units at `1 / ratio` of its unit cost, keeping its acquisition, its date and its place
 * in line (`unitRestatementRatio`). A reverse split, if it is booked as a debit of the units it
 * cancels, restates them the other way. Only a row that says so on every count is taken for one;
 * anything less stays a transfer, so the units it brings stay of unknown cost.
 */

export type CostBasisExecution = Pick<
  MatchableExecution,
  | 'id'
  | 'trade_date'
  | 'trade_type'
  | 'security'
  | 'trade_currency'
  | 'settlement_currency'
  | 'net_value_trade_currency'
  | 'net_value_settlement_currency'
  | 'net_value_nis'
  | 'bank_number'
  | 'branch_number'
  | 'account_number'
> & {
  nv: string | null;
  /** The bank's filing bucket; tells a corporate action from a transfer between accounts */
  transaction_type: string;
  /** Zero on a corporate action that restates the unit count */
  trade_price: string | null;
  /** The bank's `IsCancelTransaction`: "כן" on a cancelled execution */
  is_cancel_transaction: string | null;
  /** The bank's payment type label; tells a dividend in kind from other distributions */
  payment_type: string | null;
  /** The value of the units in the trade currency; a dividend in kind's cost */
  trade_gross_value_trade_currency: string | null;
};

/** Units drawn from one acquisition with a known cost */
export type FifoLot = {
  /** The acquisition (a buy or a dividend in kind) the units came from */
  executionId: string;
  /** Its trade date: the acquisition date of the units */
  tradeDate: TimelessDateString;
  units: number;
  /** What those units cost, in the requested currency */
  costForeign: number;
};

export type FifoCostBasis = {
  /** Units the execution takes out of the position */
  redeemedUnits: number;
  /** What the units drawn from lots with a known cost were paid, in the requested currency */
  costForeign: number;
  /** Units drawn from lots with a known cost */
  coveredUnits: number;
  /** Units drawn from lots with no known cost: transfers in, distributions, other currencies */
  unknownCostUnits: number;
  /** Units with no lot at all in the ingested history */
  missingUnits: number;
  /** The earliest ingested execution in the disposal's account: its history is only complete from this day on */
  historyStartDate: TimelessDateString | null;
  /**
   * Units went out of the disposal's account before as many were seen coming in — or lots were
   * transferred in from an account where that happened: the history starts mid-position, with an
   * opening holding of unknown size and cost ahead of every observed lot in FIFO order, so no lot
   * after it can be taken as the definitive cost of what is redeemed. A gap in an unrelated account
   * does not count.
   */
  openingPositionUnknown: boolean;
  /** The lots with a known cost the units were drawn from, oldest first; they add up to `costForeign` */
  lots: FifoLot[];
  /**
   * Why some of the units of unknown cost may have a cost after all, for the accountant to review:
   * a transfer in that looks like a fund series exchange, but that could not be paired with
   * certainty (see `security-series-exchange.helper.ts`)
   */
  reviewNotes?: string[];
};

/**
 * The lots a transfer out handed over to another security, in a fund series exchange: the old
 * series' lots, in FIFO order, with their cost and acquisition (`fifoLotsLeftByTransferOut`)
 */
export type CarriedLots = {
  lots: { units: number; unitCost: number | null; source: LotSource | null }[];
  /** Whether the old series' history started mid-position by then, so these lots may not be all */
  fromOpeningUnknown: boolean;
};

/** What a replay knows from outside the security's own history */
export type CostBasisOptions = {
  /**
   * Lots a transfer in brings from another security, by the transfer in's id: a fund series
   * exchange. Taken only when the transfer in is not a move between the owner's accounts nor a
   * split.
   */
  carriedLots?: ReadonlyMap<string, CarriedLots>;
  /** Why a transfer in's units may have a cost after all, by its id, when nothing carried them */
  reviewNotes?: ReadonlyMap<string, string>;
};

/**
 * How long after a transfer out of one of the owner's accounts a transfer in of the same units to
 * another may arrive and still be the same holding moving
 */
export const TRANSFER_PAIRING_WINDOW_DAYS = 10;

/** Fractional units (funds, ETFs) leave float residue; anything below this counts as nothing */
const UNITS_EPSILON = 1e-6;

/**
 * The bank's feed records each quantity rounded to two decimals. A lot drawn can therefore fall
 * short of the disposed quantity by up to half a hundredth, and the disposal adds half a hundredth
 * of its own: a shortfall within this per-lot tolerance is a rounding residue, not a missing
 * purchase.
 */
export const QUANTITY_ROUNDING_PER_LOT = 0.005;

const quantityRoundingTolerance = (lotsDrawn: number) =>
  lotsDrawn > 0 ? (lotsDrawn + 1) * QUANTITY_ROUNDING_PER_LOT + UNITS_EPSILON : 0;

type LotEffect =
  | 'BUY'
  | 'ADD_AT_GROSS_VALUE'
  | 'ADD_WITHOUT_COST'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'CONSUME'
  | 'NONE';

const LOT_EFFECT: Record<SecurityTradeType, LotEffect> = {
  [SecurityTradeType.Buy]: 'BUY',
  // a dividend in kind is the exception — see `lotEffectOf`. Bonus issues and splits are not
  // income and spread the existing cost instead: the bank books a split as a transfer, which
  // `unitRestatementRatio` recognises. A bonus issue filed here has not been seen, so it stays
  // unknown
  [SecurityTradeType.StockDistribution]: 'ADD_WITHOUT_COST',
  [SecurityTradeType.TransferIn]: 'TRANSFER_IN',
  [SecurityTradeType.TransferInTwoSided]: 'TRANSFER_IN',
  [SecurityTradeType.Sell]: 'CONSUME',
  [SecurityTradeType.Redemption]: 'CONSUME',
  [SecurityTradeType.TransferOut]: 'TRANSFER_OUT',
  [SecurityTradeType.TransferOutTwoSided]: 'TRANSFER_OUT',
  [SecurityTradeType.DividendPayment]: 'NONE',
  [SecurityTradeType.InterestPayment]: 'NONE',
};

/**
 * Within a day, units come in before they go out, and a transfer out comes before the transfer in
 * it pairs with — the day's order is not otherwise known, and this order never draws a lot FIFO
 * would not: a same-day acquisition is the newest lot, reached only once the older ones are gone.
 */
const SAME_DAY_RANK: Record<LotEffect, number> = {
  BUY: 0,
  ADD_AT_GROSS_VALUE: 0,
  ADD_WITHOUT_COST: 0,
  TRANSFER_OUT: 1,
  TRANSFER_IN: 2,
  CONSUME: 3,
  NONE: 4,
};

export type LotSource = Omit<FifoLot, 'units' | 'costForeign'>;

/**
 * `order` is the place in line: the acquisition's position in the replay, kept across transfers so
 * a moved lot takes its purchase-order place among the receiving account's own lots
 */
type Lot = {
  units: number;
  unitCost: number | null;
  order: number;
  source: LotSource | null;
  /** On a lot of unknown cost: why it may have one after all (`CostBasisOptions.reviewNotes`) */
  reviewNote?: string;
};

/** Lots that left one of the owner's accounts, until a transfer in to another takes them in */
type PendingTransfer = {
  execution: CostBasisExecution;
  units: number;
  lots: Lot[];
  /** Whether the source account's history started mid-position by then, so these lots may not be */
  fromOpeningUnknown: boolean;
};

type AccountKey = string;

/** A portfolio account: the bank/branch/account triple the executions carry */
const accountKeyOf = (execution: CostBasisExecution): AccountKey =>
  `${execution.bank_number}-${execution.branch_number}-${execution.account_number}`;

const sameAccount = (a: CostBasisExecution, b: CostBasisExecution) =>
  accountKeyOf(a) === accountKeyOf(b);

/** Whether a transfer in is the arrival of a pending transfer out: a holding moving accounts */
function isArrivalOf(transferIn: CostBasisExecution, units: number, pending: PendingTransfer) {
  const out = pending.execution;
  return (
    Math.abs(pending.units - units) <= UNITS_EPSILON &&
    !sameAccount(out, transferIn) &&
    compareTimelessDates(transferIn.trade_date, out.trade_date) >= 0 &&
    compareTimelessDates(
      transferIn.trade_date,
      addDaysToTimelessDate(out.trade_date, TRANSFER_PAIRING_WINDOW_DAYS),
    ) <= 0
  );
}

function toUnits(nv: string | null): number {
  const units = Number(nv);
  return Number.isFinite(units) && units > 0 ? units : 0;
}

function lotEffectOf(execution: CostBasisExecution, tradeType: SecurityTradeType): LotEffect {
  return isDividendInKindDistribution(execution) ? 'ADD_AT_GROSS_VALUE' : LOT_EFFECT[tradeType];
}

/**
 * A dividend in kind's units cost what they were booked at: their gross value, which is in the
 * trade currency — so it is only known in that currency.
 */
function grossUnitCost(
  execution: CostBasisExecution,
  units: number,
  currency: Currency,
): number | null {
  const tradeCurrency = currencyOfSecurityLabel(execution.trade_currency);
  const gross = Number(execution.trade_gross_value_trade_currency);
  if (tradeCurrency !== currency || !Number.isFinite(gross) || gross <= 0) {
    return null;
  }
  return gross / units;
}

function sameDayRank(execution: CostBasisExecution): number {
  const tradeType = tryToSecurityTradeType(execution.trade_type);
  return tradeType ? SAME_DAY_RANK[lotEffectOf(execution, tradeType)] : SAME_DAY_RANK.NONE;
}

/**
 * Trade date, then the same-day rank, then id — the matcher's order, with the day's in before out.
 * Two disposals of one day go by id, so how the lots split between them is arbitrary; what they
 * take between them is not.
 */
function compareExecutions(a: CostBasisExecution, b: CostBasisExecution): number {
  return (
    compareTimelessDates(a.trade_date, b.trade_date) ||
    sameDayRank(a) - sameDayRank(b) ||
    a.id.localeCompare(b.id)
  );
}

function lotSourceOf(execution: CostBasisExecution): LotSource {
  return { executionId: execution.id, tradeDate: execution.trade_date };
}

/** The lot a buy adds: its units at what was paid for them, when paid in `currency` */
function buyLot(execution: CostBasisExecution, units: number, order: number, currency: Currency) {
  const paid = Math.abs(Number(executionAmountInCurrency(execution, currency) ?? Number.NaN));
  return {
    units,
    unitCost: Number.isFinite(paid) ? paid / units : null,
    order,
    source: lotSourceOf(execution),
  } satisfies Lot;
}

/**
 * The executions that stand: without a cancellation and what it cancels, or a same-day reversing
 * sale and the buy it undoes
 */
function liveExecutions(history: readonly CostBasisExecution[]) {
  const { live } = pairCancellations(history);
  return pairSameDayReversals(live);
}

const sumUnits = (lots: readonly Lot[]) => lots.reduce((sum, lot) => sum + lot.units, 0);

/**
 * How many units each held unit becomes, when a one-sided transfer is the bank restating the
 * holding in place: `ratio` on a split or bonus credit (3 for a 3-for-1 split, crediting twice the
 * holding), `1 / ratio` on a reverse-split debit (leaving a whole fraction of it). Null when the
 * evidence falls short, so the transfer is taken as one:
 * - the row itself must read as a restatement (`isUnitRestatementCandidate`);
 * - the account must hold units, from a history that does not start mid-position — an opening
 *   holding of unknown size would make the observed holding the wrong base;
 * - a credit must be a whole multiple of the holding, a debit must leave a whole fraction of it.
 *   Splits that are not whole multiples (3-for-2) leave fractions the bank settles in cash and
 *   would need that cash leg; they stay transfers.
 *
 * TODO: a reverse split booked as a debit of the whole holding and a credit of the new units, of
 * the same security, has not been seen; replayed as is it leaves the new units of unknown cost.
 */
function unitRestatementRatio(
  execution: CostBasisExecution,
  units: number,
  direction: 'in' | 'out',
  lots: readonly Lot[],
  openingUnknown: boolean,
): number | null {
  if (openingUnknown || !isUnitRestatementCandidate(execution)) {
    return null;
  }
  const held = sumUnits(lots);
  if (held <= UNITS_EPSILON) {
    return null;
  }
  // credited: (ratio - 1) times the holding; debited: all but 1 / ratio of it
  const multiple = direction === 'in' ? units / held : held / (held - units);
  const whole = Math.round(multiple);
  const changedUnits = direction === 'in' ? whole * held : held - held / whole;
  if (
    !Number.isFinite(multiple) ||
    whole < 1 ||
    (direction === 'out' && whole < 2) ||
    Math.abs(changedUnits - units) > UNITS_EPSILON * Math.max(1, whole)
  ) {
    return null;
  }
  return direction === 'in' ? whole + 1 : 1 / whole;
}

/** Each lot keeps its acquisition and place in line; its units scale and its unit cost inversely */
function restateLots(lots: Lot[], ratio: number) {
  for (const lot of lots) {
    lot.units *= ratio;
    if (lot.unitCost != null) {
      lot.unitCost /= ratio;
    }
  }
}

/** Takes `units` off the front of `lots`, returning what was taken lot by lot */
function takeUnits(lots: Lot[], units: number): Lot[] {
  const taken: Lot[] = [];
  let remaining = units;
  while (remaining > UNITS_EPSILON && lots.length > 0) {
    const lot = lots[0];
    const take = Math.min(lot.units, remaining);
    taken.push({ ...lot, units: take });
    lot.units -= take;
    remaining -= take;
    if (lot.units <= UNITS_EPSILON) {
      lots.shift();
    }
  }
  return taken;
}

/** Adds a rounding residue to the last drawn lot without changing what that lot cost in total. */
function absorbRoundingResidue(taken: Lot[], shortfall: number): void {
  const last = taken[taken.length - 1];
  if (!last) {
    return;
  }
  if (last.unitCost == null) {
    last.units += shortfall;
    return;
  }
  const totalCost = last.units * last.unitCost;
  last.units += shortfall;
  last.unitCost = totalCost / last.units;
}

type ReplayState = {
  lotsByAccount: Map<AccountKey, Lot[]>;
  /** Accounts whose history starts mid-position, by their own shortfall or lots moved in from one */
  openingUnknownAccounts: Set<AccountKey>;
  /** Transfers out the replay explained, by execution id; one missing here left the owner */
  explainedTransfersOut: Map<string, ExplainedTransferOut>;
  /** Transfers out no transfer in took in: units that left the owner, or went to another security */
  unpairedTransfersOut: PendingTransfer[];
};

/** How the replay explained a transfer out that did not take units out of the owner's hands */
type ExplainedTransferOut = 'UNIT_RESTATEMENT' | 'MOVED_BETWEEN_ACCOUNTS';

/**
 * Places carried lots among the receiving replay's own by their acquisition date, keeping their
 * own order: each lot's `order` falls just before the first replayed execution traded on or after
 * it was acquired. A lot of unknown acquisition keeps the place of the lot before it.
 */
function placeCarriedLots(
  carried: CarriedLots,
  replayed: readonly CostBasisExecution[],
  arrival: CostBasisExecution,
): Lot[] {
  let anchor: TimelessDateString | null = null;
  const anchors = carried.lots.map(lot => {
    const date = lot.source?.tradeDate ?? anchor;
    anchor =
      date == null || (anchor != null && compareTimelessDates(date, anchor) < 0) ? anchor : date;
    return anchor;
  });
  const firstAnchor = anchors.find(date => date != null) ?? arrival.trade_date;
  return carried.lots.map((lot, index) => {
    const date = anchors[index] ?? firstAnchor;
    let base = replayed.findIndex(
      execution => compareTimelessDates(execution.trade_date, date) >= 0,
    );
    if (base === -1) {
      base = replayed.length;
    }
    return {
      units: lot.units,
      unitCost: lot.unitCost,
      source: lot.source,
      order: base - 1 + (index + 1) / (carried.lots.length + 1),
    };
  });
}

/**
 * Replays the live (uncancelled) executions `include` keeps, in FIFO order, into the lots each of
 * the owner's accounts holds after them
 */
function replayLots(
  history: readonly CostBasisExecution[],
  include: (execution: CostBasisExecution) => boolean,
  currency: Currency,
  options: CostBasisOptions = {},
): ReplayState {
  // a cancellation and the execution it cancels both drop out, as do a reversed buy and its sale
  const { live } = liveExecutions(history);

  const lotsByAccount = new Map<AccountKey, Lot[]>();
  const lotsOf = (execution: CostBasisExecution): Lot[] => {
    const key = accountKeyOf(execution);
    const lots = lotsByAccount.getOrInsertComputed(key, () => []);
    return lots;
  };
  const openingUnknownAccounts = new Set<AccountKey>();
  const pendingTransfers: PendingTransfer[] = [];
  const explainedTransfersOut = new Map<string, ExplainedTransferOut>();

  const replayed = live.filter(include).sort(compareExecutions);
  for (const [order, execution] of replayed.entries()) {
    const tradeType = tryToSecurityTradeType(execution.trade_type);
    const units = toUnits(execution.nv);
    if (!tradeType || units === 0) {
      continue;
    }
    const lots = lotsOf(execution);

    switch (lotEffectOf(execution, tradeType)) {
      case 'BUY':
        lots.push(buyLot(execution, units, order, currency));
        break;
      case 'ADD_AT_GROSS_VALUE':
        lots.push({
          units,
          unitCost: grossUnitCost(execution, units, currency),
          order,
          source: lotSourceOf(execution),
        });
        break;
      case 'ADD_WITHOUT_COST':
        lots.push({ units, unitCost: null, order, source: null });
        break;
      case 'TRANSFER_OUT': {
        const reverseSplit = unitRestatementRatio(
          execution,
          units,
          'out',
          lots,
          openingUnknownAccounts.has(accountKeyOf(execution)),
        );
        if (reverseSplit != null) {
          restateLots(lots, reverseSplit);
          explainedTransfersOut.set(execution.id, 'UNIT_RESTATEMENT');
          break;
        }
        const taken = takeUnits(lots, units);
        const shortfall = units - sumUnits(taken);
        if (shortfall > UNITS_EPSILON) {
          if (shortfall <= quantityRoundingTolerance(taken.length)) {
            absorbRoundingResidue(taken, shortfall);
          } else {
            openingUnknownAccounts.add(accountKeyOf(execution));
          }
        }
        pendingTransfers.push({
          execution,
          units,
          lots: taken,
          fromOpeningUnknown: openingUnknownAccounts.has(accountKeyOf(execution)),
        });
        break;
      }
      case 'TRANSFER_IN': {
        const arrival = pendingTransfers.findIndex(pending =>
          isArrivalOf(execution, units, pending),
        );
        if (arrival === -1) {
          const split = unitRestatementRatio(
            execution,
            units,
            'in',
            lots,
            openingUnknownAccounts.has(accountKeyOf(execution)),
          );
          const carried = split == null ? options.carriedLots?.get(execution.id) : undefined;
          if (split != null) {
            // a split or bonus issue: the same holding in more units, at the same total cost
            restateLots(lots, split);
          } else if (carried) {
            // a fund series exchange: the old series' lots, at their purchase-order place
            const placed = placeCarriedLots(carried, replayed, execution);
            const uncovered = units - sumUnits(placed);
            lots.push(...placed);
            if (uncovered > UNITS_EPSILON) {
              lots.push({ units: uncovered, unitCost: null, order, source: null });
            }
            lots.sort((a, b) => a.order - b.order);
            if (carried.fromOpeningUnknown) {
              openingUnknownAccounts.add(accountKeyOf(execution));
            }
          } else {
            // from outside the owner's accounts
            lots.push({
              units,
              unitCost: null,
              order,
              source: null,
              reviewNote: options.reviewNotes?.get(execution.id),
            });
          }
          break;
        }
        // into this account at their purchase-order place; units the transfer out had no lot for
        // stay unknown
        const [{ lots: moved, fromOpeningUnknown, execution: transferOut }] =
          pendingTransfers.splice(arrival, 1);
        explainedTransfersOut.set(transferOut.id, 'MOVED_BETWEEN_ACCOUNTS');
        const uncovered = units - sumUnits(moved);
        lots.push(...moved);
        if (uncovered > UNITS_EPSILON) {
          lots.push({ units: uncovered, unitCost: null, order, source: null });
        }
        lots.sort((a, b) => a.order - b.order);
        if (fromOpeningUnknown) {
          openingUnknownAccounts.add(accountKeyOf(execution));
        }
        break;
      }
      case 'CONSUME': {
        // more taken out than the history put in means it starts mid-position, unless the
        // shortfall is within the feed's rounding tolerance
        const taken = takeUnits(lots, units);
        const shortfall = units - sumUnits(taken);
        if (shortfall > UNITS_EPSILON && shortfall > quantityRoundingTolerance(taken.length)) {
          openingUnknownAccounts.add(accountKeyOf(execution));
        }
        break;
      }
      case 'NONE':
        break;
    }
  }

  return {
    lotsByAccount,
    openingUnknownAccounts,
    explainedTransfersOut,
    unpairedTransfersOut: pendingTransfers,
  };
}

/**
 * The lots a transfer out took out of the owner's holding, replaying the security's whole history,
 * when no transfer in of the same security took them in: neither a move between the owner's
 * accounts nor a reverse split. These are what a fund series exchange hands over to the new
 * series. Null when the transfer out is not in the history or something else explained it.
 */
export function fifoLotsLeftByTransferOut(
  history: readonly CostBasisExecution[],
  transferOutId: string,
  currency: Currency,
  options: CostBasisOptions = {},
): CarriedLots | null {
  const { unpairedTransfersOut } = replayLots(history, () => true, currency, options);
  const transfer = unpairedTransfersOut.find(pending => pending.execution.id === transferOutId);
  if (!transfer) {
    return null;
  }
  return {
    lots: transfer.lots.map(({ units, unitCost, source }) => ({ units, unitCost, source })),
    fromOpeningUnknown: transfer.fromOpeningUnknown,
  };
}

export function calculateFifoCostBasis(
  history: readonly CostBasisExecution[],
  redemption: CostBasisExecution,
  currency: Currency,
  options: CostBasisOptions = {},
): FifoCostBasis {
  const { lotsByAccount, openingUnknownAccounts } = replayLots(
    history,
    execution => execution.id !== redemption.id && compareExecutions(execution, redemption) < 0,
    currency,
    options,
  );
  const lotsOf = (execution: CostBasisExecution): Lot[] =>
    lotsByAccount.get(accountKeyOf(execution)) ?? [];
  const { live } = pairCancellations(history);

  // a cancelled execution takes nothing out
  const redeemedUnits = isCancelledExecution(redemption) ? 0 : toUnits(redemption.nv);
  // a sale that undoes a buy of the same day takes back that buy, whatever FIFO would draw
  const reversedBuy = liveExecutions(history).pairs.find(
    ({ sale }) => sale.id === redemption.id,
  )?.buy;
  const sourceLots = reversedBuy
    ? [buyLot(reversedBuy, toUnits(reversedBuy.nv), -1, currency)]
    : lotsOf(redemption);
  let costForeign = 0;
  let coveredUnits = 0;
  let unknownCostUnits = 0;
  const costedLots: FifoLot[] = [];
  const taken = takeUnits(sourceLots, redeemedUnits);
  const reviewNotes = new Set<string>();
  for (const lot of taken) {
    if (lot.unitCost == null || !lot.source) {
      unknownCostUnits += lot.units;
      if (lot.reviewNote) {
        reviewNotes.add(lot.reviewNote);
      }
    } else {
      coveredUnits += lot.units;
      costForeign += lot.units * lot.unitCost;
      costedLots.push({ ...lot.source, units: lot.units, costForeign: lot.units * lot.unitCost });
    }
  }
  let missingUnits = redeemedUnits - coveredUnits - unknownCostUnits;
  // A shortfall within the feed's rounding tolerance is residue from the rounded quantities, not
  // a missing purchase: absorb it into the last costed lot (its cost stays what was paid), or into
  // the unknown-cost units when no costed lot was drawn.
  if (missingUnits > UNITS_EPSILON && missingUnits <= quantityRoundingTolerance(taken.length)) {
    if (costedLots.length > 0) {
      const lastCostedLot = costedLots[costedLots.length - 1];
      lastCostedLot.units += missingUnits;
      coveredUnits += missingUnits;
    } else {
      unknownCostUnits += missingUnits;
    }
    missingUnits = 0;
  }

  const historyStartDate = live
    .filter(execution => sameAccount(execution, redemption))
    .reduce<TimelessDateString | null>(
      (earliest, execution) =>
        earliest == null || compareTimelessDates(execution.trade_date, earliest) < 0
          ? execution.trade_date
          : earliest,
      null,
    );

  return {
    redeemedUnits,
    costForeign,
    coveredUnits,
    unknownCostUnits,
    missingUnits: missingUnits > UNITS_EPSILON ? missingUnits : 0,
    historyStartDate,
    openingPositionUnknown: openingUnknownAccounts.has(accountKeyOf(redemption)),
    lots: costedLots,
    reviewNotes: [...reviewNotes],
  };
}

/** What the owner holds of one security at the end of a day, across their accounts */
export type FifoHolding = {
  /** Units held, by the ingested history */
  units: number;
  /** Units with a known cost */
  coveredUnits: number;
  /** What the units with a known cost were paid, in the requested currency */
  costForeign: number;
  /** Units held with no known cost: transfers in from outside, distributions, other currencies */
  unknownCostUnits: number;
  /**
   * An account that still holds units has a history that starts mid-position, so the units it
   * really holds, and their cost, are not known
   */
  openingPositionUnknown: boolean;
  /** The lots with a known cost still held, oldest first; they add up to `costForeign` */
  lots: FifoLot[];
};

/**
 * The lots the owner still holds of one security at the end of `date` (every execution traded on
 * or before it), first in, first out — the cost of what a year-end valuation measures. A transfer
 * out that no transfer in of the owner's took in by then has left the holding.
 *
 * `inAccount` narrows the holding to the accounts it keeps, still replaying the whole history, so
 * lots moved in from another of the owner's accounts keep their cost.
 */
export function calculateFifoHolding(
  history: readonly CostBasisExecution[],
  date: TimelessDateString,
  currency: Currency,
  options: CostBasisOptions = {},
  inAccount?: (execution: CostBasisExecution) => boolean,
): FifoHolding {
  const { lotsByAccount, openingUnknownAccounts } = replayLots(
    history,
    execution => compareTimelessDates(execution.trade_date, date) <= 0,
    currency,
    options,
  );

  const holding: FifoHolding = {
    units: 0,
    coveredUnits: 0,
    costForeign: 0,
    unknownCostUnits: 0,
    openingPositionUnknown: false,
    lots: [],
  };
  const keptAccounts = inAccount && new Set(history.filter(inAccount).map(accountKeyOf));
  const heldLots: Lot[] = [];
  for (const [account, lots] of lotsByAccount) {
    const accountUnits = sumUnits(lots);
    if (accountUnits <= UNITS_EPSILON || (keptAccounts && !keptAccounts.has(account))) {
      continue;
    }
    if (openingUnknownAccounts.has(account)) {
      holding.openingPositionUnknown = true;
    }
    heldLots.push(...lots);
  }
  heldLots.sort((a, b) => a.order - b.order);
  for (const lot of heldLots) {
    if (lot.units <= UNITS_EPSILON) {
      continue;
    }
    holding.units += lot.units;
    if (lot.unitCost == null || !lot.source) {
      holding.unknownCostUnits += lot.units;
    } else {
      holding.coveredUnits += lot.units;
      holding.costForeign += lot.units * lot.unitCost;
      holding.lots.push({ ...lot.source, units: lot.units, costForeign: lot.units * lot.unitCost });
    }
  }
  return holding;
}

/**
 * What a transfer out of units did, by the same replay the cost basis is worked out from:
 * - `CANCELLED`: it is a cancellation, or the bank cancelled it (`pairCancellations`);
 * - `UNIT_RESTATEMENT`: a reverse split restating the holding in place (`unitRestatementRatio`);
 * - `MOVED_BETWEEN_ACCOUNTS`: a transfer in to another of the owner's accounts took its units in;
 * - `AWAITING_TRANSFER_IN`: nothing took its units in yet, but one still may: `asOf` is within
 *   `TRANSFER_PAIRING_WINDOW_DAYS` of it;
 * - `LEFT_OWNER`: the units left the owner's hands. The cost basis consumes their lots, so a
 *   removal with no cash leg has to book that cost out of the securities account itself.
 *
 * Null for an execution that is not a transfer out.
 */
export type UnitRemovalKind =
  'CANCELLED' | ExplainedTransferOut | 'AWAITING_TRANSFER_IN' | 'LEFT_OWNER';

export function classifyUnitRemoval(
  history: readonly CostBasisExecution[],
  removal: CostBasisExecution,
  asOf: TimelessDateString,
): UnitRemovalKind | null {
  const tradeType = tryToSecurityTradeType(removal.trade_type);
  if (tradeType == null || LOT_EFFECT[tradeType] !== 'TRANSFER_OUT') {
    return null;
  }
  const all = [...history.filter(execution => execution.id !== removal.id), removal];
  if (
    isCancelledExecution(removal) ||
    !pairCancellations(all).live.some(execution => execution.id === removal.id)
  ) {
    return 'CANCELLED';
  }
  // the lots' costs play no part in how a transfer is explained, so any currency does
  const { explainedTransfersOut } = replayLots(all, () => true, Currency.Usd);
  const explained = explainedTransfersOut.get(removal.id);
  if (explained) {
    return explained;
  }
  const windowEnd = addDaysToTimelessDate(removal.trade_date, TRANSFER_PAIRING_WINDOW_DAYS);
  return compareTimelessDates(asOf, windowEnd) <= 0 ? 'AWAITING_TRANSFER_IN' : 'LEFT_OWNER';
}
