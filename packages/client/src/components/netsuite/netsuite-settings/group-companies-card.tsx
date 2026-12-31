import type { ReactElement } from 'react';
import type { NetSuiteGroupCompanyInput } from '../../../gql/schema-types.js';
import { useSaveNetSuiteGroupCompany } from '../../../hooks/use-netsuite-settings.js';
import { t } from '../../../i18n/index.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import { accountOptions, GROUP_ACCOUNT_TYPES, type Account } from './settings-model.js';

export type GroupCompany = {
  readonly id: string;
  readonly name: string;
  readonly receivableAccountId: string | null | undefined;
  readonly payableAccountId: string | null | undefined;
};

/** The accounts that book what other companies of the group owe for trips. A choice is saved at once. */
export function GroupCompaniesCard({
  companies,
  accounts,
  subsidiaryId,
  onChange,
}: {
  companies: readonly GroupCompany[];
  accounts: readonly Account[];
  subsidiaryId: string | null;
  onChange: () => void;
}): ReactElement {
  const { fetching, saveNetSuiteGroupCompany } = useSaveNetSuiteGroupCompany();

  // only the choice that was made: the other one may have changed since this was read
  function change({ id }: GroupCompany, changed: Partial<NetSuiteGroupCompanyInput>): void {
    void saveNetSuiteGroupCompany({ subsidiaryId: id, ...changed }).then(
      isSaved => isSaved && onChange(),
    );
  }

  const optionsOf = (ownerId: string | null, keepId: string | null | undefined) =>
    accountOptions(accounts, { types: GROUP_ACCOUNT_TYPES, subsidiaryId: ownerId, keepId });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Charging trips to other companies of the group')}</CardTitle>
        <CardDescription>
          {t(
            'When another company bears what a trip cost, a journal entry between the two companies moves the costs to its books, and it then owes you for them. Choose the accounts of that debt, and the travel report offers to charge the company.',
          )}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Company')}</TableHead>
              <TableHead>{t('What it owes you, in your books')}</TableHead>
              <TableHead>{t('What it owes you, in its books')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {companies.map(company => (
              <TableRow key={company.id}>
                <TableCell className="font-medium">
                  <bdi>{company.name}</bdi>
                </TableCell>
                <TableCell className="min-w-60">
                  <ComboBox
                    data={optionsOf(subsidiaryId, company.receivableAccountId)}
                    value={company.receivableAccountId ?? null}
                    onChange={receivableAccountId => change(company, { receivableAccountId })}
                    disabled={fetching}
                    placeholder={t('Choose')}
                    clearable
                    clearLabel={t('Not chosen')}
                    triggerProps={{
                      'aria-label': t('What {company} owes you, in your books', {
                        company: company.name,
                      }),
                    }}
                  />
                </TableCell>
                <TableCell className="min-w-60">
                  <ComboBox
                    data={optionsOf(company.id, company.payableAccountId)}
                    value={company.payableAccountId ?? null}
                    onChange={payableAccountId => change(company, { payableAccountId })}
                    disabled={fetching}
                    placeholder={t('Choose')}
                    clearable
                    clearLabel={t('Not chosen')}
                    triggerProps={{
                      'aria-label': t('What {company} owes you, in its books', {
                        company: company.name,
                      }),
                    }}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
