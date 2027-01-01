import { useState, type ReactElement } from 'react';
import { ChevronDown, Download, Lock, Save } from 'lucide-react';
import { toast } from 'sonner';
import { useVault } from '../contexts/vault-context.js';
import { ApiError } from '../lib/api.js';
import { useSaveVault } from '../lib/use-save-vault.js';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './accounter.js';
import { DangerAction } from './danger-action.js';
import { Dot, Status } from './honeycomb.js';

/** The open vault in the header: its file, whether it is saved, and what to do with it. */
export function VaultMenu(): ReactElement {
  const vault = useVault();
  const { label, save, downloadCopy } = useSaveVault();
  const [confirmClose, setConfirmClose] = useState(false);

  const dirty = !!vault.changes?.dirty;
  const tone = dirty ? 'warning' : 'success';
  const state = vault.changes?.neverSaved
    ? 'Not saved yet'
    : dirty
      ? 'Unsaved changes'
      : 'All changes saved';

  async function closeVault(discardChanges: boolean) {
    try {
      await vault.close(discardChanges);
    } catch (error) {
      const code = error instanceof ApiError ? error.message : null;
      if (code === 'unsaved-changes') {
        // Changes this tab hadn't heard of (made in another tab): ask before discarding them.
        setConfirmClose(true);
      } else if (code === 'run-in-progress') {
        toast.error('A run is going. Close the vault after it finishes.');
      } else if (code === 'session-changed') {
        toast.error('This vault was already closed in another tab.');
      } else {
        toast.error('Could not close the vault. Please try again.');
      }
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="min-w-0 max-w-64 shrink"
            aria-label={`Vault ${vault.fileName ?? ''}: ${state}`}
          >
            <Dot tone={tone} />
            <span className="truncate">{vault.fileName}</span>
            <ChevronDown aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <div className="px-2 py-1.5">
            <p className="truncate text-sm font-semibold">{vault.fileName}</p>
            <Status tone={tone}>{state}</Status>
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={vault.saving} onSelect={() => void save()}>
            <Save aria-hidden="true" />
            <span className="truncate">{label}</span>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void downloadCopy()}>
            <Download aria-hidden="true" />
            Download a copy
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => (dirty ? setConfirmClose(true) : void closeVault(false))}
          >
            <Lock aria-hidden="true" />
            Close vault
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={confirmClose} onOpenChange={setConfirmClose}>
        <AlertDialogContent className="sm:max-w-[420px]">
          <AlertDialogHeader>
            <AlertDialogTitle>Close without saving?</AlertDialogTitle>
            <AlertDialogDescription>
              The changes that are not in {vault.fileName ?? 'your vault file'} yet will be lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <DangerAction onClick={() => void closeVault(true)}>Discard and close</DangerAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
