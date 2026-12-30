'use client';

import React, { useCallback, useEffect, useMemo } from 'react';
import { graphql, useFragment } from 'react-relay';
import { flexRender, useTable, type ColumnDef, type SortingState } from '@tanstack/react-table';
import { tableFeaturesConfig, type TableFeaturesConfig } from '@/lib/table-features.js';
import {
  getChargeTypeName,
  type ChargeType,
  type TimelessDateString,
} from '../../../../helpers/index.js';
import { useBatchUpdateCharges } from '../../../../hooks/use-batch-update-charges.js';
import { t } from '../../../../i18n/index.js';
import type { SimilarChargesTable_charges$key } from '../../../../relay/__generated__/SimilarChargesTable_charges.graphql.js';
import { Button } from '../../../ui/button.js';
import { Card } from '../../../ui/card.js';
import { Checkbox } from '../../../ui/checkbox.js';
import { DialogHeader, DialogTitle } from '../../../ui/dialog.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../ui/table.js';

const chargesFragment = graphql`
  fragment SimilarChargesTable_charges on Charge @relay(plural: true) {
    id
    __typename
    counterparty {
      name
      id
    }
    minEventDate
    minDebitDate
    minDocumentsDate
    totalAmount {
      raw
      formatted
    }
    vat {
      raw
      formatted
    }
    userDescription
    tags {
      id
      name
    }
    taxCategory {
      id
      name
    }
    ... on BusinessTripCharge {
      businessTrip {
        id
        name
      }
    }
    metadata {
      transactionsCount
      documentsCount
      ledgerCount
      miscExpensesCount
    }
  }
`;

export type SimilarCharge = {
  id: string;
  chargeType: string;
  counterpartyName?: string;
  date?: TimelessDateString;
  amountRaw?: number;
  amountFormatted?: string;
  vatAmountRaw?: number;
  vatAmountFormatted?: string;
  description?: string;
  tags: string[];
  taxCategoryName?: string;
  businessTripName?: string;
  ledgerRecords: number;
  documents: number;
  transactions: number;
  miscExpenses: number;
};

const columns: ColumnDef<TableFeaturesConfig, SimilarCharge>[] = [
  {
    id: 'select',
    header: ({ table }) => (
      <Checkbox
        checked={
          table.getIsAllPageRowsSelected() || (table.getIsSomePageRowsSelected() && 'indeterminate')
        }
        onCheckedChange={value => table.toggleAllPageRowsSelected(!!value)}
        aria-label={t('Select all')}
      />
    ),
    cell: ({ row }) => (
      <Checkbox
        checked={row.getIsSelected()}
        onCheckedChange={value => row.toggleSelected(!!value)}
        aria-label={t('Select row')}
      />
    ),
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: 'chargeType',
    header: t('Type'),
    cell: ({ row }) => <div>{row.getValue('chargeType')}</div>,
  },
  {
    accessorKey: 'counterpartyName',
    header: t('Counterparty'),
    cell: ({ row }) => <div>{row.getValue('counterpartyName')}</div>,
  },
  {
    accessorKey: 'date',
    header: t('Date'),
    cell: ({ row }) => {
      const date = row.getValue('date') as TimelessDateString | undefined;
      return <div>{date ?? t('Missing')}</div>;
    },
  },
  {
    accessorKey: 'amountRaw',
    header: t('Amount'),
    cell: ({ row }) => (
      <div>
        <bdi dir="ltr">{row.original.amountFormatted}</bdi>
      </div>
    ),
  },
  {
    accessorKey: 'vatAmountRaw',
    header: t('VAT Amount'),
    cell: ({ row }) => (
      <div>
        <bdi dir="ltr">{row.original.vatAmountFormatted}</bdi>
      </div>
    ),
  },
  {
    accessorKey: 'description',
    header: t('Description'),
    cell: ({ row }) => <div>{row.getValue('description')}</div>,
  },
  {
    accessorKey: 'taxCategoryName',
    header: t('Tax Category'),
    cell: ({ row }) => <div>{row.getValue('taxCategoryName')}</div>,
  },
  {
    accessorKey: 'tags',
    header: t('Tags'),
    cell: ({ row }) => {
      const tagsValue = row.getValue('tags');
      if (!tagsValue || !Array.isArray(tagsValue) || tagsValue.length === 0) {
        return <div>{t('No tags')}</div>;
      }
      return <div>{tagsValue.join(' | ')}</div>;
    },
  },
  {
    accessorKey: 'businessTripName',
    header: t('Business Trip'),
    cell: ({ row }) => <div>{row.getValue('businessTripName')}</div>,
  },
  {
    accessorKey: 'moreInfo',
    header: t('More Info'),
    cell: ({ row }) => {
      const transactions: number = row.original.transactions || 0;
      const documents: number = row.original.documents || 0;
      const miscExpenses: number = row.original.miscExpenses || 0;
      const ledgerRecords: number = row.original.ledgerRecords || 0;
      return (
        <div className="flex flex-col justify-center text-sm">
          {transactions > 0 && (
            <div>
              {t('Transactions:')} {transactions}
            </div>
          )}
          {documents > 0 && (
            <div>
              {t('Documents:')} {documents}
            </div>
          )}
          {miscExpenses > 0 && (
            <div>
              {t('Misc Expenses:')} {miscExpenses}
            </div>
          )}
          {ledgerRecords > 0 && (
            <div>
              {t('Ledger Records:')} {ledgerRecords}
            </div>
          )}
        </div>
      );
    },
    enableSorting: false,
  },
];

export function SimilarChargesTable({
  data,
  tagIds,
  description,
  onOpenChange,
  title = t('Similar Charges'),
}: {
  data: SimilarChargesTable_charges$key;
  tagIds?: { id: string }[];
  description?: string;
  onOpenChange: (open: boolean) => void;
  title?: string;
}) {
  const [sorting, setSorting] = React.useState<SortingState>([]);
  const [rowSelection, setRowSelection] = React.useState({});

  const similarCharges = useFragment(chargesFragment, data);

  const charges = useMemo((): SimilarCharge[] => {
    const charges: SimilarCharge[] =
      similarCharges.map(c => ({
        id: c.id,
        chargeType: getChargeTypeName(c.__typename as ChargeType),
        counterpartyName: c.counterparty?.name,
        date: c.minEventDate || c.minDebitDate || c.minDocumentsDate || undefined,
        amountRaw: c.totalAmount?.raw,
        amountFormatted: c.totalAmount?.formatted,
        vatAmountRaw: c.vat?.raw,
        vatAmountFormatted: c.vat?.formatted,
        description: c.userDescription || undefined,
        tags: c.tags.map(tag => tag.name),
        taxCategoryName: c.taxCategory?.name,
        businessTripName: c.__typename === 'BusinessTripCharge' ? c.businessTrip?.name : undefined,
        ledgerRecords: c.metadata?.ledgerCount ?? 0,
        documents: c.metadata?.documentsCount ?? 0,
        transactions: c.metadata?.transactionsCount ?? 0,
        miscExpenses: c.metadata?.miscExpensesCount ?? 0,
      })) ?? [];
    return charges;
  }, [similarCharges]);

  useEffect(() => {
    if (data && charges.length === 0) {
      onOpenChange(false);
    }
  }, [data, charges.length, onOpenChange]);

  const table = useTable({
    features: tableFeaturesConfig,
    data: charges,
    columns,
    onSortingChange: setSorting,
    onRowSelectionChange: setRowSelection,
    state: {
      sorting,
      rowSelection,
    },
  });

  const { batchUpdateCharges } = useBatchUpdateCharges();

  const onApproveSelected = useCallback(async () => {
    const ids = table.getSelectedRowModel().rows.map(row => row.original.id);

    await batchUpdateCharges({
      chargeIds: ids,
      fields: {
        ...(tagIds ? { tags: tagIds } : {}),
        ...(description ? { userDescription: description } : {}),
      },
    });

    onOpenChange(false);
  }, [batchUpdateCharges, onOpenChange, table, tagIds, description]);

  useEffect(() => {
    if (data.length === 0) {
      onOpenChange(false);
    }
  }, [data.length, onOpenChange]);

  if (!data.length) {
    return null;
  }

  return (
    <>
      <DialogHeader className="flex flex-row items-center justify-between pe-8">
        <DialogTitle>{title}</DialogTitle>
        <Button onClick={onApproveSelected}>{t('Approve selected')}</Button>
      </DialogHeader>
      <Card>
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map(headerGroup => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map(header => {
                  return (
                    <TableHead key={header.id}>
                      {header.isPlaceholder
                        ? null
                        : flexRender(header.column.columnDef.header, header.getContext())}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.map(row => (
              <TableRow key={row.id} data-state={row.getIsSelected() && 'selected'}>
                {row.getVisibleCells().map(cell => (
                  <TableCell key={cell.id}>
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
