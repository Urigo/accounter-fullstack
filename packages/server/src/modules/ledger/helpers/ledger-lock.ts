import type { Injector } from 'graphql-modules';
import { maxTimelessDate, minTimelessDate } from '../../../shared/helpers/index.js';
import type { TimelessDateString } from '../../../shared/types/index.js';
import {
  getChargeDocumentsMeta,
  getChargeLedgerMeta,
  getChargeTransactionsMeta,
} from '../../charges/helpers/common.helper.js';
import type { IGetChargesByIdsResult } from '../../charges/types.js';
import { LedgerProvider } from '../providers/ledger.provider.js';
import { isLedgerRecordFrozen } from './ledger-lock-reconcile.helper.js';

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

/**
 * Whether the charge reaches into the locked period: its earliest date (transactions, documents or
 * ledger records) is on or before the lock date.
 *
 * This is about the whole charge, for showing it and for deciding whether its generated ledger has
 * to be reconciled with the lock. It does not say that a locked record exists or would change. To
 * decide whether a write is allowed, ask about the records: `findChargesWithFrozenRecords`.
 */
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

/**
 * The charges, of those given, that hold a frozen ledger record: one that carries the `locked` flag
 * or is dated on or before the lock date. Such a charge cannot be merged into another one, but
 * others can be merged into it (see `LedgerProvider.assertMergeOfChargesLeavesLockedRecords`, which
 * checks it again when the merge runs).
 */
export async function findChargesWithFrozenRecords(
  chargeIds: Iterable<string>,
  injector: Injector,
  lockDate: TimelessDateString | null | undefined,
): Promise<Set<string>> {
  const { getLedgerRecordsByChargesIdLoader } = injector.get(LedgerProvider);
  const frozen = await Promise.all(
    [...new Set(chargeIds)].map(async chargeId => {
      const records = await getLedgerRecordsByChargesIdLoader.load(chargeId);
      return records.some(record => isLedgerRecordFrozen(record, lockDate)) ? [chargeId] : [];
    }),
  );
  return new Set(frozen.flat());
}
