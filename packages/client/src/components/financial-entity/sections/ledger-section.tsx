import { useMemo } from 'react';
import { graphql } from 'react-relay';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.js';
import { t } from '../../../i18n/index.js';
import type { LedgerSectionQuery } from '../../../relay/__generated__/LedgerSectionQuery.graphql.js';
import { prefetchSectionQuery, useSectionQuery } from '../../../relay/section-query.js';
import { asUrqlFragment } from '../../../relay/shared-fragment-data.js';
import { LedgerTable } from '../../ledger-table';
import { EntityYearFilter } from '../entity-year-filter.js';
import { LedgerTruncationNotice } from '../ledger-truncation-notice.js';
import { useEntityYear, type EntityYear, type EntityYearRange } from '../use-entity-year.js';
import { useOwnerScopeIds } from '../use-owner-scope-ids.js';

/** Equal to the server's default, stated here so the truncation notice knows its threshold */
export const LEDGER_SECTION_LIMIT = 10_000;

const ledgerSectionQuery = graphql`
  query LedgerSectionQuery(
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
        newestFirst: true
      }
    ) {
      id
      ...sharedFragments_LedgerRecordsTableFields @relay(mask: false)
    }
  }
`;

/** The section's query variables. Its prefetch builds the same ones. */
function ledgerSectionVariables(
  entityId: string,
  ownerIds: string[] | undefined,
  range: EntityYearRange | null,
): LedgerSectionQuery['variables'] {
  return {
    financialEntityIds: [entityId],
    ownerIds,
    fromAnyDate: range?.fromDate,
    toAnyDate: range?.toDate,
    limit: LEDGER_SECTION_LIMIT,
  };
}

/**
 * Fetches the section for a year range (null for all years) before it opens (see
 * `prefetchSectionQuery`).
 */
export function prefetchLedgerSection(
  entityId: string,
  ownerIds: string[] | undefined,
  range: EntityYearRange | null,
): Promise<void> | null {
  return prefetchSectionQuery<LedgerSectionQuery>(
    ledgerSectionQuery,
    ledgerSectionVariables(entityId, ownerIds, range),
  );
}

interface Props {
  /** Any financial entity: a business or a tax category */
  entityId: string;
  /** The year shown when the URL has no `?year=`: a calendar year, or `'all'` for the full history */
  defaultYear: EntityYear;
  /** The first year the filter offers, instead of the year the business started using Accounter */
  minYear?: number;
  /** The last year the filter offers, instead of the current year */
  maxYear?: number;
}

/**
 * The ledger records that reference the entity, for a year or for all years. The year lives in the
 * URL, and a change of it is a search-only navigation (the screen's loader is not rerun), so the
 * section refetches itself through its own query variables.
 */
export function LedgerSection({ entityId, defaultYear, minYear, maxYear }: Props) {
  const ownerIds = useOwnerScopeIds();

  const { year, setYear, range, ...bounds } = useEntityYear(defaultYear, { minYear, maxYear });

  const variables = useMemo(
    () => ledgerSectionVariables(entityId, ownerIds, range),
    [ownerIds, entityId, range],
  );

  // Another year keeps the table in place until its records are in.
  const [{ data, fetching }] = useSectionQuery<LedgerSectionQuery>(ledgerSectionQuery, variables, {
    keepPreviousData: true,
  });

  // The query asks for newest first, so that a result capped at the limit leaves out the oldest
  // records rather than the newest. The table shows rows in the order it gets them, so they are
  // turned back to oldest first, the order the tab has always shown.
  const records = useMemo(
    () => [...(data?.ledgerRecordsByFilters ?? [])].reverse(),
    [data?.ledgerRecordsByFilters],
  );

  return (
    <Card>
      <CardHeader className="flex w-full flex-row flex-wrap items-center justify-between gap-y-2 space-y-0">
        <div>
          <CardTitle>{t('Ledger Records')}</CardTitle>
          <CardDescription>
            {year === 'all'
              ? t('Complete ledger history')
              : t('Ledger records of {year}', { year })}
          </CardDescription>
        </div>
        <EntityYearFilter
          year={year}
          onChange={setYear}
          minYear={bounds.minYear}
          maxYear={bounds.maxYear}
        />
      </CardHeader>
      <CardContent>
        {fetching ? (
          <div>{t('Loading ledger records...')}</div>
        ) : (
          <>
            {records.length >= LEDGER_SECTION_LIMIT && (
              <LedgerTruncationNotice limit={LEDGER_SECTION_LIMIT} />
            )}
            <div className="rounded-md border">
              <LedgerTable ledgerRecordsData={asUrqlFragment(records)} />
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
