import { useMemo, type ReactElement } from 'react';
import { X } from 'lucide-react';
import type { Table } from '@tanstack/react-table';
import { ChargesBatchActionsMenu } from '../../components/charges/charges-batch-actions-menu.js';
import type { ChargeRow } from '../../components/charges/charges-table.js';
import { MergeChargesButton } from '../../components/common/index.js';
import { Button } from '../../components/ui/button.js';
import { t } from '../../i18n/index.js';
import type { PaginatedTableFeaturesConfig } from '../../lib/table-features.js';

type Props = {
  table: Table<PaginatedTableFeaturesConfig, ChargeRow>;
  selectedIds: string[];
  /** Called once selected charges were merged: the merge removes charges from the list. */
  onMerged: () => void;
  /** Clears the selection. */
  onClear: () => void;
};

/** The actions on the selected charges, shown above the list while any are selected. */
export function SelectionBar({
  table,
  selectedIds,
  onMerged,
  onClear,
}: Props): ReactElement | null {
  // Each charge carries the callback and the merge calls every one; Relay sends the identical
  // requests once.
  const selected = useMemo(
    () => selectedIds.map(id => ({ id, onChange: onMerged })),
    [selectedIds, onMerged],
  );
  if (selected.length === 0) {
    return null;
  }
  return (
    <div
      role="toolbar"
      aria-label={t('Selected charges')}
      className="flex flex-wrap items-center gap-2 rounded-md bg-foreground py-1 pe-1 ps-4 text-background"
    >
      <span className="me-2 text-sm font-semibold tabular-nums">
        {t('{count} selected', { count: selected.length })}
      </span>
      <MergeChargesButton selected={selected} resetMergeList={onClear} label={t('Merge charges')} />
      <ChargesBatchActionsMenu table={table} variant="buttons" />
      <div className="grow" />
      <Button
        variant="ghost"
        size="sm"
        onClick={onClear}
        className="text-background hover:bg-background/10 hover:text-background"
      >
        <X className="size-4" />
        {t('Clear selection')}
      </Button>
    </div>
  );
}
