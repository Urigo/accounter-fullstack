import { useState, type FormEvent, type ReactElement } from 'react';
import { MailPlus, Plus } from 'lucide-react';
import {
  useAddExpenseEmployee,
  useSetExpenseManager,
} from '../../../hooks/use-expense-settings.js';
import { useGetBusinesses } from '../../../hooks/use-get-businesses.js';
import { t } from '../../../i18n/index.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { Badge } from '../../ui/badge.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.js';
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
import { Spinner } from '../../ui/spinner.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs.js';
import { InviteEmployeeDialog } from './invite-employee-dialog.js';

export type Person = {
  readonly id: string;
  readonly name: string;
  readonly email: string | null | undefined;
  readonly hasLogin: boolean;
  readonly invitationPending: boolean;
  readonly managerId: string | null | undefined;
};

/** Whose expenses are paid back, who approves them first, and who enters their own. */
export function PeopleCard({
  people,
  isOwner,
  onChange,
}: {
  people: readonly Person[];
  /** Only the owner invites people to the business */
  isOwner: boolean;
  onChange: () => void;
}): ReactElement {
  const [adding, setAdding] = useState(false);
  const [invited, setInvited] = useState<Person | null>(null);
  const { fetching: savingManager, setExpenseManager } = useSetExpenseManager();

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <CardTitle>{t('People')}</CardTitle>
            <CardDescription>
              {t(
                'Employees who sign in enter their own expenses and see only those. For anyone else, you enter them.',
              )}
            </CardDescription>
          </div>
          <Button variant="outline" onClick={() => setAdding(true)}>
            <Plus className="size-4" />
            {t('Add a person')}
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Name')}</TableHead>
              <TableHead>{t('Email')}</TableHead>
              <TableHead>{t('Approves first')}</TableHead>
              <TableHead>{t('Access')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {people.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="py-8 text-center text-gray-500">
                  {t('Nobody yet')}
                </TableCell>
              </TableRow>
            ) : (
              people.map(person => (
                <TableRow key={person.id}>
                  <TableCell className="font-medium">{person.name}</TableCell>
                  <TableCell>
                    <bdi>{person.email ?? '–'}</bdi>
                  </TableCell>
                  <TableCell>
                    <div className="w-52">
                      <ComboBox
                        data={people
                          .filter(({ id }) => id !== person.id)
                          .map(({ id, name }) => ({ value: id, label: name }))}
                        value={person.managerId ?? null}
                        onChange={managerId =>
                          void setExpenseManager({ employeeId: person.id, managerId }).then(
                            saved => saved && onChange(),
                          )
                        }
                        disabled={savingManager}
                        placeholder={t('Nobody')}
                        clearable
                        clearLabel={t('Nobody')}
                        triggerProps={{
                          'aria-label': t('Who approves the expenses of {name} first', {
                            name: person.name,
                          }),
                        }}
                      />
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-2">
                      {person.hasLogin ? (
                        <Badge
                          variant="outline"
                          className="border-transparent bg-green-100 text-green-900"
                        >
                          {t('Signs in')}
                        </Badge>
                      ) : person.invitationPending ? (
                        <Badge variant="outline">{t('Invited')}</Badge>
                      ) : (
                        !isOwner && <span className="text-hc-fg-2">{t('No access')}</span>
                      )}
                      {isOwner && !person.hasLogin && (
                        <Button variant="outline" size="sm" onClick={() => setInvited(person)}>
                          <MailPlus className="size-4" />
                          {person.invitationPending ? t('Invite again') : t('Invite')}
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
      {adding && <AddPersonDialog onClose={() => setAdding(false)} onAdded={onChange} />}
      {invited && (
        <InviteEmployeeDialog
          person={invited}
          onClose={() => setInvited(null)}
          onInvited={onChange}
        />
      )}
    </Card>
  );
}

function AddPersonDialog({
  onClose,
  onAdded,
}: {
  onClose: () => void;
  onAdded: () => void;
}): ReactElement {
  const [isKnown, setIsKnown] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [businessId, setBusinessId] = useState<string | null>(null);
  const { selectableBusinesses } = useGetBusinesses();
  const { fetching, addExpenseEmployee } = useAddExpenseEmployee();
  const canSave = isKnown ? !!businessId : !!name.trim();

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const added = await addExpenseEmployee(
      isKnown ? { businessId } : { name: name.trim(), email: email.trim() || null },
    );
    if (added) {
      onAdded();
      onClose();
    }
  }

  return (
    <Dialog open onOpenChange={open => !open && onClose()}>
      <DialogContent>
        <form onSubmit={event => void submit(event)} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t('Add a person')}</DialogTitle>
            <DialogDescription>
              {t('Workers of the payroll and employees linked to NetSuite are already here.')}
            </DialogDescription>
          </DialogHeader>
          <Tabs
            value={isKnown ? 'known' : 'new'}
            onValueChange={value => setIsKnown(value === 'known')}
          >
            <TabsList className="w-full">
              <TabsTrigger value="new">{t('Someone new')}</TabsTrigger>
              <TabsTrigger value="known">{t('A business in Accounter')}</TabsTrigger>
            </TabsList>
          </Tabs>
          {isKnown ? (
            <ComboBox
              label={t('Business')}
              data={selectableBusinesses}
              value={businessId}
              onChange={setBusinessId}
              placeholder={t('Choose')}
            />
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="person-name">{t('Full name')}</Label>
                <Input
                  id="person-name"
                  value={name}
                  onChange={event => setName(event.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="person-email">{t('Email (optional)')}</Label>
                <Input
                  id="person-email"
                  type="email"
                  dir="ltr"
                  value={email}
                  onChange={event => setEmail(event.target.value)}
                />
              </div>
            </>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('Cancel')}
            </Button>
            <Button type="submit" disabled={!canSave || fetching}>
              {fetching && <Spinner />}
              {t('Add')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
