import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import { Link } from 'react-router';
import { t } from '../../../../i18n/index.js';
import { cn } from '../../../../lib/utils.js';
import type {
  ForeignTaxCredit_report$data,
  ForeignTaxCredit_report$key,
} from '../../../../relay/__generated__/ForeignTaxCredit_report.graphql.js';
import { ROUTES } from '../../../../router/routes.js';
import { formatFormAmount } from '../tax-form-print-kit/index.js';

const reportFragment = graphql`
  fragment ForeignTaxCredit_report on Report1323 {
    year
    foreignTaxCredit {
      kind
      income
      incomeCounted
      taxOnForm
      taxCounted
      israeliTax
      otherTax
      carriedTax
      typedTax
      credited
      unused
    }
  }
`;

type Row = NonNullable<ForeignTaxCredit_report$data['foreignTaxCredit']>[number];

/**
 * The foreign tax of the form beside the foreign tax credit of the year's tax computation, which
 * reads the books in its own way: a difference between them is shown with its cause.
 */
export function ForeignTaxCredit({
  report: reportKey,
}: {
  report: ForeignTaxCredit_report$key;
}): ReactElement {
  const { year, foreignTaxCredit: rows } = useFragment(reportFragment, reportKey);
  const lines: [caption: string, amount: (row: Row) => number, total?: boolean][] = [
    [t('Income the form is computed from'), row => row.income],
    [t('Income the tax computation counts'), row => row.incomeCounted],
    [t('Foreign tax on the form'), row => row.taxOnForm, true],
    [t('Less unused credit of earlier years'), row => -row.carriedTax],
    [t('Less tax typed on the form that is not in the books'), row => -row.typedTax],
    [t('Israeli tax counted as foreign'), row => row.israeliTax],
    [t('Tax booked with no such income'), row => row.otherTax],
    [t('Foreign tax the tax computation counts'), row => row.taxCounted, true],
    [t('Credit the tax computation gives'), row => row.credited],
    [t('Foreign tax of the books not credited this year'), row => row.unused],
  ];
  return (
    <section className="mt-6 rounded-xl border bg-white p-4" data-testid="foreign-tax-credit">
      <h2 className="font-semibold">{t('Compared with the foreign tax credit')}</h2>
      <p className="mb-3 text-sm text-gray-600">
        {t(
          'The form states only the foreign tax the bank withheld on dividends and interest. The tax computation also counts tax booked by hand, and in a year up to 2024 whose ledger is locked it still counts all the tax booked with them, so the two can differ.',
        )}{' '}
        <Link className="underline" to={ROUTES.REPORTS.TAX(year)}>
          {t('Tax report')}
        </Link>
      </p>
      {rows ? (
        <table className="w-full max-w-2xl text-sm">
          <thead>
            <tr className="text-gray-600">
              <th />
              {rows.map(({ kind }) => (
                <th key={kind} className="ps-6 text-end font-medium">
                  {kind === 'DIVIDEND' ? t('Dividends') : t('Interest')}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map(([caption, amountOf, total]) => (
              <tr key={caption} className={total ? 'font-semibold' : undefined}>
                <th className={cn('py-0.5 text-start', total ? 'font-semibold' : 'font-normal')}>
                  {caption}
                </th>
                {rows.map(row => (
                  <td key={row.kind} className="ps-6 text-end tabular-nums">
                    <span dir="ltr">{formatFormAmount(amountOf(row))}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-sm" data-testid="no-tax-computation">
          {t('The tax computation of the year could not be read, so there is nothing to compare.')}
        </p>
      )}
    </section>
  );
}
