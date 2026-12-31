import { useState, type ReactElement } from 'react';
import {
  useImportNetSuiteEmployees,
  useLinkNetSuiteEmployee,
} from '../../../hooks/use-netsuite-settings.js';
import { t } from '../../../i18n/index.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.js';
import { Checkbox } from '../../ui/checkbox.js';
import { Spinner } from '../../ui/spinner.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';

export type NetSuiteEmployee = {
  readonly id: string;
  readonly name: string;
  readonly email: string | null | undefined;
  readonly subsidiaryId: string | null | undefined;
  readonly isInactive: boolean;
  readonly employee: { readonly id: string; readonly name: string } | null | undefined;
};

/** Who each employee of NetSuite is in Accounter. */
export function EmployeesCard({
  employees,
  people,
  subsidiaryId,
  onChange,
}: {
  employees: readonly NetSuiteEmployee[];
  people: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  subsidiaryId: string | null;
  onChange: () => void;
}): ReactElement {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const { fetching: importing, importNetSuiteEmployees } = useImportNetSuiteEmployees();
  const { fetching: linking, linkNetSuiteEmployee } = useLinkNetSuiteEmployee();

  // Those of other subsidiaries and those who left matter only when somebody linked them.
  const shown = employees.filter(
    ({ employee, isInactive, subsidiaryId: ownSubsidiaryId }) =>
      employee || (!isInactive && (!subsidiaryId || ownSubsidiaryId === subsidiaryId)),
  );
  const unlinked = shown.filter(({ employee }) => !employee);
  const wanted = unlinked.filter(({ id }) => chosen.has(id));
  const isAll = unlinked.length > 0 && wanted.length === unlinked.length;

  function toggle(id: string, isChosen: boolean): void {
    const next = new Set(chosen);
    if (isChosen) {
      next.add(id);
    } else {
      next.delete(id);
    }
    setChosen(next);
  }

  async function bringIn(): Promise<void> {
    if (await importNetSuiteEmployees(wanted.map(({ id }) => id))) {
      setChosen(new Set());
      onChange();
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <CardTitle>{t('Employees')}</CardTitle>
            <CardDescription>
              {t(
                'Choose who to bring into Accounter. Whoever is there already, with the same email or name, is linked and not added twice.',
              )}
            </CardDescription>
          </div>
          <Button disabled={wanted.length === 0 || importing} onClick={() => void bringIn()}>
            {importing && <Spinner />}
            {wanted.length === 0
              ? t('Bring in')
              : t('Bring in ({count})', { count: wanted.length })}
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  checked={isAll}
                  disabled={unlinked.length === 0}
                  onCheckedChange={value =>
                    setChosen(new Set(value === true ? unlinked.map(({ id }) => id) : []))
                  }
                  aria-label={t('Choose all')}
                />
              </TableHead>
              <TableHead>{t('Employee in NetSuite')}</TableHead>
              <TableHead>{t('Email')}</TableHead>
              <TableHead>{t('Person in Accounter')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="py-8 text-center text-gray-500">
                  {t('No employees')}
                </TableCell>
              </TableRow>
            ) : (
              shown.map(({ id, name, email, employee }) => (
                <TableRow key={id}>
                  <TableCell>
                    {!employee && (
                      <Checkbox
                        checked={chosen.has(id)}
                        onCheckedChange={value => toggle(id, value === true)}
                        aria-label={t('Choose {name}', { name })}
                      />
                    )}
                  </TableCell>
                  <TableCell className="font-medium">
                    <bdi>{name}</bdi>
                  </TableCell>
                  <TableCell>
                    <bdi>{email ?? '–'}</bdi>
                  </TableCell>
                  <TableCell>
                    <div className="w-60">
                      <ComboBox
                        data={people.map(person => ({ value: person.id, label: person.name }))}
                        value={employee?.id ?? null}
                        onChange={employeeId =>
                          void linkNetSuiteEmployee({ netSuiteEmployeeId: id, employeeId }).then(
                            isSaved => isSaved && onChange(),
                          )
                        }
                        disabled={linking}
                        placeholder={t('Not linked')}
                        clearable
                        clearLabel={t('Not linked')}
                        triggerProps={{
                          'aria-label': t('Who {name} is in Accounter', { name }),
                        }}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
