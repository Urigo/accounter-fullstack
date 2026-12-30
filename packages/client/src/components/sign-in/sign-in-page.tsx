import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { KeyRound } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { authErrorText } from '../../helpers/auth-error-text.js';
import { useAuthAttempt } from '../../hooks/use-auth-attempt.js';
import { useSignInMethods } from '../../hooks/use-sign-in-methods.js';
import { t } from '../../i18n/index.js';
import { sendSignInLink } from '../../lib/auth-api.js';
import { onSignedInElsewhere, opensSignedIn } from '../../lib/cookie-session.js';
import { loadPasskeys, signInWithPasskey, supportsPasskeys } from '../../lib/passkeys.js';
import { keptReturnTo, localPath } from '../../lib/return-to.js';
import { enter, leaveForGoogle } from '../../lib/sign-in.js';
import { ROUTES } from '../../router/routes.js';
import { AccounterSpinner } from '../ui/accounter-spinner.js';
import { Button } from '../ui/button.js';
import { Spinner } from '../ui/spinner.js';
import { EmailForm } from './email-form.js';
import { GoogleMark } from './google-mark.js';
import { NewcomerNote, SignInFrame } from './sign-in-frame.js';

/** How long the server has to answer before the page says why that can take a while. */
const SLOW_ANSWER_MS = 4000;

/**
 * The sign-in screen. Every way in also makes a login for somebody who has none, so there is no
 * signing up.
 *
 * Its address carries what brought the person here: `returnTo`, where they go afterwards; `reauth`,
 * when they are asked to sign in again; `error`, the code of a sign-in that failed on another page;
 * and `#confirm`, an address that the login does not prove to be theirs now, which was sent a link.
 */
export function SignInPage(): ReactElement {
  const { search, hash, state } = useLocation();
  const params = new URLSearchParams(search);
  const returnTo =
    localPath((state as { returnTo?: string } | null)?.returnTo) ??
    localPath(params.get('returnTo')) ??
    keptReturnTo() ??
    ROUTES.APP_HOME;
  const toConfirm = new URLSearchParams(hash.slice(1)).get('confirm');
  const [sentTo, setSentTo] = useState<string | null>(null);

  // Signed in meanwhile in another tab, such as the one the emailed link opened.
  useEffect(() => onSignedInElsewhere(() => window.location.assign(returnTo)), [returnTo]);

  if (toConfirm) {
    return <ConfirmAddress email={toConfirm} returnTo={returnTo} />;
  }
  if (sentTo) {
    return <LinkSent email={sentTo} returnTo={returnTo} onAnotherWay={() => setSentTo(null)} />;
  }
  return (
    <WaysIn
      returnTo={returnTo}
      isReauth={params.get('reauth') === '1'}
      failure={params.get('error')}
      onLinkSent={setSentTo}
    />
  );
}

function WaysIn({
  returnTo,
  isReauth,
  failure,
  onLinkSent,
}: {
  returnTo: string;
  isReauth: boolean;
  /** The code of a sign-in that failed on another page. */
  failure: string | null;
  onLinkSent: (email: string) => void;
}): ReactElement {
  const { methods, error: methodsError, tryAgain } = useSignInMethods();
  const { pending, error, attempt } = useAuthAttempt(failure);
  const offersPasskeys = !!methods?.passkey && supportsPasskeys();

  useEffect(() => {
    if (offersPasskeys) {
      void loadPasskeys();
    }
  }, [offersPasskeys]);

  const frame = (content: ReactNode): ReactElement => (
    <SignInFrame
      title={isReauth && opensSignedIn ? t('Sign in again') : t('Sign In')}
      description={
        isReauth
          ? opensSignedIn
            ? t('You then go back to where you were.')
            : t('Your session expired. Please sign in again.')
          : t(
              'Sign in with the email address you use for Accounter, or the one you were invited with.',
            )
      }
      error={error && authErrorText(error)}
    >
      {content}
    </SignInFrame>
  );

  if (methodsError) {
    return frame(
      <div className="space-y-4 text-center">
        <p role="alert" className="text-sm text-destructive">
          {authErrorText(methodsError)}
        </p>
        <Button className="w-full" onClick={tryAgain}>
          {t('Try again')}
        </Button>
      </div>,
    );
  }
  if (!methods) {
    return frame(<WaitingForServer />);
  }

  return frame(
    <>
      <div className="space-y-3">
        {methods.google ? (
          <Button
            variant="outline"
            className="w-full"
            disabled={!!pending}
            onClick={() => void attempt('google', () => leaveForGoogle(returnTo))}
          >
            {pending === 'google' ? <Spinner /> : <GoogleMark />}
            {t('Continue with Google')}
          </Button>
        ) : null}
        {offersPasskeys ? (
          <Button
            variant="outline"
            className="w-full"
            disabled={!!pending}
            onClick={() =>
              void attempt('passkey', async () =>
                enter((await signInWithPasskey(returnTo)).returnTo),
              )
            }
          >
            {pending === 'passkey' ? <Spinner /> : <KeyRound />}
            {t('Sign in with a passkey')}
          </Button>
        ) : null}
        {methods.email ? (
          <>
            {methods.google || offersPasskeys ? <Or /> : null}
            <EmailForm
              submitLabel={t('Email me a sign-in link')}
              pending={pending === 'email'}
              disabled={!!pending}
              onSubmit={email =>
                void attempt('email', async () => {
                  await sendSignInLink({ email, returnTo });
                  onLinkSent(email);
                })
              }
            />
          </>
        ) : null}
      </div>
      {/* Someone whose session ran out has a workspace: nothing to tell them about getting one. */}
      {isReauth ? null : (
        <NewcomerNote>
          <p className="text-balance">
            {t(
              'New here? Signing in makes your login. You can then request a workspace for your company.',
            )}
          </p>
        </NewcomerNote>
      )}
    </>,
  );
}

/**
 * The loader. A server that nobody has used for a while can be asleep, and starts only when it is
 * asked. The page says so after a few seconds, or it looks stuck.
 */
function WaitingForServer(): ReactElement {
  const [isSlow, setIsSlow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), SLOW_ANSWER_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="space-y-6 text-center">
      <AccounterSpinner className="mx-auto" />
      <p aria-live="polite" className="text-balance text-sm text-muted-foreground">
        {isSlow
          ? t(
              'The server has not answered yet. It may be starting up, which can take a minute or two.',
            )
          : null}
      </p>
    </div>
  );
}

function Or(): ReactElement {
  return (
    <div className="flex items-center gap-3 text-sm text-muted-foreground">
      <span className="h-px flex-1 bg-border" />
      {t('or')}
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

function LinkSent({
  email,
  returnTo,
  onAnotherWay,
}: {
  email: string;
  returnTo: string;
  onAnotherWay: () => void;
}): ReactElement {
  const { pending, error, attempt } = useAuthAttempt();

  return (
    <SignInFrame
      title={t('Check your email')}
      description={t('We sent a sign-in link to {email}.', { email })}
      error={error && authErrorText(error)}
    >
      <p className="text-balance text-center text-sm text-muted-foreground">
        {t(
          'It works once, for 15 minutes. Open it on the device where you want to be signed in. If it does not arrive, look in the spam folder.',
        )}
      </p>
      <div className="space-y-3">
        <Button
          variant="outline"
          className="w-full"
          disabled={!!pending}
          onClick={() =>
            void attempt('email', async () => {
              await sendSignInLink({ email, returnTo });
              toast.success(t('Another link is on its way.'));
            })
          }
        >
          {pending ? <Spinner /> : null}
          {t('Send it again')}
        </Button>
        <Button variant="link" className="w-full" onClick={onAnotherWay}>
          {t('Sign in another way')}
        </Button>
      </div>
    </SignInFrame>
  );
}

function ConfirmAddress({ email, returnTo }: { email: string; returnTo: string }): ReactElement {
  const navigate = useNavigate();

  return (
    <SignInFrame
      title={t('Check your email')}
      description={t(
        'To make sure that {email} is yours, we sent a link there. Open it in this browser to finish.',
        { email },
      )}
    >
      {opensSignedIn ? (
        // They were adding Google to the account they are in.
        <Button className="w-full" asChild>
          <Link to={ROUTES.ACCOUNT}>{t('Back to your account')}</Link>
        </Button>
      ) : (
        <Button
          variant="outline"
          className="w-full"
          onClick={() => void navigate(ROUTES.LOGIN, { replace: true, state: { returnTo } })}
        >
          {t('Sign in another way')}
        </Button>
      )}
    </SignInFrame>
  );
}
