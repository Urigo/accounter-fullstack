import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import { Link } from 'react-router';
import { type DepreciationRefundMode } from '../../../../gql/schema-types.js';
import { formatTimelessDate } from '../../../../helpers/dates.js';
import { formatStringifyAmount } from '../../../../helpers/numbers.js';
import type { DepreciationCostRefundsTable_records$key } from '../../../../relay/__generated__/DepreciationCostRefundsTable_records.graphql.js';
import { ROUTES } from '../../../../router/routes.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../ui/table.js';
import { useReportLabels, type LabelKey, type ReportLang } from './i18n.js';
import { Ltr } from './ltr.js';

const recordsFragment = graphql`
  fragment DepreciationCostRefundsTable_records on DepreciationReportRecord @relay(plural: true) {
    id
    chargeId
    description
    costRefunds {
      id
      refundMode
      disposalDate
      description
      charge {
        id
      }
      costReduction {
        raw
      }
      depreciationCorrection {
        raw
      }
    }
  }
`;

const REFUND_MODE_LABEL_KEYS: Record<DepreciationRefundMode, LabelKey> = {
  FROM_ACTIVATION: 'refundModeFromActivation',
  FROM_REFUND_DATE: 'refundModeFromRefundDate',
};

type Props = {
  records: DepreciationCostRefundsTable_records$key;
  lang: ReportLang;
};

/**
 * The report year's cost refunds: corrections to cost, not disposals. The correction is the
 * depreciation they reverse, booked as ordinary income.
 */
export const DepreciationCostRefundsTable = ({ records, lang }: Props): ReactElement | null => {
  const t = useReportLabels(lang);
  const assets = useFragment(recordsFragment, records);
  const rows = assets
    .flatMap(record => record.costRefunds.map(refund => ({ record, refund })))
    .sort((a, b) => a.refund.disposalDate.localeCompare(b.refund.disposalDate));

  if (rows.length === 0) {
    return null;
  }

  const total = (pick: (row: (typeof rows)[number]) => number) =>
    rows.reduce((sum, row) => sum + pick(row), 0);

  return (
    <div className="mt-8">
      <h3 className="text-lg font-bold mb-2">{t('costRefundsTitle')}</h3>
      <Table>
        <TableHeader>
          <TableRow className="border-b border-black">
            <TableHead>{t('asset')}</TableHead>
            <TableHead>{t('refundDate')}</TableHead>
            <TableHead>{t('refundMode')}</TableHead>
            <TableHead>{t('costReduction')}</TableHead>
            <TableHead>{t('depreciationCorrection')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ record, refund }) => {
            const mode = t(REFUND_MODE_LABEL_KEYS[refund.refundMode ?? 'FROM_ACTIVATION']);
            return (
              <TableRow key={refund.id}>
                <TableCell>
                  <Link className="underline" to={ROUTES.CHARGES.DETAIL(record.chargeId)}>
                    <bdi>{record.description ?? t('asset')}</bdi>
                  </Link>
                  {refund.description && (
                    <span dir="auto" className="block text-xs text-muted-foreground">
                      {refund.description}
                    </span>
                  )}
                </TableCell>
                <TableCell>
                  <Ltr>{formatTimelessDate(refund.disposalDate, 'dd/MM/yyyy')}</Ltr>
                </TableCell>
                <TableCell>
                  {refund.charge ? (
                    <Link className="underline" to={ROUTES.CHARGES.DETAIL(refund.charge.id)}>
                      {mode}
                    </Link>
                  ) : (
                    mode
                  )}
                </TableCell>
                <TableCell>
                  <Ltr>{formatStringifyAmount(refund.costReduction.raw, 0)}</Ltr>
                </TableCell>
                <TableCell>
                  <Ltr>{formatStringifyAmount(refund.depreciationCorrection.raw, 0)}</Ltr>
                </TableCell>
              </TableRow>
            );
          })}
          <TableRow className="font-bold border-b border-black">
            <TableCell colSpan={3}>{t('total')}</TableCell>
            <TableCell>
              <Ltr>
                {formatStringifyAmount(
                  total(row => row.refund.costReduction.raw),
                  0,
                )}
              </Ltr>
            </TableCell>
            <TableCell>
              <Ltr>
                {formatStringifyAmount(
                  total(row => row.refund.depreciationCorrection.raw),
                  0,
                )}
              </Ltr>
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>
  );
};
