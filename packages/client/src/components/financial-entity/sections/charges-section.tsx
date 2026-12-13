import { useCallback, useContext, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from 'urql';
import type { RowSelectionState } from '@tanstack/react-table';
import { Button } from '@/components/ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.js';
import { ChargeSortByField, FinancialEntityChargesSectionDocument } from '@/gql/graphql.js';
import { UserContext } from '@/providers/user-provider.js';
import { ROUTES } from '@/router/routes.js';
import { ChargesTable } from '../../charges/charges-table.js';
import { MergeChargesButton, Pagination } from '../../common/index.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query FinancialEntityChargesSection($page: Int, $limit: Int, $filters: ChargeFilter) {
    allCharges(page: $page, limit: $limit, filters: $filters) {
      nodes {
        id
        ...ChargeForChargesTableFields
      }
      pageInfo {
        totalPages
      }
    }
  }
`;

interface Props {
  /** Any financial entity: a business or a tax category */
  entityId: string;
  description: string;
}

/** The charges that reference the entity (on the charge or in its ledger), newest first */
export function EntityChargesSection({ entityId, description }: Props) {
  const { userContext } = useContext(UserContext);
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});

  const onResetMerge = useCallback((): void => {
    setRowSelection({});
  }, []);

  const adminBusinessId = userContext?.context.adminBusinessId;
  const filters = useMemo(
    () => ({
      byBusinesses: [entityId],
      byOwners: adminBusinessId ? [adminBusinessId] : undefined,
      sortBy: {
        field: ChargeSortByField.Date,
        asc: false,
      },
    }),
    [adminBusinessId, entityId],
  );

  const [{ data, fetching }, refetchCharges] = useQuery({
    query: FinancialEntityChargesSectionDocument,
    variables: {
      filters,
      page: activePageIndex,
      limit: 10,
    },
  });

  // Derive the merge button's input from the row-selection map. Each selected charge gets an
  // `onChange` that refetches the list, so the table refreshes once a merge completes.
  const mergeSelectedCharges = useMemo(
    () =>
      Object.entries(rowSelection)
        .filter(([, isSelected]) => isSelected)
        .map(([id]) => ({
          id,
          onChange: (): void => {
            refetchCharges({ requestPolicy: 'network-only' });
          },
        })),
    [rowSelection, refetchCharges],
  );

  const totalPages = data?.allCharges?.pageInfo.totalPages ?? 1;
  const charges = useMemo(() => data?.allCharges?.nodes ?? [], [data]);

  if (fetching && !charges.length) {
    return <div>Loading charges...</div>;
  }

  return (
    <Card>
      <CardHeader className="flex w-full justify-between items-center">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Charges</CardTitle>
            <CardDescription>{description}</CardDescription>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to={ROUTES.CHARGES.ALL(filters)}>Open in All Charges</Link>
          </Button>
          {totalPages > 1 && (
            <Pagination
              className="flex-fit w-fit mx-0"
              currentPageIndex={activePageIndex}
              onChange={setActivePageIndex}
              totalPages={totalPages}
            />
          )}

          <MergeChargesButton selected={mergeSelectedCharges} resetMergeList={onResetMerge} />
        </div>
      </CardHeader>
      <CardContent>
        <div className="rounded-md border">
          <ChargesTable
            data={charges}
            rowSelection={rowSelection}
            onRowSelectionChange={setRowSelection}
          />
        </div>
      </CardContent>
    </Card>
  );
}
