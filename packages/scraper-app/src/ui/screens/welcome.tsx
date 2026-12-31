import { useRef, useState, type ChangeEvent, type DragEvent, type ReactElement } from 'react';
import { ArrowRight, FolderOpen, KeyRound } from 'lucide-react';
import { Button, Card, cn } from '../components/accounter.js';
import { Banner } from '../components/honeycomb.js';
import { OnboardingFrame } from '../components/onboarding-frame.js';
import { useVault } from '../contexts/vault-context.js';
import { fileFromDrop, pickVaultFile, supportsOpenPicker } from '../lib/vault-file.js';

export function Welcome(): ReactElement {
  const vault = useVault();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [pickError, setPickError] = useState<string | null>(null);

  async function handleChooseFile() {
    setPickError(null);
    if (!supportsOpenPicker()) {
      fileInputRef.current?.click();
      return;
    }
    try {
      const picked = await pickVaultFile();
      if (picked) vault.chooseFile(picked);
    } catch {
      // Some environments expose the API but refuse it (e.g. inside an iframe).
      fileInputRef.current?.click();
    }
  }

  function handleInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) vault.chooseFile({ file, handle: null });
  }

  async function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const picked = await fileFromDrop(event.dataTransfer);
    if (picked) vault.chooseFile(picked);
    else setPickError('Drop a single vault file.');
  }

  return (
    <OnboardingFrame
      wide
      title="Your bank logins, in a file only you keep"
      description="The vault file holds the logins this app reads your banks and cards with. It is encrypted with your master password, unlocked in memory for this session only, and never stored by the app."
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Card
          role="region"
          aria-labelledby="open-vault-title"
          className="flex flex-col gap-4 rounded-hc-lg p-5"
        >
          <div>
            <FolderOpen className="mb-3 size-5 text-hc-fg-2" aria-hidden="true" />
            <h2 id="open-vault-title" className="hc-heading">
              Open my vault
            </h2>
            <p className="mt-1 text-sm text-hc-fg-2">
              I already have a vault file and its master password.
            </p>
          </div>
          <div
            className={cn(
              'flex flex-1 flex-col items-center justify-center gap-3 rounded-hc-md border border-dashed border-hc-line-emphasis px-4 py-6 text-sm text-hc-fg-2 transition-colors',
              dragging && 'border-hc-accent-line bg-hc-selected',
            )}
            onDragOver={event => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={event => void handleDrop(event)}
          >
            Drop the file here, or
            <Button onClick={() => void handleChooseFile()}>Choose file…</Button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            className="sr-only"
            tabIndex={-1}
            aria-label="Vault file"
            onChange={handleInputChange}
          />
          {pickError && (
            <p role="alert" className="text-sm text-hc-danger">
              {pickError}
            </p>
          )}
        </Card>

        <Card
          role="region"
          aria-labelledby="create-vault-title"
          className="flex flex-col gap-4 rounded-hc-lg p-5"
        >
          <div className="flex-1">
            <KeyRound className="mb-3 size-5 text-hc-fg-2" aria-hidden="true" />
            <h2 id="create-vault-title" className="hc-heading">
              Create a new vault
            </h2>
            <p className="mt-1 text-sm text-hc-fg-2">
              First time here? Choose a master password and connect to Accounter. You add your banks
              and cards after that.
            </p>
          </div>
          <Button variant="outline" onClick={vault.startCreate}>
            Get started
            <ArrowRight className="rtl:rotate-180" aria-hidden="true" />
          </Button>
        </Card>
      </div>

      <Banner tone="neutral" className="mt-4" title="How saving works">
        What you change while working (a login, where an account goes, a setting) is kept for this
        session. Save it to your vault file before you close the app, or it is lost. The app reminds
        you while there is something to save.
      </Banner>
    </OnboardingFrame>
  );
}
