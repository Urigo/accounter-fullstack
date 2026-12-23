import { useState, type ReactElement } from 'react';
import { Trash2 } from 'lucide-react';
import type { Table } from '@tanstack/react-table';
import type { PaginatedTableFeaturesConfig } from '@/lib/table-features.js';
import { useDeleteBusiness } from '../../hooks/use-delete-business.js';
import { t } from '../../i18n/index.js';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '../ui/alert-dialog.js';
import { Button } from '../ui/button.js';
import {
  isBusinessUnused,
  type BusinessTableMeta,
  type BusinessTableRow,
} from './business-rows.js';

interface BusinessRowActionsProps {
  row: BusinessTableRow;
  table: Table<PaginatedTableFeaturesConfig, BusinessTableRow>;
}

export function BusinessRowActions({ row, table }: BusinessRowActionsProps): ReactElement {
  const [open, setOpen] = useState(false);
  const { fetching, deleteBusiness } = useDeleteBusiness();
  const meta = table.options.meta as BusinessTableMeta | undefined;
  // Only unused businesses may be deleted; usage must be loaded (non-null) and all zero.
  const canDelete = isBusinessUnused(row);

  const onConfirm = async (): Promise<void> => {
    const deleted = await deleteBusiness({ businessId: row.id });
    if (deleted) {
      setOpen(false);
      // Selection outlives the loaded rows (it survives filter changes), so a deleted business
      // would otherwise linger in it and reach the next merge or batch update.
      table.setRowSelection(selection => {
        const { [row.id]: _deleted, ...rest } = selection;
        return rest;
      });
      meta?.refetchBusinesses?.();
    }
  };

  // A disabled <button> swallows pointer events, so a native `title` tooltip never shows. When
  // deletion isn't allowed, render the disabled button inside a hoverable span that carries the
  // tooltip, and skip the AlertDialog wrapper entirely (nothing can open it).
  if (!canDelete) {
    // Usage counts are null until the lazy query loads them. Once loaded, a non-deletable business
    // is genuinely in use — reflect that rather than telling the user to enable a usage column.
    const isUsageLoaded = row.totalTransactions !== null;
    const disabledTitle = isUsageLoaded
      ? t('This business is in use and cannot be deleted')
      : t('Only unused businesses can be deleted — enable a usage column to load usage');
    return (
      <span title={disabledTitle} className="inline-block cursor-not-allowed">
        <Button
          variant="ghost"
          size="icon"
          className="text-red-600 hover:text-red-700 pointer-events-none"
          disabled
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </span>
    );
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="text-red-600 hover:text-red-700"
          title={t('Delete business')}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('Delete "{name}"?', { name: row.name })}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('This permanently deletes the business and cannot be undone.')}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
          <AlertDialogAction
            onClick={event => {
              event.preventDefault();
              void onConfirm();
            }}
            disabled={fetching}
            className="bg-red-600 hover:bg-red-700"
          >
            {t('Delete')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
