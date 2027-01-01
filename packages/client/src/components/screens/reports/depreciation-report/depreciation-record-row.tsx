import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import { formatTimelessDate } from '../../../../helpers/dates.js';
import { formatStringifyAmount } from '../../../../helpers/numbers.js';
import type { DepreciationRecordRow_record$key } from '../../../../relay/__generated__/DepreciationRecordRow_record.graphql.js';
import { ChargeNavigateButton } from '../../../common/index.js';
import { TableCell, TableRow } from '../../../ui/table.js';
import type { TranslateFn } from './i18n.js';
import { Ltr } from './ltr.js';

const recordFragment = graphql`
  fragment DepreciationRecordRow_record on DepreciationReportRecord {
    id
    originalCost
    reportYearDelta
    reportYearDisposedCost
    reportYearRefundedCost
    totalDepreciableCosts
    reportYearClaimedDepreciation
    pastYearsAccumulatedDepreciation
    reportYearDisposedDepreciation
    reportYearDepreciationCorrection
    totalDepreciation
    netValue
    reportYearDisposalProceeds
    reportYearDisposalGainLoss
    chargeId
    description
    purchaseDate
    activationDate
    statutoryDepreciationRate
    claimedDepreciationRate
    disposalDate
  }
`;

type Props = {
  record: DepreciationRecordRow_record$key;
  t: TranslateFn;
};

export const DepreciationRecordRow = ({ record: recordKey, t }: Props): ReactElement => {
  const record = useFragment(recordFragment, recordKey);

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
        <Ltr>{record.originalCost ? formatStringifyAmount(record.originalCost, 0) : undefined}</Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {record.reportYearDelta ? formatStringifyAmount(record.reportYearDelta, 0) : undefined}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {record.reportYearDisposedCost
            ? `(${formatStringifyAmount(record.reportYearDisposedCost, 0)})`
            : undefined}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {record.reportYearRefundedCost
            ? `(${formatStringifyAmount(record.reportYearRefundedCost, 0)})`
            : undefined}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>{formatStringifyAmount(record.totalDepreciableCosts, 0)}</Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          <bdi dir="ltr">{formatStringifyAmount(record.statutoryDepreciationRate, 1)}</bdi>%
        </Ltr>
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
          {record.reportYearClaimedDepreciation
            ? formatStringifyAmount(record.reportYearClaimedDepreciation, 0)
            : '-'}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {record.pastYearsAccumulatedDepreciation
            ? formatStringifyAmount(record.pastYearsAccumulatedDepreciation, 0)
            : '-'}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {record.reportYearDisposedDepreciation
            ? `(${formatStringifyAmount(record.reportYearDisposedDepreciation, 0)})`
            : '-'}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {record.reportYearDepreciationCorrection
            ? `(${formatStringifyAmount(record.reportYearDepreciationCorrection, 0)})`
            : '-'}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {record.totalDepreciation ? formatStringifyAmount(record.totalDepreciation, 0) : '-'}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>{record.netValue ? formatStringifyAmount(record.netValue, 0) : '-'}</Ltr>
      </TableCell>
      <TableCell className="print:hidden">
        <ChargeNavigateButton chargeId={record.chargeId} />
      </TableCell>
    </TableRow>
  );
};
