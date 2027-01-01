import { useState, type ReactElement } from 'react';
import { Check, Copy } from 'lucide-react';
import { writeToClipboard } from '../../../helpers/clipboard.js';
import { useCreateRecoveryCodes } from '../../../hooks/use-create-recovery-codes.js';
import { t } from '../../../i18n/index.js';
import { Button } from '../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../ui/dialog.js';
import { Spinner } from '../../ui/spinner.js';
import { Refusal } from './account-card.js';

/** Shows recovery codes the one time they can be seen, in a dialog. */
export function RecoveryCodes({
  codes,
  onKept,
}: {
  codes: readonly string[];
  onKept: () => void;
}): ReactElement {
  const [isCopied, setIsCopied] = useState(false);

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('Keep your recovery codes')}</DialogTitle>
        <DialogDescription>
          {t(
            'Each one signs you in once when you do not have the app. Keep them somewhere safe, and not only on your phone: they are not shown again.',
          )}
        </DialogDescription>
      </DialogHeader>
      <ul
        dir="ltr"
        aria-label={t('Recovery codes')}
        className="grid gap-2 rounded-md border bg-muted p-4 text-center font-mono text-sm sm:grid-cols-2"
      >
        {codes.map(code => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <DialogFooter>
        <Button
          variant="outline"
          onClick={async () => setIsCopied(await writeToClipboard(codes.join('\n')))}
        >
          {isCopied ? <Check className="size-4" /> : <Copy className="size-4" />}
          {isCopied ? t('Copied') : t('Copy')}
        </Button>
        <Button onClick={onKept}>{t('I kept them')}</Button>
      </DialogFooter>
    </>
  );
}

/** Replaces the recovery codes, once the person has confirmed it. */
export function NewRecoveryCodesDialog(): ReactElement {
  const [open, setOpen] = useState(false);
  const [codes, setCodes] = useState<readonly string[] | null>(null);
  const [refusal, setRefusal] = useState<'REAUTH_REQUIRED' | null>(null);
  const { createRecoveryCodes, fetching } = useCreateRecoveryCodes();

  const create = async (): Promise<void> => {
    setRefusal(null);
    const created = await createRecoveryCodes();
    if (created === 'REAUTH_REQUIRED') {
      setRefusal(created);
    } else if (created) {
      setCodes(created);
    }
  };

  // A click beside the dialog must not take the codes away before they were kept.
  const keepCodes = (event: Event): void => {
    if (codes) {
      event.preventDefault();
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        // The codes are on their way, and nobody could see them later.
        if (fetching) {
          return;
        }
        setOpen(next);
        setCodes(null);
        setRefusal(null);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          {t('New codes')}
        </Button>
      </DialogTrigger>
      <DialogContent onPointerDownOutside={keepCodes} onEscapeKeyDown={keepCodes}>
        {codes ? (
          <RecoveryCodes codes={codes} onKept={() => setOpen(false)} />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t('Make new recovery codes?')}</DialogTitle>
              <DialogDescription>{t('The ones you have now stop working.')}</DialogDescription>
            </DialogHeader>
            <Refusal code={refusal} />
            <DialogFooter>
              <Button disabled={fetching} onClick={() => void create()}>
                {fetching ? <Spinner /> : null}
                {t('Make new codes')}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
