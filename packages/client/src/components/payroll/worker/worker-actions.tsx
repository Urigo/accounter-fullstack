import { useState, type ReactElement } from 'react';
import { ChevronDown, FileDown, MailPlus, ShieldCheck } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import {
  PayrollFormKind,
  PayslipConsentMethod,
  WorkerEmploymentType,
} from '../../../gql/schema-types.js';
import {
  useInviteEmployee,
  useRecordPayslipConsent,
} from '../../../hooks/use-payroll-worker-mutations.js';
import { useWorkerTaxForms } from '../../../hooks/use-worker-tax-forms.js';
import { t, tc } from '../../../i18n/index.js';
import type { WorkerActions_worker$key } from '../../../relay/__generated__/WorkerActions_worker.graphql.js';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../ui/dropdown-menu.js';
import { Input } from '../../ui/input.js';
import { Label } from '../../ui/label.js';
import { PartialForm106Note } from '../partial-form-106-note.js';
import { WarningList } from '../warning-list.js';

const workerFragment = graphql`
  fragment WorkerActions_worker on Worker {
    id
    name
    employmentType
    email
    hasLogin
    invitationPending
    payslipConsent {
      consentedAt
    }
  }
`;

const CONSENT_METHOD_LABELS: Record<PayslipConsentMethod, string> = {
  [PayslipConsentMethod.SelfService]: t('In self-service'),
  [PayslipConsentMethod.SignedForm]: t('Signed form'),
  [PayslipConsentMethod.Email]: t('By email'),
  [PayslipConsentMethod.Other]: t('Other'),
};

type Props = {
  worker: WorkerActions_worker$key;
  isOwner: boolean;
  onChange: () => void;
};

/** Self-service invitation, payslip consent and the worker's forms. */
export function WorkerActions({
  worker: workerKey,
  isOwner,
  onChange,
}: Props): ReactElement | null {
  const worker = useFragment(workerFragment, workerKey);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [email, setEmail] = useState(worker.email ?? '');
  // the invitation just created, whose link is shown once: the server keeps only its hash
  const [invitation, setInvitation] = useState<{
    token: string;
    email: string;
    isEmailed: boolean;
  } | null>(null);
  // somebody who was removed signs in with the address, and we ask whether this is the same person
  const [isQuestioned, setIsQuestioned] = useState(false);
  const [formYear, setFormYear] = useState(new Date().getFullYear());
  const { fetching: inviting, execute: invite } = useInviteEmployee();
  const { fetching: recording, execute: recordConsent } = useRecordPayslipConsent();
  const { downloading, warnings, downloadTaxForm } = useWorkerTaxForms({
    workerId: worker.id,
    year: formYear,
  });

  if (worker.employmentType !== WorkerEmploymentType.IsraeliEmployee) {
    return null;
  }

  const inviteToSelfService = async (inviteRemovedMember = false): Promise<void> => {
    const outcome = await invite({
      workerId: worker.id,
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
    onChange();
    if (outcome.kind === 'invitation') {
      setInvitation(outcome);
    } else {
      setInviteOpen(false);
    }
  };

  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      {isOwner && !worker.hasLogin && (
        <Button
          variant="outline"
          onClick={() => {
            setEmail(worker.email ?? '');
            setInvitation(null);
            setIsQuestioned(false);
            setInviteOpen(true);
          }}
        >
          <MailPlus className="size-4" />
          {worker.invitationPending ? t('Invite again') : t('Invite to self-service')}
        </Button>
      )}

      {isOwner && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" disabled={recording}>
              <ShieldCheck className="size-4" />
              {worker.payslipConsent ? t('Payslip consent ✓') : t('Record payslip consent')}
              <ChevronDown className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>{t('Consent to digital payslips given by')}</DropdownMenuLabel>
            {Object.values(PayslipConsentMethod)
              .filter(method => method !== PayslipConsentMethod.SelfService)
              .map(method => (
                <DropdownMenuItem
                  key={method}
                  onSelect={async () => {
                    if (await recordConsent({ workerId: worker.id, method })) {
                      onChange();
                    }
                  }}
                >
                  {CONSENT_METHOD_LABELS[method]}
                </DropdownMenuItem>
              ))}
            {worker.payslipConsent && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-red-700"
                  onSelect={async () => {
                    if (await recordConsent({ workerId: worker.id, method: null })) {
                      onChange();
                    }
                  }}
                >
                  {t('Clear consent (withdrawn)')}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" disabled={downloading}>
            <FileDown className="size-4" />
            {t('Forms')}
            <ChevronDown className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <div className="flex items-center gap-2 px-2 py-1.5">
            <Label htmlFor="worker-form-year" className="text-xs">
              {t('Tax year')}
            </Label>
            <Input
              id="worker-form-year"
              type="number"
              className="h-7 w-24"
              value={formYear}
              onChange={event => setFormYear(Number(event.target.value))}
              onKeyDown={event => event.stopPropagation()}
            />
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => downloadTaxForm(PayrollFormKind.Form_101)}>
            {t('Form 101 (pre-filled draft)')}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="flex-col items-start gap-0.5"
            onSelect={() => downloadTaxForm(PayrollFormKind.Form_106)}
          >
            {t('Form 106 (annual statement)')}
            <PartialForm106Note year={formYear} />
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent>
          {invitation ? (
            <div className="flex flex-col gap-4">
              <DialogHeader>
                <DialogTitle>
                  {invitation.isEmailed
                    ? t('{name} was invited', { name: worker.name })
                    : t('Send {name} this link', { name: worker.name })}
                </DialogTitle>
                <DialogDescription>{t('The invitation was created.')}</DialogDescription>
              </DialogHeader>
              <InvitationLink {...invitation} />
              <DialogFooter>
                <Button type="button" onClick={() => setInviteOpen(false)}>
                  {tc('button', 'Done')}
                </Button>
              </DialogFooter>
            </div>
          ) : isQuestioned ? (
            <RemovedMemberQuestion
              email={email.trim()}
              inviting={inviting}
              onInvite={() => void inviteToSelfService(true)}
              onBack={() => setIsQuestioned(false)}
            />
          ) : (
            <form
              className="flex flex-col gap-4"
              onSubmit={event => {
                event.preventDefault();
                void inviteToSelfService();
              }}
            >
              <DialogHeader>
                <DialogTitle>
                  {t('Invite {name} to self-service', { name: worker.name })}
                </DialogTitle>
                <DialogDescription>
                  {t(
                    'They will sign in with the employee role and see only their own payslips, forms and month inputs. They get an email with a link, which you can also copy and send yourself; if this email already signs in to this business, the worker is linked to that login instead.',
                  )}
                </DialogDescription>
              </DialogHeader>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="invite-email">{t('Email')}</Label>
                <Input
                  id="invite-email"
                  type="email"
                  value={email}
                  onChange={event => setEmail(event.target.value)}
                  required
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setInviteOpen(false)}>
                  {t('Cancel')}
                </Button>
                <Button type="submit" disabled={inviting || !email.trim()}>
                  {t('Create invitation')}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );

  return (
    <div className="flex flex-col items-end gap-2">
      {actions}
      <WarningList data-testid="form-warnings" className="max-w-md" warnings={warnings} />
    </div>
  );
}
