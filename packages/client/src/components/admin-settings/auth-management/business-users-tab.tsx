import { useCallback, useState, type ReactElement } from 'react';
import { Trash2, UserCog } from 'lucide-react';
import { graphql } from 'react-relay';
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { PERSON_ROLES, roleLabel } from '../../../helpers/role-labels.js';
import { useChangeBusinessUserRole } from '../../../hooks/use-change-business-user-role.js';
import { useRemoveBusinessUser } from '../../../hooks/use-remove-business-user.js';
import { useSessionViewer } from '../../../hooks/use-viewer.js';
import { t } from '../../../i18n/index.js';
import type { BusinessUsersTabQuery } from '../../../relay/__generated__/BusinessUsersTabQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { ConfirmationModal } from '../../common/index.js';

const businessUsersQuery = graphql`
  query BusinessUsersTabQuery {
    listBusinessUsers {
      id
      email
      name
      roleId
    }
  }
`;

type BusinessUserRow = BusinessUsersTabQuery['response']['listBusinessUsers'][number];

const nameOf = ({ name, email }: BusinessUserRow): string =>
  name?.trim() ? `${name.trim()} (${email})` : email;

export function BusinessUsersTab(): ReactElement {
  const [{ data, error }, refetch] = useSectionQuery<BusinessUsersTabQuery>(businessUsersQuery, {});
  const { removeBusinessUser, fetching: removing } = useRemoveBusinessUser();
  const { viewer } = useSessionViewer();

  const handleRemove = useCallback(
    async (userId: string) => {
      const result = await removeBusinessUser(userId);
      // Refetch on success and on a `false` result alike: `false` means the user
      // is no longer a member server-side, so the stale row should be dropped.
      // `undefined` is a thrown error, where we leave the list untouched.
      if (result !== undefined) {
        void refetch();
      }
    },
    [removeBusinessUser, refetch],
  );

  const isLoading = !data;
  const users = data?.listBusinessUsers ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-medium">{t('Users')}</h2>
        <p className="text-sm text-muted-foreground">{t('People with access to this business.')}</p>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>{t('Failed to load users')}</AlertTitle>
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      ) : isLoading ? (
        <BusinessUsersTableSkeleton />
      ) : users.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted-foreground">{t('No users found.')}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Name')}</TableHead>
              <TableHead>{t('Email')}</TableHead>
              <TableHead>{t('Role')}</TableHead>
              <TableHead className="text-end">{t('Actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map(user => (
              <TableRow key={user.id}>
                <TableCell className="font-medium">
                  {user.name?.trim() || <span className="text-muted-foreground">—</span>}
                </TableCell>
                <TableCell>{user.email || '—'}</TableCell>
                <TableCell>
                  <Badge variant="secondary">{roleLabel(user.roleId)}</Badge>
                </TableCell>
                <TableCell>
                  <div className="flex justify-end gap-2">
                    {/* The server lets nobody change their own role. */}
                    {user.email === viewer?.email ? null : <ChangeRoleDialog user={user} />}
                    <ConfirmationModal
                      onConfirm={() => handleRemove(user.id)}
                      title={t(
                        'Remove {user} from this business? They will lose access immediately.',
                        { user: nameOf(user) },
                      )}
                    >
                      <Button variant="destructive" size="sm" disabled={removing}>
                        <Trash2 className="size-4" />
                        {t('Remove User')}
                      </Button>
                    </ConfirmationModal>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

function ChangeRoleDialog({ user }: { user: BusinessUserRow }): ReactElement {
  const [open, setOpen] = useState(false);
  const [roleId, setRoleId] = useState(user.roleId);
  const { changeBusinessUserRole, fetching } = useChangeBusinessUserRole();

  const save = async (): Promise<void> => {
    if (await changeBusinessUserRole({ userId: user.id, roleId })) {
      setOpen(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        setOpen(next);
        setRoleId(user.roleId);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <UserCog className="size-4" />
          {t('Change role')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('Change the role of {user}', { user: nameOf(user) })}</DialogTitle>
          <DialogDescription>
            {t('It decides what they can see and do in this business, from now on.')}
          </DialogDescription>
        </DialogHeader>
        <Select value={roleId} onValueChange={setRoleId}>
          <SelectTrigger className="w-full" aria-label={t('Role')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PERSON_ROLES.map(role => (
              <SelectItem key={role} value={role}>
                {roleLabel(role)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <DialogFooter>
          <Button disabled={fetching || roleId === user.roleId} onClick={() => void save()}>
            {t('Save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BusinessUsersTableSkeleton(): ReactElement {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('Name')}</TableHead>
          <TableHead>{t('Email')}</TableHead>
          <TableHead>{t('Role')}</TableHead>
          <TableHead className="text-end">{t('Actions')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {Array.from({ length: 4 }).map((_, index) => (
          <TableRow key={index}>
            <TableCell>
              <Skeleton className="h-4 w-32" />
            </TableCell>
            <TableCell>
              <Skeleton className="h-4 w-48" />
            </TableCell>
            <TableCell>
              <Skeleton className="h-6 w-24" />
            </TableCell>
            <TableCell className="text-end">
              <Skeleton className="ms-auto h-8 w-28" />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
