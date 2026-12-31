import type { Report1322Model } from './report-1322.helper.js';

/**
 * How the forms' result relates to the securities result of the tax report. The two are not equal
 * by design: the tax report takes the result as the ledger books it, which leaves commissions to
 * the expenses and does not take the inflationary amount out. In whole shekels.
 */
export type TaxReportComparison = {
  /** The gains less the losses of securities sales, as the tax report has them */
  taxReportResult: number;
  /** The result of the sales the forms leave out, as their securities are marked as not traded */
  nonTraded: number;
  /** Commissions the forms count in the prices */
  commissions: number;
  /** The part of the gains the forms leave out as inflationary, and gains the index ate */
  inflation: number;
  /** The forms' gains less their losses */
  formsResult: number;
  /** What is left unexplained: typed values, rounding, or sales the ledger does not book alike */
  difference: number;
};

export function compareWithTaxReport(
  { forms, nonTraded }: Pick<Report1322Model, 'forms' | 'nonTraded'>,
  taxReportAmount: number,
): TaxReportComparison {
  const rows = forms.flatMap(form => form.rows);
  const sum = (amount: (row: (typeof rows)[number]) => number) =>
    rows.reduce((total, row) => total + amount(row), 0);
  const formsResult = sum(row => (row.realGain ?? 0) - (row.loss ?? 0));
  const nominalResult = sum(row =>
    // a line with no gain or loss yet is in neither result
    row.consideration == null ||
    row.originalPrice == null ||
    row.realGain == null ||
    row.loss == null
      ? 0
      : row.consideration - row.originalPrice,
  );
  const taxReportResult = Math.round(taxReportAmount) || 0;
  const commissions = Math.round(sum(row => row.purchaseCommission + row.saleCommission)) || 0;
  const inflation = nominalResult - formsResult;
  return {
    taxReportResult,
    nonTraded: nonTraded.result,
    commissions,
    inflation,
    formsResult,
    difference: formsResult - (taxReportResult - nonTraded.result - commissions - inflation),
  };
}
