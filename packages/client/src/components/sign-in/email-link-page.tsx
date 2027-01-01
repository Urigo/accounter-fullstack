import { useEffect, useState, type ReactElement } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { authErrorText } from '../../helpers/auth-error-text.js';
import { useAuthAttempt } from '../../hooks/use-auth-attempt.js';
import { t } from '../../i18n/index.js';
import { redeemSignInLink } from '../../lib/auth-api.js';
import { opensSignedIn } from '../../lib/cookie-session.js';
import { localPath } from '../../lib/return-to.js';
import { enter } from '../../lib/sign-in.js';
import { ROUTES } from '../../router/routes.js';
import { Button } from '../ui/button.js';
import { Spinner } from '../ui/spinner.js';
import { SignInFrame } from './sign-in-frame.js';

type EmailedLink = {
  email: string;
  token: string;
  /** The address becomes a way into the account that asked for the link. */
  add: boolean;
  /** Somebody signed in with Google to get the link, which adds that login where they did so. */
  google: boolean;
};

function readLink(hash: string): EmailedLink | null {
  const params = new URLSearchParams(hash.slice(1));
  const email = params.get('email');
  const token = params.get('token');
  return email && token
    ? { email, token, add: params.get('add') === '1', google: params.get('google') === '1' }
    : null;
}

/** Refusals that did not use the link up, so the same button may work the next time. */
const LINK_STILL_GOOD = ['RATE_LIMITED', 'UNAVAILABLE', 'UNREACHABLE'];

/** What stops the link from working, or null when it can be tried. */
function whyNotToUse(link: EmailedLink | null, error: string | null): string | null {
  if (!link) {
    return t('Part of it is missing. Open it from the email again.');
  }
  if (link.add && (!opensSignedIn || error === 'UNAUTHENTICATED')) {
    return t(
      'It adds an address to the account that asked for it, so it only works in the browser where you are signed in to that account. Sign in, then ask for a new link.',
    );
  }
  return error && !LINK_STILL_GOOD.includes(error) ? authErrorText(error) : null;
}

/**
 * Where an emailed link leads. Nothing happens until the person clicks: mail scanners open links
 * too, and somebody could be sent a link into an account that is not theirs, so the button names
 * the address.
 */
export function EmailLinkPage(): ReactElement {
  const { hash } = useLocation();
  const navigate = useNavigate();
  // oxlint-disable-next-line react/hook-use-state -- read once: the effect takes it out of the address
  const [link] = useState(() => readLink(hash));
  const { pending, error, attempt } = useAuthAttempt();

  useEffect(() => {
    // The secret goes out of the address bar and the browser's history as soon as it is read.
    if (hash) {
      void navigate(ROUTES.SIGN_IN_EMAIL, { replace: true });
    }
  }, [hash, navigate]);

  const problem = whyNotToUse(link, error);
  if (!link || problem) {
    return (
      <SignInFrame title={t('This link does not work')} description={problem}>
        <Button className="w-full" asChild>
          <Link to={link?.add ? ROUTES.ACCOUNT : ROUTES.LOGIN}>
            {link?.add ? t('Go to your account') : t('Get a new link')}
          </Link>
        </Button>
      </SignInFrame>
    );
  }

  const { email, token, add, google } = link;
  const use = async (): Promise<'leaving'> => {
    const outcome = await redeemSignInLink({ email, token });
    if (outcome.status === 'SECOND_STEP') {
      void navigate(ROUTES.SECOND_STEP, { replace: true });
    } else if (add) {
      window.location.assign(localPath(outcome.returnTo) ?? ROUTES.ACCOUNT);
    } else {
      enter(outcome.returnTo);
    }
    return 'leaving';
  };

  return (
    <SignInFrame
      title={add ? t('Add this address') : t('Sign In')}
      description={
        add
          ? t('{email} will be able to sign in to your account.', { email })
          : google
            ? t(
                'You are signing in as {email}. If you have just used a Google account in this browser, it will sign you in from now on.',
                { email },
              )
            : t('You are signing in as {email}.', { email })
      }
      error={error && authErrorText(error)}
    >
      <Button className="w-full" disabled={!!pending} onClick={() => void attempt('link', use)}>
        {pending ? <Spinner /> : null}
        {add ? t('Add to my account') : t('Sign in')}
      </Button>
    </SignInFrame>
  );
}
