import { useEffect, useState, type ReactElement } from 'react';
import { t } from '../i18n/index.js';
import { notedPerson, onSignedInElsewhere, personOfThisPage } from '../lib/cookie-session.js';
import { ROUTES } from '../router/routes.js';
import { SessionExpiryFrame, useReauthRequest } from './session-expiry-frame.js';
import { Button } from './ui/button.js';

const SIGN_IN_TAB = `${ROUTES.LOGIN}?${new URLSearchParams({ reauth: '1', returnTo: ROUTES.SIGNED_IN })}`;

/**
 * Signs in again on Accounter's own sign-in screen, in a tab of its own: signing in with Google or
 * an emailed link leaves the page it starts from. This page carries on once its person has signed in
 * there, or in any other tab, since they all share the session. (Somebody else who signs in makes
 * it load anew: see `OwnSessionApp`.)
 */
export function OwnSessionExpiryDialog(): ReactElement {
  const { open, settle } = useReauthRequest();
  const [opened, setOpened] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    const carryOn = (): void => {
      const now = notedPerson();
      if (now && now.email === personOfThisPage()?.email) {
        setOpened(false);
        settle('authenticated');
      }
    };
    const stopListening = onSignedInElsewhere(carryOn);
    // A tab the browser had put to sleep hears of nothing, so it also looks when it is looked at.
    window.addEventListener('focus', carryOn);
    return () => {
      stopListening();
      window.removeEventListener('focus', carryOn);
    };
  }, [open, settle]);

  const signIn = (): void => {
    if (window.open(SIGN_IN_TAB, '_blank')) {
      setOpened(true);
    } else {
      // The browser blocks new tabs: sign in on this one.
      settle('redirect');
    }
  };

  return (
    <SessionExpiryFrame
      open={open}
      description={
        opened
          ? t('Sign in in the tab that opened. This page then continues where you left off.')
          : t('Your session expired. Sign in to continue where you left off.')
      }
      onGiveUp={() => settle('redirect')}
    >
      <Button onClick={signIn}>{t('Sign in')}</Button>
    </SessionExpiryFrame>
  );
}
