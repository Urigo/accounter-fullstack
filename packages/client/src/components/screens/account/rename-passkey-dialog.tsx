import { useState, type ReactElement } from 'react';
import { useRenamePasskey } from '../../../hooks/use-rename-passkey.js';
import { t } from '../../../i18n/index.js';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../ui/dialog.js';
import { PasskeyNameForm } from './passkey-name-form.js';

export function RenamePasskeyDialog({
  id,
  name,
  children,
}: {
  id: string;
  name: string;
  /** The button that opens it. */
  children: ReactElement;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const { renamePasskey, fetching } = useRenamePasskey();

  const rename = async (newName: string): Promise<void> => {
    if (await renamePasskey({ id, name: newName })) {
      setOpen(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Rename the passkey')}</DialogTitle>
        </DialogHeader>
        <PasskeyNameForm
          name={name}
          submitLabel={t('Save')}
          pending={fetching}
          onSubmit={newName => void rename(newName)}
        />
      </DialogContent>
    </Dialog>
  );
}
