// import { Check, Clock, X } from 'lucide-react';
import { ChevronRight } from 'lucide-react';
import type { ColumnDef } from '@tanstack/react-table';
import type { ChargeType } from '@/helpers/index.js';
import type { PaginatedTableFeaturesConfig } from '@/lib/table-features.js';
import { cn } from '@/lib/utils.js';
import { t } from '../../i18n/index.js';
import { DataTableColumnHeader, Tooltip, UpdateAccountantStatus } from '../common/index.js';
import { Button } from '../ui/button.js';
import { Checkbox } from '../ui/checkbox.js';
import type { DateProps } from './cells/date.js';
import {
  Amount,
  BankDeposit,
  BusinessTrip,
  Counterparty,
  DateCell,
  Description,
  MoreInfo,
  Tags,
  TaxCategory,
  TypeCell,
  Vat,
} from './cells/index.js';
import { ChargeActionsMenu } from './charge-actions-menu.js';
import { ChargesBatchActionsMenu } from './charges-batch-actions-menu.js';
import type { ChargeRow } from './charges-table.js';

export const columns: ColumnDef<PaginatedTableFeaturesConfig, ChargeRow>[] = [
  {
    id: 'select',
    header: ({ table }) => (
      <div className="flex flex-row gap-1 items-center">
        <Checkbox
          className="border-gray-400"
          checked={
            table.getIsAllPageRowsSelected() ||
            (table.getIsSomePageRowsSelected() && 'indeterminate')
          }
          onCheckedChange={value => table.toggleAllPageRowsSelected(!!value)}
          aria-label={t('Select all')}
        />
        <ChargesBatchActionsMenu table={table} />
      </div>
    ),
    // Every control of the row lives here, in one cluster at its leading edge, so working down the
    // list (select, open, approve, act) never sends the pointer across the table. The rest of the
    // row is data; clicking it also opens or closes the details (`isRowToggleClick`).
    cell: ({ row }) => {
      const isExpanded = row.getIsExpanded();
      return (
        <div className="flex items-center gap-1.5 border-e pe-3">
          <Checkbox
            className="border-gray-400"
            checked={row.getIsSelected()}
            onCheckedChange={value => row.toggleSelected(!!value)}
            aria-label={t('Select row')}
          />
          <Tooltip asChild content={isExpanded ? t('Collapse info') : t('Expand info')}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={isExpanded ? t('Collapse info') : t('Expand info')}
              aria-expanded={isExpanded}
              onClick={event => {
                event.stopPropagation();
                row.toggleExpanded();
              }}
              className="size-7"
            >
              <ChevronRight
                className={cn(
                  'size-4 transition-transform rtl:rotate-180',
                  isExpanded && 'rotate-90 rtl:rotate-90',
                )}
              />
            </Button>
          </Tooltip>
          <UpdateAccountantStatus
            chargeId={row.original.id}
            value={row.original.accountantApproval}
            variant="segmented"
            // Approving changes the status alone. A table that keeps its rows in a store takes the
            // new status from `onStatusChange` below; any other loads the row again.
            onChange={row.original.onApprovalSaved ? undefined : () => row.original.onSaved()}
            onStatusChange={status => {
              row.original.onApprovalSaved?.(status);
              // Once the accountant status is set, the charge is handled — collapse its detail
              // panel so the table returns to the next charge that still needs attention.
              row.toggleExpanded(false);
            }}
          />
          <ChargeActionsMenu
            chargeId={row.original.id}
            chargeType={row.original.type}
            onChange={() => row.original.onChangeWithExpansion(row.getIsExpanded())}
            onDelete={row.original.onDelete}
            isIncome={(row.original.amount?.value ?? 0) > 0}
          />
        </div>
      );
    },
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: 'type',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Type')} />,
    cell: ({ row }) => <TypeCell type={row.getValue<ChargeType>('type')} />,
  },
  {
    accessorKey: 'date',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Date')} />,
    cell: ({ row }) => <DateCell {...row.getValue<DateProps>('date')} />,
  },
  {
    accessorKey: 'amount.value',
    // Right-aligned like the amounts under it; the negative margin cancels the button's padding.
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title={t('Amount')} className="-me-3 justify-end" />
    ),
    // The VAT is a line under the amount, not a column of its own.
    cell: ({ row }) => (
      <div className="flex flex-col items-end gap-1">
        <Amount amount={row.original.amount} />
        {row.original.vat && <Vat {...row.original.vat} />}
      </div>
    ),
    // Sort by absolute amount so charges are ordered by magnitude regardless of income/expense sign.
    sortFn: (rowA, rowB) => {
      const a = Math.abs(rowA.original.amount?.value ?? 0);
      const b = Math.abs(rowB.original.amount?.value ?? 0);
      return a - b;
    },
  },
  {
    accessorKey: 'counterparty.counterparty.name',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Counterparty')} />,
    cell: ({ row }) =>
      row.original.counterparty ? (
        <Counterparty
          {...row.original.counterparty}
          chargeId={row.original.id}
          onChange={() => row.original.onChangeWithExpansion(row.getIsExpanded())}
        />
      ) : null,
  },
  {
    accessorKey: 'description.value',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Description')} />,
    cell: ({ row }) => (
      <Description {...row.original.description} onChange={row.original.onSaved} />
    ),
  },
  {
    accessorKey: 'tags',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Tags')} />,
    // The save's result carries the row, and tags do not feed the deferred ledger validation.
    cell: ({ row }) => <Tags {...row.original.tags} onChange={row.original.onSaved} />,
    enableSorting: false,
  },
  {
    accessorKey: 'taxCategory.taxCategory.name',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('Classification')} />,
    // The business trip, when the charge belongs to one, is a line under the tax category; so is
    // a bank deposit charge's deposit, or a warning when it is not assigned to one yet.
    cell: ({ row }) =>
      row.original.taxCategory || row.original.businessTrip || row.original.bankDeposit ? (
        <div className="flex flex-col gap-1">
          {row.original.taxCategory && <TaxCategory {...row.original.taxCategory} />}
          {row.original.businessTrip && (
            <span className="text-xs text-muted-foreground">
              {t('Trip:')} <BusinessTrip {...row.original.businessTrip} />
            </span>
          )}
          {row.original.bankDeposit && <BankDeposit {...row.original.bankDeposit} />}
        </div>
      ) : null,
  },
  {
    accessorKey: 'moreInfo',
    header: ({ column }) => <DataTableColumnHeader column={column} title={t('More Info')} />,
    // Files dropped anywhere on the row upload to the charge: see `useChargeFileDrop`.
    cell: ({ row }) => <MoreInfo {...row.original.moreInfo} />,
    enableSorting: false,
  },
];
