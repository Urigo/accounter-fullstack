import { currentMonth, isEmployedInMonth, monthsOfYear, type YearMonth } from './month.helper.js';
import type { FormWorker } from './payroll-forms.js';

/**
 * What a Form 106 leaves out: the months that are over, that the worker was employed in, and that
 * have no pay in the form. In early January that is often December, until its payroll is finalized.
 * Every month is named by itself, without ranges: the web app shows the sentence in Hebrew too, and
 * the "to" of a range would stay in English.
 */
export function form106Warnings(params: {
  year: number;
  worker: Pick<FormWorker, 'startDate' | 'endDate'>;
  /** the finalized payslips and the recorded months that the form is made of */
  paid: readonly { month: string }[];
  /** the month we are in, which is not over yet */
  thisMonth?: YearMonth;
}): string[] {
  const { year, worker, thisMonth = currentMonth() } = params;
  const paid = new Set(params.paid.map(({ month }) => month));
  const missing = monthsOfYear(year).filter(
    month =>
      month < thisMonth &&
      isEmployedInMonth(worker.startDate, worker.endDate, month) &&
      !paid.has(month),
  );
  const warnings: string[] = [];
  if (missing.length) {
    warnings.push(
      `Form 106 for ${year} leaves out months with no recorded pay: ${missing.join(', ')}.`,
    );
  }
  return warnings;
}
