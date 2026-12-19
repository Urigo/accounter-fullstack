import { useCallback, type ReactElement } from 'react';
import type { GraphQLTaggedNode, OperationType } from 'relay-runtime';
import type { ChargeRowsTable_charges$key } from '../../../relay/__generated__/ChargeRowsTable_charges.graphql.js';
import { prefetchSectionQuery, useSectionQuery } from '../../../relay/section-query.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { ChargesList, ReportSection, type ChargesSectionProps } from './charges-section.js';

/**
 * A list of the report that is fetched only when its section opens (or the pointer reaches its
 * title): the page's own query leaves it out, so the month shows without waiting for it.
 */
export function LazyChargesSection<TQuery extends OperationType>({
  title,
  description,
  count,
  tone,
  query,
  variables,
  selectCharges,
  ...props
}: ChargesSectionProps & {
  title: string;
  description: string;
  /** Shown beside the title when known before the list is fetched. */
  count?: number | null;
  tone?: 'default' | 'warning' | 'success';
  query: GraphQLTaggedNode;
  variables: TQuery['variables'];
  selectCharges: (response: TQuery['response']) => ChargeRowsTable_charges$key | null | undefined;
}): ReactElement {
  const prefetch = useCallback(
    () => void prefetchSectionQuery<TQuery>(query, variables),
    [query, variables],
  );
  return (
    <ReportSection
      title={title}
      description={description}
      count={count}
      tone={tone}
      defaultOpen={false}
      onIntent={prefetch}
    >
      {() => (
        <LazyChargesList<TQuery>
          query={query}
          variables={variables}
          selectCharges={selectCharges}
          {...props}
        />
      )}
    </ReportSection>
  );
}

function LazyChargesList<TQuery extends OperationType>({
  query,
  variables,
  selectCharges,
  onReportChanged,
  ...props
}: ChargesSectionProps & {
  query: GraphQLTaggedNode;
  variables: TQuery['variables'];
  selectCharges: (response: TQuery['response']) => ChargeRowsTable_charges$key | null | undefined;
}): ReactElement | null {
  const [{ data, fetching }, refetch] = useSectionQuery<TQuery>(query, variables, {
    keepPreviousData: true,
  });
  // An edit that changes what the list holds: read the list and the rest of the report again.
  const onListChanged = useCallback(() => {
    void refetch();
    onReportChanged();
  }, [refetch, onReportChanged]);
  const charges = data ? selectCharges(data) : null;
  if (!charges) {
    return fetching ? <AccounterBarSpinner className="mx-auto" /> : null;
  }
  return <ChargesList charges={charges} onReportChanged={onListChanged} {...props} />;
}
