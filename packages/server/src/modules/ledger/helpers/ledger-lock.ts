import type { Injector } from 'graphql-modules';
import { maxTimelessDate, minTimelessDate } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  getChargeDocumentsMeta,
  getChargeLedgerMeta,
  getChargeTransactionsMeta,
} from '../../charges/helpers/common.helper.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';

export function getMinDate(
  dates: (TimelessDateString | null | undefined)[],
): TimelessDateString | null {
  return minTimelessDate(...dates);
}

/**
 * The lower bound to pre-filter charges by before checking each one for ledger changes: the later
 * of the ledger lock and the caller's own `fromAnyDate`.
 *
 * It must be applied as `fromAnyDate`, never `fromDate`. `fromDate` only reads document,
 * transaction and securities dates, so it drops every charge whose only dates are on its ledger
 * records — the year-end financial charges (revaluation, tax expenses, depreciation, reserves,
 * bank deposits). `fromAnyDate` keeps any charge with a date on or after the bound; the ones that
 * still reach back past the lock are then skipped one by one by `isChargeLocked`.
 */
export function getLedgerValidationFromAnyDate(
  ledgerLock: TimelessDateString | null | undefined,
  fromAnyDate: TimelessDateString | null | undefined,
): TimelessDateString | undefined {
  return maxTimelessDate(ledgerLock, fromAnyDate) ?? undefined;
}

/** Whether a charge's date range starts on/before the lock and continues after it. */
export function chargeDatesSpanLock(
  minDate: TimelessDateString | null | undefined,
  maxDate: TimelessDateString | null | undefined,
  lockDate: TimelessDateString | null | undefined,
): boolean {
  return !!lockDate && !!minDate && !!maxDate && minDate <= lockDate && lockDate < maxDate;
}

export async function isChargeLocked(
  charge: IGetChargesByIdsResult,
  injector: Injector,
  lockDate?: TimelessDateString,
): Promise<boolean> {
  const { minDate } = await getChargeLedgerDateBounds(charge, injector, lockDate);
  if (!lockDate || !minDate) {
    return false;
  }
  return lockDate >= minDate;
}

/**
 * Whether the charge spans the ledger lock (some date on/before it and some after it). Such
 * charges are only partially locked; the validation status uses this to keep them visible as
 * needing attention instead of treating them as fully locked/VALID.
 */
export async function chargeSpansLedgerLock(
  charge: IGetChargesByIdsResult,
  injector: Injector,
  lockDate?: TimelessDateString,
): Promise<boolean> {
  const { minDate, maxDate } = await getChargeLedgerDateBounds(charge, injector, lockDate);
  return chargeDatesSpanLock(minDate, maxDate, lockDate);
}

async function getChargeLedgerDateBounds(
  charge: IGetChargesByIdsResult,
  injector: Injector,
  lockDate?: TimelessDateString,
): Promise<{
  minDate: TimelessDateString | null;
  maxDate: TimelessDateString | null;
}> {
  if (!lockDate) {
    return { minDate: null, maxDate: null };
  }

  const [
    {
      transactionsMinDebitDate,
      transactionsMinEventDate,
      transactionsMaxDebitDate,
      transactionsMaxEventDate,
    },
    { ledgerMinInvoiceDate, ledgerMinValueDate, ledgerMaxInvoiceDate, ledgerMaxValueDate },
    { documentsMinDate, documentsMaxDate },
  ] = await Promise.all([
    getChargeTransactionsMeta(charge, injector),
    getChargeLedgerMeta(charge, injector),
    getChargeDocumentsMeta(charge, injector),
  ]);

  return {
    minDate: getMinDate([
      ledgerMinInvoiceDate,
      ledgerMinValueDate,
      transactionsMinDebitDate,
      transactionsMinEventDate,
      documentsMinDate,
    ]),
    maxDate: maxTimelessDate(
      ledgerMaxInvoiceDate,
      ledgerMaxValueDate,
      transactionsMaxDebitDate,
      transactionsMaxEventDate,
      documentsMaxDate,
    ),
  };
}
