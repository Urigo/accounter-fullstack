import { useCallback, useState, type ReactElement } from 'react';
import { Loader2, Trash2, UserPlus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { graphql } from 'react-relay';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { InvitationLink } from '@/components/common/invitation-link.js';
import { RemovedMemberQuestion } from '@/components/common/removed-member-question.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Badge } from '@/components/ui/badge.js';
import { Button } from '@/components/ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog.js';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form.js';
import { Input } from '@/components/ui/input.js';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { PERSON_ROLES, roleLabel } from '../../../helpers/role-labels.js';
import { useCreateInvitation } from '../../../hooks/use-create-invitation.js';
import { useRevokeInvitation } from '../../../hooks/use-revoke-invitation.js';
import { numericDateLocale, t, tc } from '../../../i18n/index.js';
import type { InvitationsTabQuery } from '../../../relay/__generated__/InvitationsTabQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { ConfirmationModal } from '../../common/index.js';
import { AccounterBarSpinner } from '../../ui/accounter-spinner.js';

const invitationsQuery = graphql`
  query InvitationsTabQuery {
    listInvitations {
      id
      email
      roleId
      emailSentAt
      expiresAt
    }
  }
`;

const formSchema = z.object({
  email: z.email(t('Please enter a valid email address')),
  roleId: z.enum(PERSON_ROLES),
});

type FormValues = z.infer<typeof formSchema>;

export function InvitationsTab(): ReactElement {
  const [{ data, error }, refetch] = useSectionQuery<InvitationsTabQuery>(invitationsQuery, {});
  const { revokeInvitation, fetching: revoking } = useRevokeInvitation();

  const handleRevoke = useCallback(
    async (id: string) => {
      const result = await revokeInvitation(id);
      // Refetch on success and on a `false` result alike: a `false` means the
      // invitation is no longer pending server-side (already revoked / not
      // found), so the stale row should be dropped. `undefined` is a thrown
      // error, where we leave the list untouched.
      if (result !== undefined) {
        void refetch();
      }
    },
    [revokeInvitation, refetch],
  );

  const isLoading = !data;
  const invitations = data?.listInvitations ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-medium">{t('Invitations')}</h2>
          <p className="text-sm text-muted-foreground">
            {t('Pending invitations to join this business.')}
          </p>
        </div>
        <InviteUserDialog onInvited={refetch} />
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>{t('Failed to load invitations')}</AlertTitle>
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      ) : isLoading ? (
        <div className="flex justify-center p-8">
          <AccounterBarSpinner />
        </div>
      ) : invitations.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">
          {t('No pending invitations.')}
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Email')}</TableHead>
              <TableHead>{t('Role')}</TableHead>
              <TableHead>{t('Expires')}</TableHead>
              <TableHead className="text-end">{t('Actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invitations.map(invitation => (
              <TableRow key={invitation.id}>
                <TableCell className="font-medium">
                  {invitation.email}
                  <p className="text-xs font-normal text-muted-foreground">
                    {invitation.emailSentAt
                      ? t('Emailed {date}', {
                          date: new Date(invitation.emailSentAt).toLocaleDateString(
                            numericDateLocale,
                          ),
                        })
                      : t('Not emailed')}
                  </p>
                </TableCell>
                <TableCell>
                  <Badge variant="secondary">{roleLabel(invitation.roleId)}</Badge>
                </TableCell>
                <TableCell>
                  {new Date(invitation.expiresAt).toLocaleDateString(numericDateLocale)}
                </TableCell>
                <TableCell className="text-end">
                  <ConfirmationModal
                    onConfirm={() => handleRevoke(invitation.id)}
                    title={t(
                      'Revoke the invitation for "{email}"? They will no longer be able to accept it.',
                      { email: invitation.email },
                    )}
                  >
                    <Button variant="destructive" size="sm" disabled={revoking}>
                      <Trash2 className="size-4" />
                      {tc('access', 'Revoke')}
                    </Button>
                  </ConfirmationModal>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

function InviteUserDialog({ onInvited }: { onInvited: () => Promise<void> }): ReactElement {
  const [open, setOpen] = useState(false);
  // the invitation just created, whose link is shown once
  const [created, setCreated] = useState<{
    token: string;
    email: string;
    isEmailed: boolean;
  } | null>(null);
  // who it was that they wanted to invite, while we ask whether that is still the same person
  const [questioned, setQuestioned] = useState<FormValues | null>(null);
  const { createInvitation, fetching } = useCreateInvitation();

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { email: '', roleId: 'employee' },
  });

  const invite = useCallback(
    async (values: FormValues, inviteRemovedMember = false) => {
      const result = await createInvitation({ ...values, inviteRemovedMember });
      if (result === 'REMOVED_MEMBER') {
        setQuestioned(values);
      } else if (result) {
        void onInvited();
        setCreated({ token: result.token, email: result.email, isEmailed: result.emailSent });
        setQuestioned(null);
        form.reset();
      }
    },
    [createInvitation, onInvited, form],
  );

  const handleOpenChange = useCallback(
    (next: boolean) => {
      setOpen(next);
      if (!next) {
        form.reset();
        setCreated(null);
        setQuestioned(null);
      }
    },
    [form],
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button>
          <UserPlus className="size-4" />
          {t('Invite User')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        {created ? (
          <>
            <DialogHeader>
              <DialogTitle>
                {created.isEmailed ? t('Invitation sent') : t('Send this invitation link')}
              </DialogTitle>
              <DialogDescription>{t('The invitation was created.')}</DialogDescription>
            </DialogHeader>
            <InvitationLink {...created} />
            <DialogFooter>
              <Button type="button" onClick={() => handleOpenChange(false)}>
                {tc('button', 'Done')}
              </Button>
            </DialogFooter>
          </>
        ) : questioned ? (
          <RemovedMemberQuestion
            email={questioned.email}
            inviting={fetching}
            onInvite={() => void invite(questioned, true)}
            onBack={() => setQuestioned(null)}
          />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t('Invite User')}</DialogTitle>
              <DialogDescription>
                {t(
                  'They get an email with a link to join this business with the selected role. You can also copy the link and send it yourself.',
                )}
              </DialogDescription>
            </DialogHeader>
            <Form {...form}>
              <form
                onSubmit={form.handleSubmit(values => invite(values))}
                className="flex flex-col gap-4"
              >
                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Email')}</FormLabel>
                      <FormControl>
                        <Input type="email" placeholder="user@example.com" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="roleId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Role')}</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder={t('Select a role')} />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {PERSON_ROLES.map(role => (
                            <SelectItem key={role} value={role}>
                              {roleLabel(role)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <DialogFooter>
                  <Button type="submit" disabled={fetching}>
                    {fetching && <Loader2 className="size-4 animate-spin" />}
                    {t('Create Invitation')}
                  </Button>
                </DialogFooter>
              </form>
            </Form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
