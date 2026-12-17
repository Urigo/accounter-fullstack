'use client';

import { useMemo, useState } from 'react';
import { flexRender, useTable, type ColumnDef } from '@tanstack/react-table';
import { tableFeaturesConfig, type TableFeaturesConfig } from '@/lib/table-features.js';
import { TableDocumentsRowFieldsFragmentDoc } from '../../../../gql/graphql.js';
import { getFragmentData } from '../../../../gql/index.js';
import { useMirroredQuery } from '../../../../relay/mirrored-query.js';
import { recentBusinessIssuedDocumentsQuery } from '../../../../relay/mirrored/recent-business-issued-documents.js';
import { columns, type DocumentsTableRowType } from '../../../documents-table/columns.js';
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

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query RecentBusinessIssuedDocuments($businessId: UUID!, $limit: Int) {
    recentDocumentsByBusiness(businessId: $businessId, limit: $limit) {
      id
      ... on FinancialDocument {
        issuedDocumentInfo {
          id
          status
          externalId
        }
      }
      ...TableDocumentsRowFields
    }
  }
`;

type RowType = DocumentsTableRowType & {
  issuedDocumentInfo?: {
    externalId?: string;
  };
};

interface RecentBusinessDocsProps {
  businessId: string;
  linkedDocumentIds: string[];
  limit?: number;
}

export function RecentBusinessDocs({
  businessId,
  linkedDocumentIds,
  limit,
}: RecentBusinessDocsProps) {
  const [editDocumentId, setEditDocumentId] = useState<string | undefined>(undefined);
  const [{ data, fetching }] = useMirroredQuery(recentBusinessIssuedDocumentsQuery, {
    businessId,
    limit,
  });

  const rows = useMemo(
    (): RowType[] =>
      data?.recentDocumentsByBusiness
        ?.map(rawDocument => {
          const doc = getFragmentData(TableDocumentsRowFieldsFragmentDoc, rawDocument);
          if (!doc) {
            return null;
          }
          return {
            ...(doc as RowType),
            onUpdate: () => {},
            editDocument: () => setEditDocumentId(doc.id),
          };
        })
        .filter((row): row is RowType => !!row) ?? [],
    [data?.recentDocumentsByBusiness],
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
        <CardTitle>Recent Client Documents</CardTitle>
      </CardHeader>
      <CardContent>
        {fetching ? (
          <div>Loading...</div>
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
                    No results.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </CardContent>
      <EditDocumentModal
        documentId={editDocumentId}
        onDone={(): void => setEditDocumentId(undefined)}
        onChange={() => {}}
      />
    </Card>
  );
}
