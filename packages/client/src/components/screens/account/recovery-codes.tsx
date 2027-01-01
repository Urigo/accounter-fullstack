import { useState, type ReactElement } from 'react';
import { useCreateRecoveryCodes } from '../../../hooks/use-create-recovery-codes.js';
import { t } from '../../../i18n/index.js';
import {
  CopyRecoveryCodes,
  KEEP_RECOVERY_CODES,
  RecoveryCodeList,
} from '../../sign-in/recovery-code-list.js';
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
  return (
    <>
      <DialogHeader>
        <DialogTitle>{KEEP_RECOVERY_CODES.title}</DialogTitle>
        <DialogDescription>{KEEP_RECOVERY_CODES.description}</DialogDescription>
      </DialogHeader>
      <RecoveryCodeList codes={codes} className="sm:grid-cols-2" />
      <DialogFooter>
        <CopyRecoveryCodes codes={codes} />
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
