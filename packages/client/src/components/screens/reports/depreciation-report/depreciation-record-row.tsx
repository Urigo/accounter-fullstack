import type { ReactElement } from 'react';
import {
  DepreciationReportRecordCoreFragmentDoc,
  type DepreciationReportScreenQuery,
} from '../../../../gql/graphql.js';
import { getFragmentData } from '../../../../gql/index.js';
import { formatTimelessDate } from '../../../../helpers/dates.js';
import { formatStringifyAmount } from '../../../../helpers/numbers.js';
import { ChargeNavigateButton } from '../../../common/index.js';
import { TableCell, TableRow } from '../../../ui/table.js';
import type { TranslateFn } from './i18n.js';
import { Ltr } from './ltr.js';

type Props = {
  record: DepreciationReportScreenQuery['depreciationReport']['categories'][number]['records'][number];
  t: TranslateFn;
};

export const DepreciationRecordRow = ({ record, t }: Props): ReactElement => {
  const summary = getFragmentData(DepreciationReportRecordCoreFragmentDoc, record);

  return (
    <TableRow>
      <TableCell>
        <bdi>{record.description}</bdi>
        {record.disposalDate && (
          <span className="block text-xs text-muted-foreground">
            {t('disposedOn')} <Ltr>{formatTimelessDate(record.disposalDate, 'dd/MM/yyyy')}</Ltr>
          </span>
        )}
      </TableCell>
      <TableCell>
        <Ltr>{formatTimelessDate(record.purchaseDate, 'dd/MM/yyyy')}</Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {record.activationDate
            ? formatTimelessDate(record.activationDate, 'dd/MM/yyyy')
            : undefined}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {summary.originalCost ? formatStringifyAmount(summary.originalCost, 0) : undefined}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {summary.reportYearDelta ? formatStringifyAmount(summary.reportYearDelta, 0) : undefined}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {summary.reportYearDisposedCost
            ? `(${formatStringifyAmount(summary.reportYearDisposedCost, 0)})`
            : undefined}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {summary.reportYearRefundedCost
            ? `(${formatStringifyAmount(summary.reportYearRefundedCost, 0)})`
            : undefined}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>{formatStringifyAmount(summary.totalDepreciableCosts, 0)}</Ltr>
      </TableCell>
      <TableCell>
        <Ltr>{formatStringifyAmount(record.statutoryDepreciationRate, 0)}%</Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {record.claimedDepreciationRate
            ? `${formatStringifyAmount(record.claimedDepreciationRate, 1)}%`
            : '-'}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {summary.reportYearClaimedDepreciation
            ? formatStringifyAmount(summary.reportYearClaimedDepreciation, 0)
            : '-'}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {summary.pastYearsAccumulatedDepreciation
            ? formatStringifyAmount(summary.pastYearsAccumulatedDepreciation, 0)
            : '-'}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {summary.reportYearDisposedDepreciation
            ? `(${formatStringifyAmount(summary.reportYearDisposedDepreciation, 0)})`
            : '-'}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {summary.reportYearDepreciationCorrection
            ? `(${formatStringifyAmount(summary.reportYearDepreciationCorrection, 0)})`
            : '-'}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {summary.totalDepreciation ? formatStringifyAmount(summary.totalDepreciation, 0) : '-'}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>{summary.netValue ? formatStringifyAmount(summary.netValue, 0) : '-'}</Ltr>
      </TableCell>
      <TableCell className="print:hidden">
        <ChargeNavigateButton chargeId={record.chargeId} />
      </TableCell>
    </TableRow>
  );
};
