import { Currency } from '../../../shared/enums.js';
import type {
  BusinessTransactionProto,
  CurrencySum,
  RawBusinessTransactionsSum,
} from '../../../shared/types/index.js';
import type { IGetLedgerRecordsByChargesIdsResult } from '../../ledger/types.js';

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
 * Sets the opening balance of every account and adds the accounts that have an opening balance but
 * no movement in the period.
 *
 * - A balance-sheet account opens at its balance before the period.
 * - A profit & loss account opens at zero. Its balance before the period is added to
 *   `priorYearsResult`, the retained earnings of the earlier periods.
 *
 * All amounts are local currency, credit minus debit. Mutates and returns `periodSums`.
 */
export function applyOpeningBalances(
  periodSums: Record<string, RawBusinessTransactionsSum>,
  priorSums: Record<string, RawBusinessTransactionsSum>,
  isProfitLossEntity: (entityId: string) => boolean,
  defaultLocalCurrency: Currency,
): { sums: Record<string, RawBusinessTransactionsSum>; priorYearsResult: number } {
  let priorYearsResult = 0;

  for (const sum of Object.values(periodSums)) {
    sum.openingBalance = 0;
  }

  for (const [entityId, prior] of Object.entries(priorSums)) {
    const priorBalance = prior[defaultLocalCurrency].total;
    if (isProfitLossEntity(entityId)) {
      priorYearsResult += priorBalance;
      continue;
    }

    periodSums[entityId] ??= emptyBusinessTransactionsSum(entityId);
    periodSums[entityId].openingBalance = priorBalance;
  }

  return { sums: periodSums, priorYearsResult };
}
