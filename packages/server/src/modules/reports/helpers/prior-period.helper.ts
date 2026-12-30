import {
  getProfitLossReportAmounts,
  type DecoratedLedgerRecord,
} from './profit-and-loss.helper.js';

type ProfitLossReportAmounts = ReturnType<typeof getProfitLossReportAmounts>;

/**
 * Sets the ledger records that belong to an earlier tax year apart from the rest of the years'
 * records, for the tax computation. `priorPeriodYears` names the marked charges with the year each
 * belongs to (`charge_prior_period_adjustments`); what a marked charge books in a later year than
 * that belongs to the earlier one. What it books in that year, or before it, is left where it is.
 *
 * A year with no such record keeps its own list and its own P&L, the ones of the caller, so without
 * marks the computation reads exactly what it did. `profitLossByYear` stays the P&L of the books:
 * the P&L of a year without its prior-period records is never stored in it.
 */
export function splitPriorPeriodRecords(
  years: readonly number[],
  decoratedLedgerByYear: ReadonlyMap<number, DecoratedLedgerRecord[]>,
  profitLossByYear: Map<number, ProfitLossReportAmounts>,
  priorPeriodYears: ReadonlyMap<string, number>,
) {
  const ledgerForTax = new Map<number, DecoratedLedgerRecord[]>();
  const priorPeriodRecords = new Map<number, DecoratedLedgerRecord[]>();
  const profitLossByYearForTax = new Map<number, ProfitLossReportAmounts>();

  for (const year of years) {
    const records = decoratedLedgerByYear.get(year) ?? [];
    const belongsToEarlierYear = (record: DecoratedLedgerRecord) => {
      const belongsToYear = record.charge_id ? priorPeriodYears.get(record.charge_id) : undefined;
      return belongsToYear !== undefined && belongsToYear < year;
    };
    const ofPriorPeriods =
      priorPeriodYears.size > 0 ? records.filter(record => belongsToEarlierYear(record)) : [];
    if (ofPriorPeriods.length === 0) {
      ledgerForTax.set(year, records);
      profitLossByYearForTax.set(
        year,
        profitLossByYear.getOrInsertComputed(year, () => getProfitLossReportAmounts(records)),
      );
      continue;
    }
    const rest = records.filter(record => !belongsToEarlierYear(record));
    ledgerForTax.set(year, rest);
    priorPeriodRecords.set(year, ofPriorPeriods);
    profitLossByYearForTax.set(year, getProfitLossReportAmounts(rest));
  }

  return {
    /** The records of each year without those of earlier years */
    ledgerForTax,
    /** The P&L of `ledgerForTax`, by year */
    profitLossByYearForTax,
    profitLossForTax: (year: number) =>
      profitLossByYearForTax.get(year) ?? getProfitLossReportAmounts([]),
    /** The charges that belong to a year before `year`, whether or not they book anything in it */
    chargesOfPriorPeriods: (year: number): ReadonlySet<string> =>
      new Set([...priorPeriodYears].filter(([, belongsTo]) => belongsTo < year).map(([id]) => id)),
    /** The records of `year` that belong to an earlier year */
    recordsOfPriorPeriods: (year: number) => priorPeriodRecords.get(year) ?? [],
  };
}
