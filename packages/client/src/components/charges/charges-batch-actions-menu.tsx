import { useState, type ReactElement } from 'react';
import { ChevronDown, MoreVertical, RefreshCcwDot, Stamp, Tags } from 'lucide-react';
import type { Table } from '@tanstack/react-table';
import type { PaginatedTableFeaturesConfig } from '@/lib/table-features.js';
import { AccountantStatus } from '../../gql/graphql.js';
import { useBatchUpdateChargesAccountantApproval } from '../../hooks/use-batch-update-charges-accountant-approval.js';
import { useRegenerateLedgerRecords } from '../../hooks/use-regenerate-ledger-records.js';
import { useRefreshCharges } from '../../providers/charge-refresh.js';
import { ConfirmationModal } from '../common/index.js';
import { accountantApprovalOptions } from '../common/inputs/accountant-status-menu.js';
import { Button } from '../ui/button.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.js';
import { ChargesBatchTagsDialog } from './charges-batch-tags-dialog.js';
import type { ChargeRow } from './charges-table.js';

interface Props {
  table: Table<PaginatedTableFeaturesConfig, ChargeRow>;
  /** `menu` (default): an icon that opens a menu. `buttons`: one labelled button per action. */
  variant?: 'menu' | 'buttons';
}

const STATUS_ORDER = [
  AccountantStatus.Approved,
  AccountantStatus.Pending,
  AccountantStatus.Unapproved,
] as const;

/**
 * Bulk-action menu rendered next to the selection column header. Operates on the table's currently
 * selected rows. Exposes batch "Regenerate ledger" (mirrors the per-charge
 * {@link RegenerateLedgerRecordsButton}, confirmation modal included), "Change tags" (add/remove
 * tags across all selected charges) and "Accountant status" (set one status on all selected
 * charges, after a confirmation), each in a single request.
 */
export function ChargesBatchActionsMenu({ table, variant = 'menu' }: Props): ReactElement {
  const { regenerateLedgerRecords } = useRegenerateLedgerRecords();
  const { batchUpdateChargesAccountantApproval } = useBatchUpdateChargesAccountantApproval();
  const refreshCharges = useRefreshCharges();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  // The status picked from the menu, waiting for confirmation.
  const [pendingStatus, setPendingStatus] = useState<AccountantStatus | null>(null);
  const [statusConfirmOpen, setStatusConfirmOpen] = useState(false);

  const { rows } = table.getSelectedRowModel();
  const selectedCount = rows.length;
  const selectedIds = rows.map(row => row.original.id);

  // Refresh the selected rows so the table reflects the applied change. Through the table's refresh
  // registry, not row by row: the table reads them all in a few requests, where calling each row's
  // own refetch sent one request per charge, and a full page of them filled the server's
  // connection pool. The selection is read again rather than closed over, since this runs after an
  // awaited mutation.
  function refreshSelected(): void {
    refreshCharges(table.getSelectedRowModel().rows.map(row => row.original.id));
  }

  function onRegenerate(): void {
    if (selectedIds.length === 0) {
      return;
    }
    regenerateLedgerRecords(selectedIds).then(refreshSelected);
  }

  async function onSetAccountantStatus(status: AccountantStatus): Promise<void> {
    if (selectedIds.length === 0) {
      return;
    }
    const updated = await batchUpdateChargesAccountantApproval({ chargeIds: selectedIds, status });
    if (!updated) {
      return;
    }
    const statusById = new Map(updated.map(charge => [charge.id, charge.accountantApproval]));
    // As in the per-row status cell: a table that keeps its rows in a store takes the new status
    // as is; any other loads the row again. Rows are re-read for the reason `refreshSelected` gives.
    for (const row of table.getSelectedRowModel().rows) {
      const newStatus = statusById.get(row.original.id);
      if (!newStatus) {
        continue;
      }
      if (row.original.onApprovalSaved) {
        row.original.onApprovalSaved(newStatus);
      } else {
        row.original.onSaved();
      }
    }
  }

  const statusItems = STATUS_ORDER.map(status => {
    const option = accountantApprovalOptions[status];
    const Icon = option.icon;
    return (
      <DropdownMenuItem
        key={status}
        onSelect={() => {
          setPendingStatus(status);
          setStatusConfirmOpen(true);
        }}
      >
        <Icon className={`size-4 ${option.color}`} />
        {option.label}
      </DropdownMenuItem>
    );
  });

  return (
    <>
      {variant === 'buttons' ? (
        <>
          <Button variant="secondary" size="sm" onClick={() => setConfirmOpen(true)}>
            <RefreshCcwDot className="size-4" />
            Regenerate ledger
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setTagsOpen(true)}>
            <Tags className="size-4" />
            Change tags
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary" size="sm">
                <Stamp className="size-4" />
                Accountant status
                <ChevronDown className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">{statusItems}</DropdownMenuContent>
          </DropdownMenu>
        </>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="size-6"
              aria-label="Batch charge actions"
              onClick={event => event.stopPropagation()}
            >
              <MoreVertical className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem disabled={selectedCount === 0} onSelect={() => setConfirmOpen(true)}>
              <RefreshCcwDot className="size-4" />
              Regenerate ledger
            </DropdownMenuItem>
            <DropdownMenuItem disabled={selectedCount === 0} onSelect={() => setTagsOpen(true)}>
              <Tags className="size-4" />
              Change tags
            </DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger disabled={selectedCount === 0}>
                <Stamp className="size-4" />
                Accountant status
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>{statusItems}</DropdownMenuSubContent>
            </DropdownMenuSub>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <ConfirmationModal
        open={confirmOpen}
        setOpen={setConfirmOpen}
        onConfirm={onRegenerate}
        title={`Are you sure you want to regenerate ledger records for ${selectedCount} selected charge${
          selectedCount === 1 ? '' : 's'
        }?`}
      />
      <ConfirmationModal
        open={statusConfirmOpen}
        setOpen={setStatusConfirmOpen}
        onConfirm={() => {
          if (pendingStatus) {
            void onSetAccountantStatus(pendingStatus);
          }
        }}
        title={`Set accountant status to "${
          pendingStatus ? accountantApprovalOptions[pendingStatus].label : ''
        }" for ${selectedCount} selected charge${selectedCount === 1 ? '' : 's'}?`}
      />
      <ChargesBatchTagsDialog
        chargeIds={selectedIds}
        open={tagsOpen}
        onOpenChange={setTagsOpen}
        onDone={refreshSelected}
      />
    </>
  );
}
