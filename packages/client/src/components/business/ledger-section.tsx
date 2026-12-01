import { useContext, useMemo } from 'react';
import { useQuery } from 'urql';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.js';
import { BusinessLedgerSectionDocument } from '@/gql/graphql.js';
import { UserContext } from '@/providers/user-provider.js';
import { LedgerTruncationNotice } from '../financial-entity/ledger-truncation-notice.js';
import { LedgerTable } from '../ledger-table';

/** Equal to the server's default, stated here so the truncation notice knows its threshold */
export const LEDGER_SECTION_LIMIT = 10_000;

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query BusinessLedgerSection($financialEntityIds: [UUID!], $ownerIds: [UUID!], $limit: Int) {
    ledgerRecordsByFilters(
      filters: { financialEntityIds: $financialEntityIds, ownerIds: $ownerIds, limit: $limit }
    ) {
      id
      ...LedgerRecordsTableFields
    }
  }
`;

interface Props {
  businessId: string;
}

export function LedgerSection({ businessId }: Props) {
  const { userContext } = useContext(UserContext);
  const activeReadScope = userContext?.context.activeReadScope;

  const variables = useMemo(
    () => ({
      financialEntityIds: [businessId],
      // Every business the user reads as, not just the first: a narrower owner filter would hide
      // the other scoped businesses' records. With no scope the filter is omitted (RLS still applies).
      ownerIds: activeReadScope?.length ? activeReadScope : undefined,
      limit: LEDGER_SECTION_LIMIT,
    }),
    [activeReadScope, businessId],
  );

  const [{ data, fetching }] = useQuery({
    query: BusinessLedgerSectionDocument,
    variables,
  });

  if (fetching) {
    return <div>Loading ledger records...</div>;
  }

  const records = data?.ledgerRecordsByFilters ?? [];

  return (
    <Card>
      <CardHeader className="flex w-full justify-between items-center">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Ledger Records</CardTitle>
            <CardDescription>Complete ledger history for this business</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {records.length >= LEDGER_SECTION_LIMIT && (
          <LedgerTruncationNotice limit={LEDGER_SECTION_LIMIT} />
        )}
        <div className="rounded-md border">
          <LedgerTable ledgerRecordsData={records} />
        </div>
      </CardContent>
    </Card>
  );
}
