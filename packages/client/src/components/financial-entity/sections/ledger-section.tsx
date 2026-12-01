import { useContext, useMemo } from 'react';
import { useQuery } from 'urql';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.js';
import { FinancialEntityLedgerSectionDocument } from '@/gql/graphql.js';
import { UserContext } from '@/providers/user-provider.js';
import { LedgerTable } from '../../ledger-table';
import { EntityYearFilter } from '../entity-year-filter.js';
import { LedgerTruncationNotice } from '../ledger-truncation-notice.js';
import { useEntityYear, type EntityYear } from '../use-entity-year.js';

/** Equal to the server's default, stated here so the truncation notice knows its threshold */
export const LEDGER_SECTION_LIMIT = 10_000;

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query FinancialEntityLedgerSection(
    $financialEntityIds: [UUID!]
    $ownerIds: [UUID!]
    $fromAnyDate: TimelessDate
    $toAnyDate: TimelessDate
    $limit: Int
  ) {
    ledgerRecordsByFilters(
      filters: {
        financialEntityIds: $financialEntityIds
        ownerIds: $ownerIds
        fromAnyDate: $fromAnyDate
        toAnyDate: $toAnyDate
        limit: $limit
      }
    ) {
      id
      ...LedgerRecordsTableFields
    }
  }
`;

interface Props {
  /** Any financial entity: a business or a tax category */
  entityId: string;
  /** The year shown when the URL has no `?year=`: a calendar year, or `'all'` for the full history */
  defaultYear: EntityYear;
}

/**
 * The ledger records that reference the entity, for a year or for all years. The year lives in the
 * URL, and a change of it is a search-only navigation (the screen's loader is not rerun), so the
 * section refetches itself through its own query variables.
 */
export function LedgerSection({ entityId, defaultYear }: Props) {
  const { userContext } = useContext(UserContext);
  const activeReadScope = userContext?.context.activeReadScope;

  const { year, setYear, range } = useEntityYear(defaultYear);

  const variables = useMemo(
    () => ({
      financialEntityIds: [entityId],
      // Every business the user reads as, not just the first: a narrower owner filter would hide
      // the other scoped businesses' records. With no scope the filter is omitted (RLS still applies).
      ownerIds: activeReadScope?.length ? activeReadScope : undefined,
      fromAnyDate: range?.fromDate,
      toAnyDate: range?.toDate,
      limit: LEDGER_SECTION_LIMIT,
    }),
    [activeReadScope, entityId, range],
  );

  const [{ data, fetching }] = useQuery({
    query: FinancialEntityLedgerSectionDocument,
    variables,
  });

  const records = data?.ledgerRecordsByFilters ?? [];

  return (
    <Card>
      <CardHeader className="flex w-full flex-row items-center justify-between space-y-0">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Ledger Records</CardTitle>
            <CardDescription>
              {year === 'all' ? 'Complete ledger history' : `Ledger records of ${year}`}
            </CardDescription>
          </div>
        </div>
        <EntityYearFilter year={year} onChange={setYear} />
      </CardHeader>
      <CardContent>
        {fetching ? (
          <div>Loading ledger records...</div>
        ) : (
          <>
            {records.length >= LEDGER_SECTION_LIMIT && (
              <LedgerTruncationNotice limit={LEDGER_SECTION_LIMIT} />
            )}
            <div className="rounded-md border">
              <LedgerTable ledgerRecordsData={records} />
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
