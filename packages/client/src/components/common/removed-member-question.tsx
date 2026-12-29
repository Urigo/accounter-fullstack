import type { ReactElement } from 'react';
import { t } from '../../i18n/index.js';
import { Button } from '../ui/button.js';
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog.js';

/**
 * Asks an owner whose address it is that they invite, when somebody who was removed from the
 * business still signs in with it. Takes the place of the form in the dialog.
 */
export function RemovedMemberQuestion({
  email,
  inviting,
  onInvite,
  onBack,
}: {
  email: string;
  inviting: boolean;
  onInvite: () => void;
  onBack: () => void;
}): ReactElement {
  return (
    <>
      <DialogHeader>
        <DialogTitle className="break-words">
          {t('Is {email} still the same person?', { email })}
        </DialogTitle>
        <DialogDescription>
          {t(
            'Someone who was removed from this business still signs in with this address. If somebody else has it now, invite them with a different address: the earlier person could accept this invitation too.',
          )}
        </DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onBack}>
          {t('Back')}
        </Button>
        <Button type="button" disabled={inviting} onClick={onInvite}>
          {t('Yes, invite them')}
        </Button>
      </DialogFooter>
    </>
  );
}
