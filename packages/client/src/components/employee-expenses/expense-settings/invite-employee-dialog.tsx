import { useState, type ReactElement } from 'react';
import { useInviteExpenseEmployee } from '../../../hooks/use-expense-settings.js';
import { t, tc } from '../../../i18n/index.js';
import { InvitationLink } from '../../common/invitation-link.js';
import { RemovedMemberQuestion } from '../../common/removed-member-question.js';
import { Button } from '../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';

/** Gives an employee a way in, to their own expenses only. Mounted is open. */
export function InviteEmployeeDialog({
  person,
  onClose,
  onInvited,
}: {
  person: { readonly id: string; readonly name: string; readonly email: string | null | undefined };
  onClose: () => void;
  onInvited: () => void;
}): ReactElement {
  const [email, setEmail] = useState(person.email ?? '');
  // the invitation just created, whose link is shown once: the server keeps only its hash
  const [invitation, setInvitation] = useState<{
    token: string;
    email: string;
    isEmailed: boolean;
  } | null>(null);
  // somebody who was removed signs in with the address, and we ask whether this is the same person
  const [isQuestioned, setIsQuestioned] = useState(false);
  const { fetching, inviteExpenseEmployee } = useInviteExpenseEmployee();

  async function invite(inviteRemovedMember = false): Promise<void> {
    const outcome = await inviteExpenseEmployee({
      employeeId: person.id,
      email: email.trim(),
      inviteRemovedMember,
    });
    if (!outcome) {
      return;
    }
    if (outcome.kind === 'removed-member') {
      setIsQuestioned(true);
      return;
    }
    onInvited();
    if (outcome.kind === 'invitation') {
      setInvitation(outcome);
    } else {
      onClose();
    }
  }

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent>
        {invitation ? (
          <div className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>
                {invitation.isEmailed
                  ? t('{name} was invited', { name: person.name })
                  : t('Send {name} this link', { name: person.name })}
              </DialogTitle>
              <DialogDescription>{t('The invitation was created.')}</DialogDescription>
            </DialogHeader>
            <InvitationLink {...invitation} />
            <DialogFooter>
              <Button type="button" onClick={onClose}>
                {tc('button', 'Done')}
              </Button>
            </DialogFooter>
          </div>
        ) : isQuestioned ? (
          <RemovedMemberQuestion
            email={email.trim()}
            inviting={fetching}
            onInvite={() => void invite(true)}
            onBack={() => setIsQuestioned(false)}
          />
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={event => {
              event.preventDefault();
              void invite();
            }}
          >
            <DialogHeader>
              <DialogTitle>
                {t('Invite {name} to send in expenses', { name: person.name })}
              </DialogTitle>
              <DialogDescription>
                {t(
                  'They sign in, photograph their receipts and see their own expenses and payslips, and nothing else of the business. They get an email with a link, which you can also copy and send yourself.',
                )}
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="invite-expense-email">{t('Email')}</Label>
              <Input
                id="invite-expense-email"
                type="email"
                dir="ltr"
                value={email}
                onChange={event => setEmail(event.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                {t('Cancel')}
              </Button>
              <Button type="submit" disabled={fetching || !email.trim()}>
                {t('Create invitation')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
