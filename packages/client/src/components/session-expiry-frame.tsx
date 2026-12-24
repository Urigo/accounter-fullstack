import { useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { t } from '../i18n/index.js';
import { setReauthHandler, type ReauthOutcome } from '../lib/reauth-coordinator.js';
import { Button } from './ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog.js';

/** A request's question whether the person will sign in again, while it is open, and its answer. */
export function useReauthRequest(): {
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

type SessionExpiryFrameProps = {
  open: boolean;
  /** Signing in is under way, so the dialog must stay. */
  busy?: boolean;
  description: string;
  /** Any dismissal without signing in: the sign-in screen takes over. */
  onGiveUp: () => void;
  /** The button that signs in. */
  children: ReactNode;
};

/**
 * Asks a person whose session ended to sign in again, over the page they were working on, which
 * keeps what they typed.
 */
export function SessionExpiryFrame({
  open,
  busy = false,
  description,
  onGiveUp,
  children,
}: SessionExpiryFrameProps): ReactElement {
  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!next && !busy) {
          onGiveUp();
        }
      }}
    >
      <DialogContent showCloseButton={false} onInteractOutside={event => event.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t('Session expired')}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onGiveUp} disabled={busy}>
            {t('Go to login page')}
          </Button>
          {children}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
