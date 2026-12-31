import type { ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import { formatStringifyAmount } from '../../../../helpers/index.js';
import type { DepreciationSummaryRow_summary$key } from '../../../../relay/__generated__/DepreciationSummaryRow_summary.graphql.js';
import { TableCell, TableRow } from '../../../ui/table.js';
import type { TranslateFn } from './i18n.js';
import { Ltr } from './ltr.js';

const depreciationSummaryFragment = graphql`
  fragment DepreciationSummaryRow_summary on DepreciationCoreRecord {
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
  }
`;

type Props = {
  data: DepreciationSummaryRow_summary$key;
  groupName?: string;
  t: TranslateFn;
};

export const DepreciationSummaryRow = ({ data, groupName, t }: Props): ReactElement => {
  const summary = useFragment(depreciationSummaryFragment, data);

  return (
    <TableRow className="font-bold border-b border-black">
      <TableCell>{groupName ? t('groupTotal') : t('overallTotal')}</TableCell>
      <TableCell colSpan={2}>{groupName && <bdi>{groupName}</bdi>}</TableCell>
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
        <Ltr>
          {summary.totalDepreciableCosts
            ? formatStringifyAmount(summary.totalDepreciableCosts, 0)
            : undefined}
        </Ltr>
      </TableCell>
      <TableCell />
      <TableCell />
      <TableCell>
        <Ltr>
          {summary.reportYearClaimedDepreciation
            ? formatStringifyAmount(summary.reportYearClaimedDepreciation, 0)
            : undefined}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {summary.pastYearsAccumulatedDepreciation
            ? formatStringifyAmount(summary.pastYearsAccumulatedDepreciation, 0)
            : undefined}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {summary.reportYearDisposedDepreciation
            ? `(${formatStringifyAmount(summary.reportYearDisposedDepreciation, 0)})`
            : undefined}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {summary.reportYearDepreciationCorrection
            ? `(${formatStringifyAmount(summary.reportYearDepreciationCorrection, 0)})`
            : undefined}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>
          {summary.totalDepreciation
            ? formatStringifyAmount(summary.totalDepreciation, 0)
            : undefined}
        </Ltr>
      </TableCell>
      <TableCell>
        <Ltr>{summary.netValue ? formatStringifyAmount(summary.netValue, 0) : undefined}</Ltr>
      </TableCell>
      <TableCell className="print:hidden" />
    </TableRow>
  );
};
