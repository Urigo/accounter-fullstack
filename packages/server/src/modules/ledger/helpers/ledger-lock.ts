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

export async function isChargeLocked(
  charge: IGetChargesByIdsResult,
  injector: Injector,
  lockDate?: TimelessDateString,
): Promise<boolean> {
  if (!lockDate) {
    return false;
  }

  const [
    { transactionsMinDebitDate, transactionsMinEventDate },
    { ledgerMinInvoiceDate, ledgerMinValueDate },
    { documentsMinDate },
  ] = await Promise.all([
    getChargeTransactionsMeta(charge, injector),
    getChargeLedgerMeta(charge, injector),
    getChargeDocumentsMeta(charge, injector),
  ]);

  const chargeMinDate = getMinDate([
    ledgerMinInvoiceDate,
    ledgerMinValueDate,
    transactionsMinDebitDate,
    transactionsMinEventDate,
    documentsMinDate,
  ]);

  if (!chargeMinDate) {
    return false;
  }

  return lockDate >= chargeMinDate;
}
