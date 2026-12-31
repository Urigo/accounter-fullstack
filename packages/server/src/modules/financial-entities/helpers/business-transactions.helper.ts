import { Currency } from '../../../shared/enums.js';
import { todayTimelessDate } from '../../../shared/helpers/index.js';
import type {
  BusinessTransactionProto,
  CurrencySum,
  RawBusinessTransactionsSum,
  TimelessDateString,
} from '../../../shared/types/index.js';
import type { IGetLedgerRecordsByChargesIdsResult } from '../../ledger/types.js';

/** A foreign balance smaller than this is the float noise of many amounts, not a balance. */
const MIN_FOREIGN_BALANCE = 1e-6;

/** The balances of a sum in the foreign currencies that have one. */
function foreignBalances(
  sum: RawBusinessTransactionsSum,
  defaultLocalCurrency: Currency,
): Partial<Record<Currency, number>> {
  const balances: Partial<Record<Currency, number>> = {};
  for (const currency of Object.values(Currency)) {
    const { total } = sum[currency];
    if (currency !== defaultLocalCurrency && Math.abs(total) >= MIN_FOREIGN_BALANCE) {
      balances[currency] = total;
    }
  }
  return balances;
}

function emptyBusinessTransactionsSum(businessId: string): RawBusinessTransactionsSum {
  return {
    ...(Object.fromEntries(
      Object.values(Currency).map(currency => [currency, { credit: 0, debit: 0, total: 0 }]),
    ) as Record<Currency, CurrencySum>),
    businessId,
    fingerprintTuples: [],
  };
}

export function handleBusinessLedgerRecord(
  rawRes: Record<string, RawBusinessTransactionsSum>,
  businessId: string,
  currency: Currency,
  isCredit: boolean,
  stringifiedAmount: string | null,
  stringifiedForeignAmount: string | null,
  defaultLocalCurrency: Currency,
) {
  const amount = stringifiedAmount ? parseFloat(stringifiedAmount) : 0;
  const foreignAmount = stringifiedForeignAmount ? parseFloat(stringifiedForeignAmount) : 0;

  rawRes[businessId] ??= emptyBusinessTransactionsSum(businessId);

  const record = rawRes[businessId];
  record[defaultLocalCurrency].credit += isCredit ? amount : 0;
  record[defaultLocalCurrency].debit += isCredit ? 0 : amount;
  record[defaultLocalCurrency].total += (isCredit ? 1 : -1) * amount;

  if (currency !== defaultLocalCurrency) {
    const foreignInfo = record[currency];

    foreignInfo.credit += isCredit ? foreignAmount : 0;
    foreignInfo.debit += isCredit ? 0 : foreignAmount;
    foreignInfo.total += (isCredit ? 1 : -1) * foreignAmount;
  }
}

export function handleBusinessTransaction(
  record: IGetLedgerRecordsByChargesIdsResult,
  businessId: string,
  counterpartyId: string | null = null,
  isCredit: boolean,
  stringifiedAmount: string | null,
  stringifiedForeignAmount: string | null,
): BusinessTransactionProto {
  const amount = stringifiedAmount ? parseFloat(stringifiedAmount) : 0;
  const foreignAmount = stringifiedForeignAmount ? parseFloat(stringifiedForeignAmount) : 0;

  const rawTransaction: BusinessTransactionProto = {
    amount,
    businessId,
    counterAccountId: counterpartyId ?? undefined,
    currency: record.currency as Currency,
    details: record.description ?? undefined,
    isCredit,
    ownerID: record.owner_id!,
    foreignAmount,
    date: record.invoice_date,
    reference: record.reference1 ?? undefined,
    chargeId: record.charge_id,
  };
  return rawTransaction;
}

/**
 * Whether a sort code is a profit & loss account: revenue (800) through income tax (999). Every
 * other sort code is a balance-sheet account. Covers the lines of the Profit & Loss report
 * (`PROFIT_LOSS_SORT_CODES` in the reports module) and income tax (999).
 */
export function isProfitLossSortCode(sortCode: number | null | undefined): boolean {
  return sortCode != null && sortCode >= 800 && sortCode <= 999;
}

/**
 * The tax year a report over a period counts as: the year the period ends in, or this year when it
 * has no end. Its accounts are classified by the sort codes they had in that year, as on the yearly
 * ledger.
 */
export function reportYearOfPeriod(toDate: TimelessDateString | null | undefined): number {
  return Number((toDate ?? todayTimelessDate()).slice(0, 4));
}

/**
 * Closes the profit & loss accounts of the earlier periods: the one rule for "balances before a
 * date" that every report with opening balances shares (the trial balance and the yearly ledger).
 *
 * - A balance-sheet account opens at its balance before the period. An account with no sort code
 *   counts as one.
 * - A profit & loss account opens at zero and is left out of `openingBalances`. Its balance before
 *   the period is added to `priorYearsResult`, the retained earnings of the earlier periods.
 *
 * So the opening balances plus `priorYearsResult` add up to what the given balances add up to:
 * zero for balanced books. Amounts are local currency, credit minus debit.
 */
export function closeProfitLossBalances(
  balancesBeforePeriod: Iterable<readonly [entityId: string, balance: number]>,
  isProfitLossEntity: (entityId: string) => boolean,
): { openingBalances: Map<string, number>; priorYearsResult: number } {
  const openingBalances = new Map<string, number>();
  let priorYearsResult = 0;

  for (const [entityId, balance] of balancesBeforePeriod) {
    if (isProfitLossEntity(entityId)) {
      priorYearsResult += balance;
    } else {
      openingBalances.set(entityId, balance);
    }
  }

  return { openingBalances, priorYearsResult };
}

/**
 * Sets the opening balance of every account and adds the accounts that have an opening balance but
 * no movement in the period, by the rule of {@link closeProfitLossBalances}.
 *
 * With `retainedEarningsAccountId` the prior years' result is part of that account's opening
 * balance, and the account gets a row even with no balance or movement of its own. Without it the
 * result is only returned, for a line of its own.
 *
 * A balance-sheet account also opens at its balance in each foreign currency. The prior years'
 * result is in the local currency only, so it adds nothing to the foreign balances of the retained
 * earnings account.
 *
 * All other amounts are local currency, credit minus debit. Mutates and returns `periodSums`.
 */
export function applyOpeningBalances(
  periodSums: Record<string, RawBusinessTransactionsSum>,
  priorSums: Record<string, RawBusinessTransactionsSum>,
  isProfitLossEntity: (entityId: string) => boolean,
  defaultLocalCurrency: Currency,
  retainedEarningsAccountId: string | null = null,
): { sums: Record<string, RawBusinessTransactionsSum>; priorYearsResult: number } {
  for (const sum of Object.values(periodSums)) {
    sum.openingBalance = 0;
    sum.foreignOpeningBalances = {};
  }

  const { openingBalances, priorYearsResult } = closeProfitLossBalances(
    Object.entries(priorSums).map(
      ([entityId, prior]) => [entityId, prior[defaultLocalCurrency].total] as const,
    ),
    isProfitLossEntity,
  );

  for (const [entityId, openingBalance] of openingBalances) {
    periodSums[entityId] ??= emptyBusinessTransactionsSum(entityId);
    periodSums[entityId].openingBalance = openingBalance;
    periodSums[entityId].foreignOpeningBalances = foreignBalances(
      priorSums[entityId],
      defaultLocalCurrency,
    );
  }

  if (retainedEarningsAccountId) {
    periodSums[retainedEarningsAccountId] ??=
      emptyBusinessTransactionsSum(retainedEarningsAccountId);
    const retainedEarnings = periodSums[retainedEarningsAccountId];
    retainedEarnings.openingBalance = (retainedEarnings.openingBalance ?? 0) + priorYearsResult;
  }

  return { sums: periodSums, priorYearsResult };
}

/**
 * The income transfer (העברת הכנסות) of a period, computed and never posted: every profit and loss
 * account is closed to zero by a movement opposite to its balance of the period, and the period's
 * result, the sum of those balances, is credited to retained earnings (debited in a loss). Total
 * debits and total credits grow by the same amount, so a balanced trial balance stays balanced.
 *
 * With `retainedEarningsAccountId` the result is posted on that account's row, which is added when
 * the account has none. Without it the result is only returned, for a line of its own.
 *
 * Only the local currency sums change: the foreign currency sums keep the period's movement, and
 * the closed accounts are marked as having no closing balance in them.
 * Amounts are credit minus debit. Mutates and returns `periodSums`.
 */
export function transferIncomeToRetainedEarnings(
  periodSums: Record<string, RawBusinessTransactionsSum>,
  isProfitLossEntity: (entityId: string) => boolean,
  defaultLocalCurrency: Currency,
  retainedEarningsAccountId: string | null = null,
): { sums: Record<string, RawBusinessTransactionsSum>; periodResult: number } {
  let periodResult = 0;

  for (const [entityId, sum] of Object.entries(periodSums)) {
    if (!isProfitLossEntity(entityId)) {
      continue;
    }
    const local = sum[defaultLocalCurrency];
    const balance = local.total;
    periodResult += balance;
    if (balance > 0) {
      local.debit += balance;
    } else {
      local.credit -= balance;
    }
    local.total = 0;
    sum.closedByIncomeTransfer = true;
  }

  if (retainedEarningsAccountId) {
    periodSums[retainedEarningsAccountId] ??=
      emptyBusinessTransactionsSum(retainedEarningsAccountId);
    const local = periodSums[retainedEarningsAccountId][defaultLocalCurrency];
    if (periodResult > 0) {
      local.credit += periodResult;
    } else {
      local.debit -= periodResult;
    }
    local.total += periodResult;
  }

  return { sums: periodSums, periodResult };
}

/**
 * The balance one account opens a period with, by the rule every report with opening balances
 * shares. Amounts are local currency, credit minus debit.
 *
 * - A balance-sheet account, or one with no sort code: its balance before the period.
 * - A profit and loss account: what it accumulated since 1 January of the period's year, so zero
 *   for a period that starts on 1 January.
 * - The retained earnings account: its own balance before the period plus the result of the profit
 *   and loss accounts of the earlier years.
 *
 * @param balancesBeforePeriod every account's balance from the records before the period
 * @param balancesBeforeYear every account's balance from the records before 1 January of the
 *   period's year; the same balances when the period starts on that day
 */
export function accountOpeningBalance(params: {
  accountId: string;
  balancesBeforePeriod: ReadonlyMap<string, number>;
  balancesBeforeYear: ReadonlyMap<string, number>;
  isProfitLossEntity: (entityId: string) => boolean;
  retainedEarningsAccountId: string | null;
}): number {
  const {
    accountId,
    balancesBeforePeriod,
    balancesBeforeYear,
    isProfitLossEntity,
    retainedEarningsAccountId,
  } = params;
  const beforePeriod = balancesBeforePeriod.get(accountId) ?? 0;
  if (isProfitLossEntity(accountId)) {
    return beforePeriod - (balancesBeforeYear.get(accountId) ?? 0);
  }
  if (accountId === retainedEarningsAccountId) {
    return (
      beforePeriod +
      closeProfitLossBalances(balancesBeforeYear, isProfitLossEntity).priorYearsResult
    );
  }
  return beforePeriod;
}
