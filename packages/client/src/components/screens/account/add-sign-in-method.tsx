import { useState, type ReactElement } from 'react';
import { KeyRound, Mail } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { toast } from 'sonner';
import { useAuthAttempt } from '../../../hooks/use-auth-attempt.js';
import { useSignInMethods } from '../../../hooks/use-sign-in-methods.js';
import { t } from '../../../i18n/index.js';
import { sendSignInLink, startGoogle } from '../../../lib/auth-api.js';
import { addPasskey, loadPasskeys, supportsPasskeys } from '../../../lib/passkeys.js';
import type { AddSignInMethod_account$key } from '../../../relay/__generated__/AddSignInMethod_account.graphql.js';
import { ROUTES } from '../../../router/routes.js';
import { EmailForm } from '../../sign-in/email-form.js';
import { GoogleMark } from '../../sign-in/google-mark.js';
import { Button } from '../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../ui/dialog.js';
import { Spinner } from '../../ui/spinner.js';
import { Refusal } from './account-card.js';
import { browserName } from './browser-name.js';
import { PasskeyNameForm } from './passkey-name-form.js';

const accountFragment = graphql`
  fragment AddSignInMethod_account on MyAccount {
    sessions {
      id
      isCurrent
      browser
      system
    }
  }
`;

/** Adds a way to sign in: those the server offers, and nothing where it has no sign-in of its own. */
export function AddSignInMethod({
  account,
  onAdded,
}: {
  account: AddSignInMethod_account$key;
  onAdded: () => void;
}): ReactElement | null {
  const { sessions } = useFragment(accountFragment, account);
  const { methods } = useSignInMethods();
  const { pending, error, attempt } = useAuthAttempt();

  if (!methods) {
    return null;
  }

  const here = sessions.find(({ isCurrent }) => isCurrent);
  const addGoogle = async (): Promise<'leaving'> => {
    window.location.assign(await startGoogle({ returnTo: ROUTES.ACCOUNT, add: true }));
    return 'leaving';
  };

  return (
    <div className="space-y-4">
      <Refusal code={error} />
      <div className="flex flex-wrap gap-2">
        {methods.passkey && supportsPasskeys() ? (
          <AddPasskeyDialog defaultName={here ? browserName(here) : ''} onAdded={onAdded} />
        ) : null}
        {methods.google ? (
          <Button
            variant="outline"
            disabled={!!pending}
            onClick={() => void attempt('google', addGoogle)}
          >
            {pending ? <Spinner /> : <GoogleMark />}
            {t('Add Google')}
          </Button>
        ) : null}
        {methods.email ? <AddEmailDialog /> : null}
      </div>
    </div>
  );
}

function AddPasskeyDialog({
  defaultName,
  onAdded,
}: {
  defaultName: string;
  onAdded: () => void;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const { pending, error, attempt } = useAuthAttempt();

  const add = (name: string): void =>
    void attempt('passkey', async () => {
      await addPasskey(name);
      setOpen(false);
      onAdded();
      toast.success(t('You can now sign in with this passkey'));
    });

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        setOpen(next);
        if (next) {
          void loadPasskeys();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <KeyRound />
          {t('Add a passkey')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Add a passkey')}</DialogTitle>
          <DialogDescription>
            {t(
              'A passkey signs you in with your fingerprint, your face or the screen lock of your device. Your browser asks for it next.',
            )}
          </DialogDescription>
        </DialogHeader>
        <Refusal code={error} />
        <PasskeyNameForm
          name={defaultName}
          submitLabel={t('Continue')}
          pending={!!pending}
          onSubmit={add}
        />
      </DialogContent>
    </Dialog>
  );
}

function AddEmailDialog(): ReactElement {
  const [open, setOpen] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const { pending, error, attempt } = useAuthAttempt();

  const send = (email: string): void =>
    void attempt('email', async () => {
      await sendSignInLink({ email, returnTo: ROUTES.ACCOUNT, add: true });
      setSentTo(email);
    });

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        setOpen(next);
        setSentTo(null);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <Mail />
          {t('Add an email address')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{sentTo ? t('Check your email') : t('Add an email address')}</DialogTitle>
          <DialogDescription>
            {sentTo
              ? t('We sent a link to {email}. Open it in this browser to add the address.', {
                  email: sentTo,
                })
              : t('Links sent to this address will open your account.')}
          </DialogDescription>
        </DialogHeader>
        {sentTo ? null : (
          <>
            <Refusal code={error} />
            <EmailForm submitLabel={t('Send the link')} pending={!!pending} onSubmit={send} />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
