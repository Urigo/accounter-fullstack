import { useState, type FormEvent, type ReactElement } from 'react';
import { FileLock2 } from 'lucide-react';
import { Button, Card, Field, FieldError, FieldLabel } from '../components/accounter.js';
import { OnboardingFrame } from '../components/onboarding-frame.js';
import { SecretInput } from '../components/secret-input.js';
import { useVault } from '../contexts/vault-context.js';
import { formatFileSize } from '../lib/vault-file.js';

export function VaultUnlock(): ReactElement {
  const vault = useVault();
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    await vault.open(password);
    setLoading(false);
  }

  const file = vault.picked?.file;

  return (
    <OnboardingFrame
      title="Unlock your vault"
      description="The file is decrypted in memory. It is not copied to this computer."
      back={{ label: 'Back', onClick: vault.backToWelcome }}
    >
      <Card className="rounded-hc-lg p-5">
        <form className="grid gap-5" onSubmit={event => void handleSubmit(event)}>
          {file && (
            <div className="flex items-center gap-3 rounded-hc-md border border-hc-line-subtle bg-hc-raised px-3 py-2.5 text-sm">
              <FileLock2 className="size-5 shrink-0 text-hc-fg-3" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{file.name}</p>
                <p className="text-hc-fg-3">{formatFileSize(file.size)}</p>
              </div>
              <Button type="button" size="sm" variant="ghost" onClick={vault.backToWelcome}>
                Change
              </Button>
            </div>
          )}
          <Field className="gap-2" data-invalid={vault.error ? true : undefined}>
            <FieldLabel htmlFor="password">Master password</FieldLabel>
            <SecretInput
              id="password"
              value={password}
              onChange={event => setPassword(event.target.value)}
              disabled={loading}
              aria-invalid={vault.error ? true : undefined}
              aria-describedby={vault.error ? 'unlock-error' : undefined}
              autoComplete="current-password"
              autoFocus
            />
            {vault.error && <FieldError id="unlock-error">{vault.error}</FieldError>}
          </Field>
          <Button type="submit" size="lg" disabled={loading || !password}>
            {loading ? 'Unlocking…' : 'Unlock'}
          </Button>
        </form>
      </Card>
    </OnboardingFrame>
  );
}
