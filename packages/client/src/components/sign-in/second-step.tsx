import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { KeyRound } from 'lucide-react';
import { useNavigate } from 'react-router';
import { authErrorText } from '../../helpers/auth-error-text.js';
import { useAuthAttempt } from '../../hooks/use-auth-attempt.js';
import { t } from '../../i18n/index.js';
import { fetchWaitingSignIn, sendSecondStep, type WaitingSignIn } from '../../lib/auth-api.js';
import { opensSignedIn } from '../../lib/cookie-session.js';
import { loadPasskeys, signInWithPasskey, supportsPasskeys } from '../../lib/passkeys.js';
import { enter } from '../../lib/sign-in.js';
import { ROUTES } from '../../router/routes.js';
import { Button } from '../ui/button.js';
import { Spinner } from '../ui/spinner.js';
import { CodeForm } from './code-form.js';
import { SignInFrame } from './sign-in-frame.js';
import { WaitingForServer } from './waiting-for-server.js';

/**
 * Asks for the second step, once Google or an emailed link has shown whose account it is. The server
 * knows the browser by a cookie until then, so the page can be loaded again.
 */
export function SecondStep({ returnTo }: { returnTo: string }): ReactElement {
  const navigate = useNavigate();
  const [waiting, setWaiting] = useState<WaitingSignIn | null>(null);
  const [isRecovery, setIsRecovery] = useState(false);
  const { pending, error, attempt } = useAuthAttempt();
  const offersPasskey = !!waiting?.passkey && supportsPasskeys();

  const load = useCallback(
    () => void attempt('load', async () => setWaiting(await fetchWaitingSignIn())),
    [attempt],
  );
  useEffect(load, [load]);

  useEffect(() => {
    if (offersPasskey) {
      void loadPasskeys();
    }
  }, [offersPasskey]);

  const startAgain = (): void =>
    void navigate(opensSignedIn ? `${ROUTES.LOGIN}?reauth=1` : ROUTES.LOGIN, {
      replace: true,
      state: { returnTo: waiting?.returnTo ?? returnTo },
    });

  if (error === 'STEP_EXPIRED') {
    return (
      <SignInFrame title={t('Sign in again')} description={authErrorText(error)}>
        <Button className="w-full" onClick={startAgain}>
          {t('Sign in again')}
        </Button>
      </SignInFrame>
    );
  }
  if (!waiting) {
    return (
      <SignInFrame title={t('Sign In')} error={error && authErrorText(error)}>
        {error ? (
          <Button className="w-full" onClick={load}>
            {t('Try again')}
          </Button>
        ) : (
          <WaitingForServer />
        )}
      </SignInFrame>
    );
  }

  const { email } = waiting;
  return (
    <SignInFrame
      title={t('Enter the code')}
      description={
        isRecovery
          ? t('You are signing in as {email}. Each recovery code works once.', { email })
          : t('You are signing in as {email}. Your authenticator app shows the code.', { email })
      }
      error={error && authErrorText(error)}
    >
      <CodeForm
        key={String(isRecovery)}
        isRecovery={isRecovery}
        submitLabel={t('Sign in')}
        pending={pending === 'code'}
        disabled={!!pending}
        onSubmit={code => attempt('code', async () => enter((await sendSecondStep(code)).returnTo))}
      />
      <div className="space-y-1">
        {offersPasskey ? (
          <Button
            variant="outline"
            className="w-full"
            disabled={!!pending}
            onClick={() =>
              void attempt('passkey', async () =>
                enter((await signInWithPasskey(waiting.returnTo)).returnTo),
              )
            }
          >
            {pending === 'passkey' ? <Spinner /> : <KeyRound />}
            {t('Use a passkey')}
          </Button>
        ) : null}
        <Button variant="link" className="w-full" onClick={() => setIsRecovery(!isRecovery)}>
          {isRecovery ? t('Use the authenticator app') : t('Use a recovery code')}
        </Button>
        <Button variant="link" className="w-full" onClick={startAgain}>
          {t('Sign in another way')}
        </Button>
      </div>
    </SignInFrame>
  );
}
