import { useCallback, useState, type ReactElement } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth0 } from '@auth0/auth0-react';
import { t } from '../i18n/index.js';
import { clearStoredAuth0Session } from '../lib/auth0-session.js';
import { SessionExpiryFrame, useReauthRequest } from './session-expiry-frame.js';
import { Button } from './ui/button.js';

/** Signs in again with Auth0, in a popup. */
export function SessionExpiryDialog(): ReactElement {
  const { loginWithPopup } = useAuth0();
  const { open, settle } = useReauthRequest();
  const [signingIn, setSigningIn] = useState(false);

  const handleSignIn = useCallback(async () => {
    setSigningIn(true);
    try {
      // Drop the stale/rotated refresh token so the popup mints a fresh session.
      clearStoredAuth0Session();
      await loginWithPopup({
        authorizationParams: {
          audience: import.meta.env.VITE_AUTH0_AUDIENCE,
          scope: 'openid profile email offline_access',
          prompt: 'login',
        },
      });
      settle('authenticated');
    } catch {
      // Popup blocked, closed, or failed — fall back to the full-page login flow.
      settle('redirect');
    } finally {
      setSigningIn(false);
    }
  }, [loginWithPopup, settle]);

  return (
    <SessionExpiryFrame
      open={open}
      busy={signingIn}
      description={t('Your session expired. Sign in to continue where you left off.')}
      onGiveUp={() => settle('redirect')}
    >
      <Button onClick={handleSignIn} disabled={signingIn}>
        {signingIn ? <Loader2 className="h-4 w-4 animate-spin" /> : t('Sign in')}
      </Button>
    </SessionExpiryFrame>
  );
}
