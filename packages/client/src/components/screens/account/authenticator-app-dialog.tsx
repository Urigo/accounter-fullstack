import { useState, type ReactElement } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { useAuthAttempt } from '../../../hooks/use-auth-attempt.js';
import { t } from '../../../i18n/index.js';
import {
  addAuthenticatorApp,
  startAuthenticatorApp,
  type NewAuthenticatorApp,
} from '../../../lib/auth-api.js';
import { CopyField } from '../../common/copy-field.js';
import { CodeForm } from '../../sign-in/code-form.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';
import { Button } from '../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../ui/dialog.js';
import { Refusal } from './account-card.js';
import { RecoveryCodes } from './recovery-codes.js';

/** Sets up an authenticator app, in place of the one there was, and hands out recovery codes. */
export function AuthenticatorAppDialog({
  children,
  onAdded,
}: {
  /** The button that opens it. */
  children: ReactElement;
  onAdded: () => void;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const [app, setApp] = useState<NewAuthenticatorApp | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<readonly string[] | null>(null);
  // Even without an answer, the app may have been added.
  const [isSent, setIsSent] = useState(false);
  const { pending, error, attempt } = useAuthAttempt();

  const openOrClose = (next: boolean): void => {
    // The answer has the recovery codes, and nobody could see them later.
    if (pending === 'add') {
      return;
    }
    setOpen(next);
    setApp(null);
    setRecoveryCodes(null);
    setIsSent(false);
    if (next) {
      void attempt('start', async () => setApp(await startAuthenticatorApp()));
    } else if (isSent) {
      // Not before: the card then looks different, and would take the dialog with the codes away.
      onAdded();
    }
  };

  const add = async (token: string, code: string): Promise<void> => {
    setIsSent(true);
    await attempt('add', async () => setRecoveryCodes(await addAuthenticatorApp({ token, code })));
  };

  // A click beside the dialog must not take the codes away before they were kept.
  const keepCodes = (event: Event): void => {
    if (recoveryCodes) {
      event.preventDefault();
    }
  };

  return (
    <Dialog open={open} onOpenChange={openOrClose}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent onPointerDownOutside={keepCodes} onEscapeKeyDown={keepCodes}>
        {recoveryCodes ? (
          <RecoveryCodes codes={recoveryCodes} onKept={() => openOrClose(false)} />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t('Set up an authenticator app')}</DialogTitle>
              <DialogDescription>
                {t(
                  'Scan the QR code with an app such as Google Authenticator, then enter the code it shows.',
                )}{' '}
                {t('You will be signed out everywhere else.')}
              </DialogDescription>
            </DialogHeader>
            {app ? <AppDetails app={app} /> : null}
            {/* Beside the field: on a phone, the top of the dialog is out of sight there. */}
            <Refusal code={error} />
            {app ? (
              <CodeForm
                submitLabel={t('Turn on')}
                pending={!!pending}
                onSubmit={code => add(app.token, code)}
              />
            ) : error ? null : (
              <div className="flex justify-center p-8">
                <AccounterBarSpinner />
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The same thing in three ways: to scan, to open on the phone itself, and to type in. */
function AppDetails({ app }: { app: NewAuthenticatorApp }): ReactElement {
  return (
    <div className="space-y-4">
      {/* White around it in the dark theme too, or no camera finds its edge. */}
      <QRCodeSVG
        value={app.address}
        title={t('QR code for your authenticator app')}
        size={192}
        marginSize={4}
        className="mx-auto rounded-md"
      />
      <Button variant="link" className="w-full sm:hidden" asChild>
        <a href={app.address}>{t('Open in the app on this phone')}</a>
      </Button>
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">
          {t('Cannot scan it? Type this key into the app:')}
        </p>
        <CopyField value={app.secret} label={t('Key for the app')} />
      </div>
    </div>
  );
}
