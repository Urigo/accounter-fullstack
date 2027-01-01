import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { KeyRound, Smartphone } from 'lucide-react';
import { authErrorText } from '../../helpers/auth-error-text.js';
import type { AuthAttempt } from '../../hooks/use-auth-attempt.js';
import { t } from '../../i18n/index.js';
import {
  addFirstAuthenticatorApp,
  startFirstAuthenticatorApp,
  type NewAuthenticatorApp,
  type SignedInWithCodes,
} from '../../lib/auth-api.js';
import { addFirstPasskey, loadPasskeys, supportsPasskeys } from '../../lib/passkeys.js';
import { enter, openAppOnReload } from '../../lib/sign-in.js';
import { Button } from '../ui/button.js';
import { Spinner } from '../ui/spinner.js';
import { AppDetails } from './app-details.js';
import { CodeForm } from './code-form.js';
import { CopyRecoveryCodes, KEEP_RECOVERY_CODES, RecoveryCodeList } from './recovery-code-list.js';
import { SignInFrame } from './sign-in-frame.js';

/**
 * For a person who needs a second step to sign in and has none yet. Setting one up signs them in.
 * Before the page they came for, they see their recovery codes, which are not shown again.
 */
export function SetUpSecondStep({
  email,
  auth: { pending, error, attempt },
  onStartAgain,
}: {
  /** The address of the login that was used, as it goes into a sentence. */
  email: string;
  auth: AuthAttempt;
  onStartAgain: () => void;
}): ReactElement {
  const [app, setApp] = useState<NewAuthenticatorApp | null>(null);
  const [signedIn, setSignedIn] = useState<SignedInWithCodes | null>(null);
  const offersPasskey = supportsPasskeys();

  const showCodes = (outcome: SignedInWithCodes): void => {
    openAppOnReload();
    setSignedIn(outcome);
  };

  useEffect(() => {
    if (offersPasskey) {
      void loadPasskeys();
    }
  }, [offersPasskey]);

  if (signedIn) {
    const { recoveryCodes, returnTo } = signedIn;
    return (
      <SignInFrame {...KEEP_RECOVERY_CODES} error={error && authErrorText(error)}>
        <RecoveryCodeList codes={recoveryCodes} />
        <div className="space-y-3">
          <CopyRecoveryCodes codes={recoveryCodes} className="w-full" />
          <Button
            className="w-full"
            disabled={!!pending}
            onClick={() => void attempt('enter', async () => enter(returnTo))}
          >
            {pending ? <Spinner /> : null}
            {t('I kept them')}
          </Button>
        </div>
      </SignInFrame>
    );
  }

  if (app) {
    return (
      <SignInFrame
        title={t('Set up an authenticator app')}
        description={t(
          'Scan the QR code with an app such as Google Authenticator, then enter the code it shows.',
        )}
      >
        <AppDetails app={app} />
        {/* Beside the field: on a phone, the top of the page is out of sight here. */}
        {error ? (
          <p role="alert" className="text-center text-sm text-destructive">
            {authErrorText(error)}
          </p>
        ) : null}
        <CodeForm
          submitLabel={t('Continue')}
          pending={!!pending}
          onSubmit={code =>
            attempt('add', async () =>
              showCodes(await addFirstAuthenticatorApp({ token: app.token, code })),
            )
          }
        />
        <Button
          variant="link"
          className="w-full"
          disabled={!!pending}
          onClick={() => void attempt('back', async () => setApp(null))}
        >
          {t('Back')}
        </Button>
      </SignInFrame>
    );
  }

  return (
    <SignInFrame
      title={t('Set up a second step')}
      description={t(
        'You are signing in as {email}. To keep others out, signing in also takes something that only you have.',
        { email },
      )}
      error={error && authErrorText(error)}
    >
      <div className="space-y-6">
        {offersPasskey ? (
          <Choice
            note={t(
              'Your fingerprint, your face or the screen lock of your device. It then signs you in by itself.',
            )}
          >
            <Button
              className="w-full"
              disabled={!!pending}
              onClick={() =>
                void attempt('passkey', async () => showCodes(await addFirstPasskey()))
              }
            >
              {pending === 'passkey' ? <Spinner /> : <KeyRound />}
              {t('Set up a passkey')}
            </Button>
          </Choice>
        ) : null}
        <Choice
          note={t(
            'A code from an app on your phone, such as Google Authenticator, each time you sign in.',
          )}
        >
          <Button
            variant={offersPasskey ? 'outline' : 'default'}
            className="w-full"
            disabled={!!pending}
            onClick={() =>
              void attempt('start', async () => setApp(await startFirstAuthenticatorApp()))
            }
          >
            {pending === 'start' ? <Spinner /> : <Smartphone />}
            {t('Set up an authenticator app')}
          </Button>
        </Choice>
      </div>
      <Button variant="link" className="w-full" onClick={onStartAgain}>
        {t('Sign in another way')}
      </Button>
    </SignInFrame>
  );
}

function Choice({ note, children }: { note: string; children: ReactNode }): ReactElement {
  return (
    <div className="space-y-2 text-center">
      {children}
      <p className="text-balance text-sm text-muted-foreground">{note}</p>
    </div>
  );
}
