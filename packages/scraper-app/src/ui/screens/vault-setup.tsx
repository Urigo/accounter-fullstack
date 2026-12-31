import { useState, type FormEvent, type ReactElement } from 'react';
import { Save } from 'lucide-react';
import {
  Button,
  Card,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
} from '../components/accounter.js';
import { Banner, Steps } from '../components/honeycomb.js';
import { OnboardingFrame } from '../components/onboarding-frame.js';
import { SecretInput } from '../components/secret-input.js';
import { useVault, type SaveOutcome } from '../contexts/vault-context.js';
import { saveLabel, saveProblem } from '../lib/use-save-vault.js';

const STEPS = ['Password', 'Accounter', 'Save'] as const;
type SetupStep = 0 | 1 | 2;

/** Creates a vault: a master password, the Accounter server it uploads to, and the file. */
export function VaultSetup(): ReactElement {
  const vault = useVault();
  const [step, setStep] = useState<SetupStep>(0);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [passwordProblem, setPasswordProblem] = useState<'short' | 'mismatch' | null>(null);
  const [serverUrl, setServerUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  // Whether the fields are as they were refused. Correcting one takes the reason away, as it does
  // with the password's problem.
  const [refused, setRefused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  function handlePassword(event: FormEvent) {
    event.preventDefault();
    if (password.length < 8) setPasswordProblem('short');
    else if (password === confirm) setStep(1);
    else setPasswordProblem('mismatch');
  }

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    const created = await vault.create(password, serverUrl, apiKey);
    setLoading(false);
    setRefused(!created);
    if (created) setStep(2);
  }

  async function handleSave() {
    setLoading(true);
    setSaveError(null);
    try {
      const outcome: SaveOutcome = await vault.save();
      setSaveError(saveProblem(outcome, vault.fileName ?? 'the file'));
      // After a download, the banner in the app asks the user to confirm they kept the file.
      if (outcome === 'saved' || outcome === 'downloaded') vault.finishSetup();
    } catch {
      setSaveError('Could not save the file. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  const short = passwordProblem === 'short';
  const mismatch = passwordProblem === 'mismatch';

  return (
    <OnboardingFrame
      title={step === 2 ? 'Your vault is ready' : 'Create a new vault'}
      description={
        [
          'The master password encrypts every login in the vault.',
          'Connect to Accounter, so your transactions have somewhere to go. You can also do this later, in Businesses.',
          'It exists only in this session for now. Save it as a file and keep it somewhere safe: you open it each time you use the app.',
        ][step]
      }
      // Not while it is being created: the vault would still be created after leaving.
      back={
        step === 2
          ? undefined
          : { label: 'Back to start', onClick: vault.backToWelcome, disabled: loading }
      }
    >
      <Steps
        label="Setup progress"
        steps={STEPS.map((label, index) => ({
          key: label,
          label,
          state: index < step ? 'done' : index === step ? 'active' : 'waiting',
        }))}
      />

      <Card className="mt-4 rounded-hc-lg p-5">
        {step === 0 && (
          <form className="grid gap-5" onSubmit={handlePassword}>
            <Field className="gap-2" data-invalid={short || undefined}>
              <FieldLabel htmlFor="setup-password">Master password</FieldLabel>
              <SecretInput
                id="setup-password"
                value={password}
                onChange={event => {
                  setPassword(event.target.value);
                  setPasswordProblem(null);
                }}
                autoComplete="new-password"
                aria-invalid={short || undefined}
                aria-describedby="setup-password-help"
                autoFocus
              />
              {short ? (
                <FieldError id="setup-password-help">
                  The password needs at least 8 characters.
                </FieldError>
              ) : (
                <FieldDescription id="setup-password-help">At least 8 characters.</FieldDescription>
              )}
            </Field>
            <Field className="gap-2" data-invalid={mismatch || undefined}>
              <FieldLabel htmlFor="setup-confirm">Confirm password</FieldLabel>
              <SecretInput
                id="setup-confirm"
                secret="the confirmed password"
                value={confirm}
                onChange={event => {
                  setConfirm(event.target.value);
                  setPasswordProblem(null);
                }}
                autoComplete="new-password"
                aria-invalid={mismatch || undefined}
                aria-describedby={mismatch ? 'setup-confirm-error' : undefined}
              />
              {mismatch && (
                <FieldError id="setup-confirm-error">The passwords do not match.</FieldError>
              )}
            </Field>
            <Banner tone="warning" title="There is no recovery">
              If you forget this password, the vault cannot be opened.
            </Banner>
            <Button type="submit" className="justify-self-end">
              Next
            </Button>
          </form>
        )}

        {step === 1 && (
          <form className="grid gap-5" onSubmit={event => void handleCreate(event)}>
            <Field className="gap-2">
              <FieldLabel htmlFor="setup-server-url">Server address</FieldLabel>
              <Input
                id="setup-server-url"
                type="url"
                className="bg-hc-surface"
                value={serverUrl}
                onChange={event => {
                  setServerUrl(event.target.value);
                  setRefused(false);
                }}
                placeholder="http://localhost:4000/graphql"
                aria-describedby="setup-server-url-help"
                autoFocus
              />
              <FieldDescription id="setup-server-url-help">
                The GraphQL endpoint, including its path.
              </FieldDescription>
            </Field>
            <Field className="gap-2">
              <FieldLabel htmlFor="setup-api-key">API key</FieldLabel>
              <SecretInput
                id="setup-api-key"
                secret="API key"
                value={apiKey}
                onChange={event => {
                  setApiKey(event.target.value);
                  setRefused(false);
                }}
                autoComplete="off"
                aria-describedby="setup-api-key-help"
              />
              <FieldDescription id="setup-api-key-help">
                The key of the business to upload to. More businesses can be added later.
              </FieldDescription>
            </Field>
            {refused && vault.error && (
              <Banner tone="danger" role="alert">
                {vault.error}
              </Banner>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={loading} onClick={() => setStep(0)}>
                Back
              </Button>
              <Button type="submit" disabled={loading}>
                {loading ? 'Creating…' : 'Create vault'}
              </Button>
            </div>
          </form>
        )}

        {step === 2 && (
          <div className="grid gap-3">
            {saveError && (
              <Banner tone="danger" role="alert">
                {saveError}
              </Banner>
            )}
            <Button size="lg" disabled={loading} onClick={() => void handleSave()}>
              <Save aria-hidden="true" />
              {loading ? 'Saving…' : saveLabel(vault)}
            </Button>
            <Button variant="ghost" onClick={vault.finishSetup}>
              I’ll do it later
            </Button>
            <p className="text-center text-sm text-hc-fg-3">
              Until you save, a reminder stays at the top of every screen.
            </p>
          </div>
        )}
      </Card>
    </OnboardingFrame>
  );
}
