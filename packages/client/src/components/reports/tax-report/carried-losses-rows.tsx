import type { ReactElement } from 'react';
import { t } from '../../../i18n/index.js';
import type { TaxReportQuery } from '../../../relay/__generated__/TaxReportQuery.graphql.js';
import { TableCell, TableHead, TableRow } from '../../ui/table.js';

type ReportYear = Pick<
  TaxReportQuery['response']['taxReport']['report'],
  'year' | 'carriedLosses' | 'taxAfterCarriedLosses'
>;
type CarriedLoss = ReportYear['carriedLosses'][number];

/** The rows of each kind of loss, in order; the kinds are functions so that `t` runs on render */
const KINDS: ReadonlyArray<{
  kind: CarriedLoss['kind'];
  labels: () => Record<'opening' | 'used' | 'closing', string>;
}> = [
  {
    kind: 'ALL',
    labels: () => ({
      opening: t('Business Losses of Earlier Years'),
      used: t('Business Losses Offset This Year'),
      closing: t('Business Losses Carried to the Next Year'),
    }),
  },
  {
    kind: 'PREFERRED_RATE',
    labels: () => ({
      opening: t('Losses at the Tax Rate of Earlier Years'),
      used: t('Losses at the Tax Rate Offset This Year'),
      closing: t('Losses at the Tax Rate Carried to the Next Year'),
    }),
  },
  {
    kind: 'REGULAR_RATE',
    labels: () => ({
      opening: t('Losses at the Special Tax Rate of Earlier Years'),
      used: t('Losses at the Special Tax Rate Offset This Year'),
      closing: t('Losses at the Special Tax Rate Carried to the Next Year'),
    }),
  },
  {
    kind: 'CAPITAL',
    labels: () => ({
      opening: t('Capital Losses of Earlier Years'),
      used: t('Capital Losses Offset This Year'),
      closing: t('Capital Losses Carried to the Next Year'),
    }),
  },
];

/**
 * The losses carried from year to year, by kind, and the tax once those of earlier years are
 * offset. `years` is the report year and then the comparison years. A row that is zero in every
 * year is left out, and the whole block with it; an opening typed on form 1344 is marked, and shown
 * also when it is zero.
 */
export const CarriedLossesRows = ({ years }: { years: readonly ReportYear[] }): ReactElement => {
  const [reportYear, ...referenceYears] = years;
  const anyUsed = years.some(({ carriedLosses }) => carriedLosses.some(({ used }) => used.raw > 0));
  return (
    <>
      {KINDS.flatMap(({ kind, labels }) =>
        (['opening', 'used', 'closing'] as const).map(row => {
          const lossOf = ({ carriedLosses }: ReportYear) =>
            carriedLosses.find(loss => loss.kind === kind);
          const isTyped = (year: ReportYear) => row === 'opening' && !!lossOf(year)?.openingTyped;
          if (!years.some(year => (lossOf(year)?.[row].raw ?? 0) > 0 || isTyped(year))) {
            return null;
          }
          const cellOf = (year: ReportYear) => (
            <>
              <bdi dir="ltr">{lossOf(year)?.[row].formatted ?? '-'}</bdi>
              {isTyped(year) && (
                <div className="text-xs text-muted-foreground">{t('Typed on form 1344')}</div>
              )}
            </>
          );
          return (
            <TableRow key={`${kind}-${row}`} data-testid={`carried-loss-${kind}-${row}`}>
              <TableCell>{labels()[row]}</TableCell>
              <TableCell>{cellOf(reportYear)}</TableCell>
              <TableCell />
              {referenceYears.map(year => (
                <TableCell key={year.year}>{cellOf(year)}</TableCell>
              ))}
              <TableCell />
            </TableRow>
          );
        }),
      )}
      {anyUsed && (
        <TableRow data-testid="tax-after-carried-losses">
          <TableHead>{t('Tax After Losses of Earlier Years')}</TableHead>
          <TableHead>
            <bdi dir="ltr">{reportYear.taxAfterCarriedLosses.formatted}</bdi>
          </TableHead>
          <TableHead />
          {referenceYears.map(year => (
            <TableHead key={year.year}>
              <bdi dir="ltr">{year.taxAfterCarriedLosses.formatted}</bdi>
            </TableHead>
          ))}
          <TableCell />
        </TableRow>
      )}
    </>
  );
};
