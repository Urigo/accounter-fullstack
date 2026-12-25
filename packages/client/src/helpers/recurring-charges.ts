import { dayAfter, type TimelessDateString } from './dates.js';

/**
 * The variables of the Missing Recurring Charges screen: every expected period the ledger lock
 * leaves open (all of them when there is no lock). A locked period cannot be fixed any more, so
 * listing it would only keep the list from ever emptying.
 *
 * The route loader and the screen both build their variables here, so the screen joins the
 * loader's request instead of sending a second one.
 */
export function missingRecurringChargesVariables(ledgerLock: string | null | undefined): {
  fromDate: TimelessDateString | null;
} {
  return { fromDate: ledgerLock ? dayAfter(ledgerLock) : null };
}
