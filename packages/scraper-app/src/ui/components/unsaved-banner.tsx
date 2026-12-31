import { useState, type ReactElement } from 'react';
import { Download, Save } from 'lucide-react';
import { useVault } from '../contexts/vault-context.js';
import {
  describeChange,
  describeKind,
  groupChanges,
  KIND_MARKS,
  SECTION_LABELS,
} from '../lib/change-labels.js';
import { plural } from '../lib/format.js';
import { useSaveVault } from '../lib/use-save-vault.js';
import { Button } from './accounter.js';
import { Banner, Tag } from './honeycomb.js';
import { TextButton } from './text-link.js';

/**
 * Shown on every screen while the session holds changes that the user's vault file doesn't:
 * closing the app would lose them.
 */
export function UnsavedBanner(): ReactElement | null {
  const vault = useVault();
  const { label, save, downloadCopy, confirmDownloaded } = useSaveVault();
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);

  const { changes } = vault;
  if (!changes?.dirty) return null;

  const fileName = vault.fileName ?? 'your vault file';
  const groups = groupChanges(changes);
  const disabled = busy || vault.saving;

  async function run(action: () => Promise<void>) {
    setBusy(true);
    await action();
    setBusy(false);
  }

  return (
    <Banner
      tone="warning"
      label="Unsaved vault changes"
      className="mb-6"
      title={
        changes.neverSaved
          ? 'This vault hasn’t been saved to a file yet'
          : `${plural(changes.items.length, 'unsaved change')} to ${fileName}`
      }
      actions={
        <>
          {vault.saveMode !== 'download' && (
            <Button
              size="sm"
              variant="outline"
              disabled={disabled}
              onClick={() => void run(downloadCopy)}
            >
              <Download aria-hidden="true" />
              Download copy
            </Button>
          )}
          {/* Outlined: the primary button of the page is the one of the screen under it. */}
          <Button size="sm" variant="outline" disabled={disabled} onClick={() => void run(save)}>
            <Save aria-hidden="true" />
            {vault.saving ? 'Saving…' : label}
          </Button>
        </>
      }
    >
      <p>
        {changes.neverSaved
          ? 'It is kept only for this session. Save it before you close the app.'
          : 'They are kept only for this session. Save before you close the app.'}{' '}
        {groups.length > 0 && (
          <TextButton
            aria-expanded={expanded}
            aria-controls="unsaved-details"
            onClick={() => setExpanded(e => !e)}
          >
            {expanded ? 'Hide changes' : 'Review changes'}
          </TextButton>
        )}
      </p>

      {vault.pendingDownload && (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <p>
            Downloaded {fileName}. Once it{' '}
            {changes.neverSaved ? 'is somewhere safe' : 'has replaced your old vault file'}, confirm
            it here.
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() => void run(confirmDownloaded)}
          >
            {changes.neverSaved ? 'I’ve kept it' : 'I’ve replaced it'}
          </Button>
        </div>
      )}

      {expanded && (
        <div id="unsaved-details" className="mt-3 space-y-3">
          {groups.map(({ section, items }) => (
            <div key={section}>
              <h3 className="hc-label mb-1.5 text-hc-fg-2">{SECTION_LABELS[section]}</h3>
              <ul className="flex flex-wrap gap-1.5">
                {items.map(item => (
                  <li key={item.id}>
                    <Tag>
                      <span aria-hidden="true">{KIND_MARKS[item.kind]}</span>
                      {describeChange(item)}
                      <span className="sr-only"> ({describeKind(item)})</span>
                    </Tag>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {vault.saveMode === 'download' && (
            <p>
              Your browser can’t overwrite files, so saving downloads the vault.
              {!changes.neverSaved && ' Replace your old vault file with it.'}
            </p>
          )}
        </div>
      )}
    </Banner>
  );
}
