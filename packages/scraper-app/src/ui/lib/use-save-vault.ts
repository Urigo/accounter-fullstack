import { toast } from 'sonner';
import { useVault, type SaveOutcome, type VaultContextValue } from '../contexts/vault-context.js';

/** What saving does in this browser, as a button's text. */
export function saveLabel({
  saveMode,
  fileName,
  changes,
}: Pick<VaultContextValue, 'saveMode' | 'fileName' | 'changes'>): string {
  if (saveMode === 'in-place') return `Save to ${fileName ?? 'your vault file'}`;
  if (saveMode === 'save-as') return 'Save vault file…';
  return changes?.neverSaved ? 'Download vault file' : 'Download updated vault';
}

/** Why nothing was written, for the outcomes that leave the user something to do. */
export function saveProblem(outcome: SaveOutcome, fileName: string): string | null {
  switch (outcome) {
    case 'denied':
      return `The browser was not allowed to write to ${fileName}. Allow it, or download a copy.`;
    case 'session-changed':
      return 'This vault was closed or replaced in another tab, so nothing was saved. Reload the page.';
    default:
      return null;
  }
}

// One toast for all attempts: the next one replaces it. A failure stays until then, since the
// changes it is about are lost when the app closes.
const ONE_TOAST = { id: 'vault-save' };
const UNTIL_NEXT = { ...ONE_TOAST, duration: Infinity };

/** Saving the vault to the user's file, and telling how it went. */
export function useSaveVault(): {
  label: string;
  save: () => Promise<void>;
  downloadCopy: () => Promise<void>;
  confirmDownloaded: () => Promise<void>;
} {
  const vault = useVault();
  const fileName = vault.fileName ?? 'your vault file';

  async function attempt(action: () => Promise<SaveOutcome | void>, failure: string) {
    try {
      const outcome = await action();
      const problem = outcome && saveProblem(outcome, fileName);
      if (problem) toast.error(problem, UNTIL_NEXT);
      else if (outcome === 'saved') toast.success(`Saved to ${fileName}`, ONE_TOAST);
      else toast.dismiss(ONE_TOAST.id);
    } catch {
      toast.error(failure, UNTIL_NEXT);
    }
  }

  return {
    label: saveLabel(vault),
    save: () => attempt(vault.save, 'Could not save the vault. Please try again.'),
    downloadCopy: () => attempt(vault.downloadCopy, 'Could not download a copy. Please try again.'),
    confirmDownloaded: () =>
      attempt(async () => {
        await vault.confirmDownloaded();
        return 'saved';
      }, 'Could not mark the vault as saved. Please try again.'),
  };
}
