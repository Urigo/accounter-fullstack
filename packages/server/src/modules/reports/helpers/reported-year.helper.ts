import type { TimelessDateString } from '../../../shared/types/index.js';
import { isYearLocked } from '../../ledger/helpers/ledger-lock-date.helper.js';

/**
 * The last tax year that was reported before two rules of the computation were changed: every tax
 * on the foreign withholding categories was credited as foreign tax, and a business trip that
 * crosses the year end was in neither year. Such a year stays as it was reported once its ledger is
 * locked. A later year is computed by the current rules whether it is locked or not: the lock date
 * does not say by which rules a year was reported, and locking a year must not change its figures.
 */
const LAST_YEAR_REPORTED_BY_EARLIER_RULES = 2024;

/** Whether the tax computation keeps a year by the earlier rules it was reported by */
export const isKeptAsReported = (
  year: number,
  ledgerLock: TimelessDateString | null | undefined,
): boolean =>
  year <= LAST_YEAR_REPORTED_BY_EARLIER_RULES &&
  isYearLocked(`${year}-12-31` as TimelessDateString, ledgerLock);
