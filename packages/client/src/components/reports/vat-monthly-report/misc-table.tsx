import { useCallback, useMemo, type ReactElement } from 'react';
import { graphql } from 'react-relay';
import type { VatReportFilter } from '../../../gql/graphql.js';
import type { MiscTableCountsQuery } from '../../../relay/__generated__/MiscTableCountsQuery.graphql.js';
import type { MiscTableGroupQuery } from '../../../relay/__generated__/MiscTableGroupQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import type { ChargesSectionProps } from './charges-section.js';
import { LazyChargesSection } from './lazy-charges-section.js';
import { vatReportVariables } from './utils.js';

type VatReportMiscGroup = MiscTableGroupQuery['variables']['group'];

const miscTableCountsQuery = graphql`
  query MiscTableCountsQuery($filters: VatReportFilter!) {
    vatReport(filters: $filters) {
      differentMonthDocGroups {
        toDo
        inProgress
        done
      }
    }
  }
`;

const miscTableGroupQuery = graphql`
  query MiscTableGroupQuery($filters: VatReportFilter!, $group: VatReportMiscGroup!) {
    vatReport(filters: $filters) {
      differentMonthDoc(group: $group) {
        id
        ...ChargeRowsTable_charges
      }
    }
  }
`;

const GROUPS: Array<{
  group: VatReportMiscGroup;
  title: string;
  description: string;
  count: (
    counts: MiscTableCountsQuery['response']['vatReport']['differentMonthDocGroups'],
  ) => number;
  tone: 'warning' | 'default' | 'success';
}> = [
  {
    group: 'TO_DO',
    title: 'Other charges: to do',
    description: 'Not approved, and the ledger is missing, out of date or does not balance.',
    count: counts => counts.toDo,
    tone: 'warning',
  },
  {
    group: 'IN_PROGRESS',
    title: 'Other charges: half done',
    description:
      'Approved but the ledger needs work, or the ledger is current but the charge is not approved.',
    count: counts => counts.inProgress,
    tone: 'default',
  },
  {
    group: 'DONE',
    title: 'Other charges: done',
    description: 'Approved, with a current ledger.',
    count: counts => counts.done,
    tone: 'success',
  },
];

/**
 * Valid charges of the month that gave no income or expense record (most have their invoice in
 * another month), in three groups by where they stand. Each group is fetched when it opens; the
 * counts come in a request of their own once the report is on screen.
 */
export const MiscTable = ({
  filter,
  ...props
}: ChargesSectionProps & { filter: VatReportFilter }): ReactElement => {
  const variables = useMemo(() => vatReportVariables(filter), [filter]);
  const [{ data: countsData }] = useSectionQuery<MiscTableCountsQuery>(
    miscTableCountsQuery,
    variables,
    {
      keepPreviousData: true,
      quiet: true,
    },
  );
  const counts = countsData?.vatReport.differentMonthDocGroups;
  const selectCharges = useCallback(
    (data: MiscTableGroupQuery['response']) => data.vatReport.differentMonthDoc,
    [],
  );
  return (
    <>
      {GROUPS.map(({ group, title, description, count, tone }) => (
        <LazyChargesSection<MiscTableGroupQuery>
          key={group}
          title={title}
          description={description}
          count={counts ? count(counts) : null}
          tone={tone}
          query={miscTableGroupQuery}
          variables={{ ...variables, group }}
          selectCharges={selectCharges}
          {...props}
        />
      ))}
    </>
  );
};
