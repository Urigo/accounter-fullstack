import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { KeyRound } from 'lucide-react';
import { useNavigate } from 'react-router';
import { authErrorText } from '../../helpers/auth-error-text.js';
import { useAuthAttempt } from '../../hooks/use-auth-attempt.js';
import { ltr, t } from '../../i18n/index.js';
import { fetchWaitingSignIn, sendSecondStep, type WaitingSignIn } from '../../lib/auth-api.js';
import { opensSignedIn } from '../../lib/cookie-session.js';
import { loadPasskeys, signInWithPasskey, supportsPasskeys } from '../../lib/passkeys.js';
import { enter } from '../../lib/sign-in.js';
import { lazyScreen } from '../../router/lazy-screen.js';
import { ROUTES } from '../../router/routes.js';
import { Button } from '../ui/button.js';
import { Spinner } from '../ui/spinner.js';
import { CodeForm } from './code-form.js';
import { SignInFrame } from './sign-in-frame.js';
import { WaitingForServer } from './waiting-for-server.js';

// Few people ever see it, and it brings the QR code with it.
const SetUpSecondStep = lazyScreen(() =>
  import('./set-up-second-step.js').then(m => ({ default: m.SetUpSecondStep })),
);

const needsSetUp = ({ app, passkey }: WaitingSignIn): boolean => !app && !passkey;

const STEPS = {
  APP: { title: t('Enter the code'), description: t('Your authenticator app shows the code.') },
  RECOVERY: { title: t('Enter the code'), description: t('Each recovery code works once.') },
  PASSKEY: { title: t('Use your passkey'), description: t('That also takes your passkey.') },
  /** The same, in a browser that cannot use it. */
  PASSKEY_ELSEWHERE: {
    title: t('Enter the code'),
    description: t(
      'That also takes your passkey, which this browser cannot use. Sign in with another browser, or enter a recovery code.',
    ),
  },
};

/**
 * Asks for the second step, once Google or an emailed link has shown whose account it is. The server
 * knows the browser by a cookie until then, so the page can be loaded again.
 */
export function SecondStep({ returnTo }: { returnTo: string }): ReactElement {
  const navigate = useNavigate();
  const [waiting, setWaiting] = useState<WaitingSignIn | null>(null);
  const [isRecovery, setIsRecovery] = useState(false);
  const auth = useAuthAttempt();
  const { pending, error, attempt } = auth;
  const offersPasskey = !!waiting?.passkey && supportsPasskeys();

  const load = useCallback(
    () =>
      void attempt('load', async () => {
        const next = await fetchWaitingSignIn();
        if (needsSetUp(next)) {
          await SetUpSecondStep.preload();
        }
        setWaiting(next);
      }),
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

  const { app } = waiting;
  const email = ltr(waiting.email);
  if (needsSetUp(waiting)) {
    return <SetUpSecondStep email={email} auth={auth} onStartAgain={startAgain} />;
  }

  const step = isRecovery
    ? 'RECOVERY'
    : app
      ? 'APP'
      : offersPasskey
        ? 'PASSKEY'
        : 'PASSKEY_ELSEWHERE';
  const takesRecoveryCode = step === 'RECOVERY' || step === 'PASSKEY_ELSEWHERE';
  const { title, description } = STEPS[step];
  return (
    <SignInFrame
      title={title}
      description={`${t('You are signing in as {email}.', { email })} ${description}`}
      error={error && authErrorText(error)}
    >
      {step === 'PASSKEY' ? null : (
        <CodeForm
          key={step}
          isRecovery={takesRecoveryCode}
          submitLabel={t('Sign in')}
          pending={pending === 'code'}
          disabled={!!pending}
          onSubmit={code =>
            attempt('code', async () => enter((await sendSecondStep(code)).returnTo))
          }
        />
      )}
      <div className="space-y-1">
        {offersPasskey ? (
          <Button
            variant={step === 'PASSKEY' ? 'default' : 'outline'}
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
        {takesRecoveryCode ? null : (
          <Button variant="link" className="w-full" onClick={() => setIsRecovery(true)}>
            {t('Use a recovery code')}
          </Button>
        )}
        {step === 'RECOVERY' && app ? (
          <Button variant="link" className="w-full" onClick={() => setIsRecovery(false)}>
            {t('Use the authenticator app')}
          </Button>
        ) : null}
        <Button variant="link" className="w-full" onClick={startAgain}>
          {t('Sign in another way')}
        </Button>
      </div>
    </SignInFrame>
  );
}
