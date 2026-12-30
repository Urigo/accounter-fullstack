'use client';

import { useMemo, useState } from 'react';
import { graphql } from 'react-relay';
import { flexRender, useTable, type ColumnDef } from '@tanstack/react-table';
import { tableFeaturesConfig, type TableFeaturesConfig } from '@/lib/table-features.js';
import { TableDocumentsRowFieldsFragmentDoc } from '../../../../gql/graphql.js';
import { getFragmentData } from '../../../../gql/index.js';
import { t } from '../../../../i18n/index.js';
import type { RecentBusinessDocsQuery } from '../../../../relay/__generated__/RecentBusinessDocsQuery.graphql.js';
import { prefetchSectionQuery, useSectionQuery } from '../../../../relay/section-query.js';
import { asUrqlFragment } from '../../../../relay/shared-fragment-data.js';
import { columns, type DocumentsTableRowType } from '../../../documents-table/columns.js';
import { Button } from '../../../ui/button.js';
import { Card, CardContent, CardHeader, CardTitle } from '../../../ui/card.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../ui/table.js';
import { EditDocumentModal } from '../../index.js';

const recentBusinessDocsQuery = graphql`
  query RecentBusinessDocsQuery($businessId: UUID!, $limit: Int) {
    recentDocumentsByBusiness(businessId: $businessId, limit: $limit) {
      id
      ... on FinancialDocument {
        issuedDocumentInfo {
          id
          status
          externalId
        }
      }
      ...sharedFragments_TableDocumentsRowFields @relay(mask: false)
    }
  }
`;

type RowType = DocumentsTableRowType & {
  issuedDocumentInfo?: {
    externalId?: string;
  };
};

/** Fetches the business's documents before they are shown (see `prefetchSectionQuery`). */
export function prefetchRecentBusinessDocs(
  businessId: string,
  limit?: number,
): Promise<void> | null {
  return prefetchSectionQuery<RecentBusinessDocsQuery>(recentBusinessDocsQuery, {
    businessId,
    limit,
  });
}

interface RecentBusinessDocsProps {
  businessId: string;
  linkedDocumentIds: string[];
  limit?: number;
  /**
   * List this many documents at first, with a button that shows as many more each time. Replaces
   * `limit`; the rows already shown stay while the next ones load.
   */
  pageSize?: number;
}

export function RecentBusinessDocs({
  businessId,
  linkedDocumentIds,
  limit,
  pageSize,
}: RecentBusinessDocsProps) {
  const [editDocumentId, setEditDocumentId] = useState<string | undefined>(undefined);
  const [shown, setShown] = useState(pageSize);
  const [{ data, fetching }, refetch] = useSectionQuery<RecentBusinessDocsQuery>(
    recentBusinessDocsQuery,
    { businessId, limit: pageSize ? shown : limit },
    { keepPreviousData: !!pageSize },
  );

  const rows = useMemo(
    (): RowType[] =>
      data?.recentDocumentsByBusiness
        ?.map(rawDocument => {
          const doc = getFragmentData(
            TableDocumentsRowFieldsFragmentDoc,
            asUrqlFragment(rawDocument),
          );
          if (!doc) {
            return null;
          }
          return {
            ...(doc as RowType),
            onUpdate: (): void => {
              void refetch();
            },
            editDocument: () => setEditDocumentId(doc.id),
          };
        })
        .filter((row): row is RowType => !!row) ?? [],
    [data?.recentDocumentsByBusiness, refetch],
  );
  const limitedColumns = [
    'date',
    'amount',
    'vat',
    'type',
    'serial',
    'description',
    'remarks',
    'file',
    'actions',
  ];
  const table = useTable({
    features: tableFeaturesConfig,
    data: rows,
    columns: columns.filter(column => column.id && limitedColumns.includes(column.id)) as ColumnDef<
      TableFeaturesConfig,
      RowType
    >[],
    state: {},
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Recent Client Documents')}</CardTitle>
      </CardHeader>
      <CardContent>
        {fetching && !data ? (
          <div>{t('Loading...')}</div>
        ) : (
          <Table>
            <TableHeader>
              {table.getHeaderGroups().map(headerGroup => (
                <TableRow key={headerGroup.id}>
                  {headerGroup.headers.map(header => (
                    <TableHead key={header.id} colSpan={header.colSpan}>
                      {header.isPlaceholder
                        ? null
                        : flexRender(header.column.columnDef.header, header.getContext())}
                    </TableHead>
                  ))}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {table.getRowModel().rows?.length ? (
                table.getRowModel().rows.map(row => (
                  <TableRow
                    key={row.id}
                    data-state={row.getIsSelected() && 'selected'}
                    className={
                      row.original.issuedDocumentInfo?.externalId &&
                      linkedDocumentIds.includes(row.original.issuedDocumentInfo.externalId)
                        ? 'bg-blue-100'
                        : ''
                    }
                  >
                    {row.getVisibleCells().map(cell => (
                      <TableCell key={cell.id}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={table.options.columns.length} className="h-24 text-center">
                    {t('No results.')}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        )}
        {pageSize && shown && rows.length >= shown ? (
          <div className="flex justify-center pt-4">
            <Button
              variant="outline"
              disabled={fetching}
              onClick={(): void => setShown(shown + pageSize)}
            >
              {fetching ? t('Loading…') : t('Show {count} more', { count: pageSize })}
            </Button>
          </div>
        ) : null}
      </CardContent>
      <EditDocumentModal
        documentId={editDocumentId}
        onDone={(): void => setEditDocumentId(undefined)}
        onChange={() => void refetch()}
      />
    </Card>
  );
}
