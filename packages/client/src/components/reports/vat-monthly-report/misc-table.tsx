import { useCallback, useEffect, useMemo, useRef, type ReactElement } from 'react';
import { graphql, useFragment } from 'react-relay';
import { t } from '../../../i18n/index.js';
import type { MiscTableApprovals_charges$key } from '../../../relay/__generated__/MiscTableApprovals_charges.graphql.js';
import type { MiscTableCountsQuery } from '../../../relay/__generated__/MiscTableCountsQuery.graphql.js';
import type { MiscTableGroupQuery } from '../../../relay/__generated__/MiscTableGroupQuery.graphql.js';
import type { VatReportFilter } from '../../../relay/__generated__/VatMonthlyReportQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import type { ChargesSectionProps } from './charges-section.js';
import { LazyChargesSection } from './lazy-charges-section.js';
import { vatReportVariables } from './utils.js';

type VatReportMiscGroup = MiscTableGroupQuery['variables']['group'];

const miscTableCountsQuery = graphql`
  query MiscTableCountsQuery($filters: VatReportFilter!) {
    vatReport(filters: $filters) {
      otherChargeGroups {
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
      otherCharges(group: $group) {
        id
        ...ChargeRowsTable_charges
        ...MiscTableApprovals_charges
      }
    }
  }
`;

/** What decides a charge's group and an edit can change in place: its approval. */
const miscTableApprovalsFragment = graphql`
  fragment MiscTableApprovals_charges on Charge @relay(plural: true) {
    id
    accountantApproval
  }
`;

/**
 * Calls `onChange` when the approval of a listed charge changes in the store (an edit saved from a
 * row), so the groups and the counts are read again and the charge moves to the group it now
 * belongs to. A charge joining or leaving the list (that re-read itself) does not count, so a
 * re-read never sets off another.
 */
export function ApprovalWatcher({
  charges,
  onChange,
}: {
  charges: MiscTableApprovals_charges$key;
  onChange: () => void;
}): null {
  const approvals = useFragment(miscTableApprovalsFragment, charges);
  const previous = useRef(new Map(approvals.map(charge => [charge.id, charge.accountantApproval])));
  useEffect(() => {
    const current = new Map(approvals.map(charge => [charge.id, charge.accountantApproval]));
    const edited = [...current].some(
      ([id, approval]) => previous.current.has(id) && previous.current.get(id) !== approval,
    );
    previous.current = current;
    if (edited) {
      onChange();
    }
  }, [approvals, onChange]);
  return null;
}

const GROUPS: Array<{
  group: VatReportMiscGroup;
  title: string;
  description: string;
  count: (counts: MiscTableCountsQuery['response']['vatReport']['otherChargeGroups']) => number;
  tone: 'warning' | 'default' | 'success';
}> = [
  {
    group: 'TO_DO',
    title: t('Other charges: to do'),
    description: t('Not approved, and the ledger is missing, out of date or does not balance.'),
    count: counts => counts.toDo,
    tone: 'warning',
  },
  {
    group: 'IN_PROGRESS',
    title: t('Other charges: half done'),
    description: t(
      'Approved but the ledger needs work, or the ledger is current but the charge is not approved.',
    ),
    count: counts => counts.inProgress,
    tone: 'default',
  },
  {
    group: 'DONE',
    title: t('Other charges: done'),
    description: t('Approved, with a current ledger.'),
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
  const [{ data: countsData }, refetchCounts] = useSectionQuery<MiscTableCountsQuery>(
    miscTableCountsQuery,
    variables,
    {
      keepPreviousData: true,
      quiet: true,
    },
  );
  const counts = countsData?.vatReport.otherChargeGroups;
  const selectCharges = useCallback(
    (data: MiscTableGroupQuery['response']) => data.vatReport.otherCharges,
    [],
  );
  // The open groups' refetches: an edit in one can move its charge into another.
  const openGroups = useRef(new Map<VatReportMiscGroup, () => void>());
  const onApprovalEdited = useCallback(() => {
    for (const refetchList of openGroups.current.values()) {
      refetchList();
    }
    void refetchCounts();
  }, [refetchCounts]);
  const watch = useCallback(
    (group: VatReportMiscGroup) =>
      function watchGroup(data: MiscTableGroupQuery['response'], refetchList: () => void) {
        openGroups.current.set(group, refetchList);
        return (
          <ApprovalWatcher charges={data.vatReport.otherCharges} onChange={onApprovalEdited} />
        );
      },
    [onApprovalEdited],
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
          watch={watch(group)}
          {...props}
        />
      ))}
    </>
  );
};
