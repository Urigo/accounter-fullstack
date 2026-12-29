import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { t } from '../i18n/index.js';
import { notedPerson, onSignedInElsewhere, personOfThisPage } from '../lib/cookie-session.js';
import { setReauthHandler, type ReauthOutcome } from '../lib/reauth-coordinator.js';
import { ROUTES } from '../router/routes.js';
import { Button } from './ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog.js';

const SIGN_IN_TAB = `${ROUTES.LOGIN}?${new URLSearchParams({ reauth: '1', returnTo: ROUTES.SIGNED_IN })}`;

/** A request's question whether the person will sign in again, while it is open, and its answer. */
function useReauthRequest(): {
  open: boolean;
  settle: (outcome: ReauthOutcome) => void;
} {
  const [open, setOpen] = useState(false);
  const resolveRef = useRef<((outcome: ReauthOutcome) => void) | null>(null);

  const settle = useCallback((outcome: ReauthOutcome) => {
    const resolve = resolveRef.current;
    resolveRef.current = null;
    setOpen(false);
    resolve?.(outcome);
  }, []);

  useEffect(() => {
    setReauthHandler(
      () =>
        new Promise<ReauthOutcome>(resolve => {
          resolveRef.current = resolve;
          setOpen(true);
        }),
    );
    return () => {
      setReauthHandler(null);
    };
  }, []);

  return { open, settle };
}

/**
 * Asks a person whose session ended to sign in again, over the page they were working on, which
 * keeps what they typed.
 *
 * They do so in a tab of its own: signing in with Google or an emailed link leaves the page it
 * starts from. This page carries on once its person has signed in there, or in any other tab, since
 * they all share the session. (Somebody else who signs in makes it load anew: see `SessionApp`.)
 */
export function SessionExpiryDialog(): ReactElement {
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
  // Any dismissal without signing in: the sign-in screen takes over.
  const giveUp = (): void => settle('redirect');

  return (
    <Dialog open={open} onOpenChange={next => (next ? undefined : giveUp())}>
      <DialogContent showCloseButton={false} onInteractOutside={event => event.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t('Session expired')}</DialogTitle>
          <DialogDescription>
            {opened
              ? t('Sign in in the tab that opened. This page then continues where you left off.')
              : t('Your session expired. Sign in to continue where you left off.')}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={giveUp}>
            {t('Go to login page')}
          </Button>
          <Button onClick={signIn}>{t('Sign in')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
