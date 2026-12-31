import type { ReactElement } from 'react';
import { Link } from 'react-router';
import {
  EmployeeExpenseScope,
  NetSuiteExpenseTarget,
  type NetSuiteExpenseMappingInput,
} from '../../../gql/schema-types.js';
import { useSaveNetSuiteExpenseMapping } from '../../../hooks/use-netsuite-settings.js';
import { t } from '../../../i18n/index.js';
import { cn } from '../../../lib/utils.js';
import { ROUTES } from '../../../router/routes.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.js';
import {
  accountLabel,
  accountOptions,
  PAYABLE_ACCOUNT_TYPES,
  taxCodeLabel,
  taxCodeOptions,
  type Account,
  type TaxCode,
} from './settings-model.js';

export type Mapping = {
  readonly id: string;
  readonly type: {
    readonly name: string;
    readonly scope: EmployeeExpenseScope;
    readonly isActive: boolean;
  };
  readonly categoryId: string | null | undefined;
  readonly accountId: string | null | undefined;
  readonly tripTaxCodeId: string | null | undefined;
  readonly localTaxCodeId: string | null | undefined;
};

export type Category = {
  readonly id: string;
  readonly name: string;
  readonly accountId: string | null | undefined;
  readonly isInactive: boolean;
};

type Props = {
  mappings: readonly Mapping[];
  target: NetSuiteExpenseTarget;
  categories: readonly Category[];
  accounts: readonly Account[];
  taxCodes: readonly TaxCode[];
  subsidiaryId: string | null;
  /** The tax codes of types that have none of their own */
  generalTaxCodes: { trip: string | null; local: string | null };
  onChange: () => void;
};

/** What each type of expense is booked with. A choice is saved at once. */
export function MappingsCard({
  mappings,
  target,
  categories,
  accounts,
  taxCodes,
  subsidiaryId,
  generalTaxCodes,
  onChange,
}: Props): ReactElement {
  const { fetching, saveNetSuiteExpenseMapping } = useSaveNetSuiteExpenseMapping();
  const accountById = new Map(accounts.map(account => [account.id, account]));
  const categoryById = new Map(categories.map(category => [category.id, category]));
  const taxCodeById = new Map(taxCodes.map(taxCode => [taxCode.id, taxCode]));
  const isReport = target === NetSuiteExpenseTarget.ExpenseReport;

  // only the choice that was made: the others may have changed since this was read
  function change({ id }: Mapping, changed: Partial<NetSuiteExpenseMappingInput>): void {
    void saveNetSuiteExpenseMapping({ typeId: id, ...changed }).then(
      isSaved => isSaved && onChange(),
    );
  }

  const generalLabel = (id: string | null) => {
    const taxCode = id && taxCodeById.get(id);
    return taxCode ? taxCodeLabel(taxCode) : t('None');
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Where each type of expense goes')}</CardTitle>
        <CardDescription>
          {isReport
            ? t(
                'Every line of an expense report has a category, which brings its account. An account chosen here is used instead of it in a journal entry.',
              )
            : t(
                'Every line of a journal entry has an account. Without one, the account of the category is used.',
              )}{' '}
          <Link to={ROUTES.EXPENSES.SETTINGS} className="text-blue-700 hover:underline">
            {t('Change the types')}
          </Link>
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Type')}</TableHead>
              <TableHead>{t('Category in NetSuite')}</TableHead>
              <TableHead>{t('Account')}</TableHead>
              <TableHead>{t('Tax code of trips')}</TableHead>
              <TableHead>{t('Tax code of office expenses')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {mappings.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-8 text-center text-gray-500">
                  {t('No types of expenses yet')}
                </TableCell>
              </TableRow>
            ) : (
              mappings.map(mapping => {
                const { type } = mapping;
                const category = mapping.categoryId ? categoryById.get(mapping.categoryId) : null;
                const categoryAccount = category?.accountId
                  ? accountById.get(category.accountId)
                  : null;
                const isMissing = type.isActive && !(isReport ? category : mapping.accountId);
                return (
                  <TableRow key={mapping.id} className={cn(!type.isActive && 'text-hc-fg-2')}>
                    <TableCell className="font-medium">
                      {type.name}
                      {isMissing && (
                        <p className="text-xs font-normal text-amber-800">
                          {isReport ? t('Needs a category') : t('Needs an account')}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="min-w-52">
                      <ComboBox
                        data={categories
                          .filter(({ id, isInactive }) => !isInactive || id === mapping.categoryId)
                          .map(({ id, name }) => ({ value: id, label: name }))}
                        value={mapping.categoryId ?? null}
                        onChange={categoryId => change(mapping, { categoryId })}
                        disabled={fetching}
                        placeholder={t('Choose')}
                        clearable
                        clearLabel={t('None')}
                        triggerProps={{
                          'aria-label': t('Category of {type}', { type: type.name }),
                        }}
                      />
                    </TableCell>
                    <TableCell className="min-w-60">
                      <ComboBox
                        data={accountOptions(accounts, {
                          exceptTypes: [...PAYABLE_ACCOUNT_TYPES, 'AcctRec', 'Bank'],
                          subsidiaryId,
                          keepId: mapping.accountId,
                        })}
                        value={mapping.accountId ?? null}
                        onChange={accountId => change(mapping, { accountId })}
                        disabled={fetching}
                        placeholder={categoryAccount ? accountLabel(categoryAccount) : t('Choose')}
                        clearable
                        clearLabel={t('The one of the category')}
                        triggerProps={{ 'aria-label': t('Account of {type}', { type: type.name }) }}
                      />
                    </TableCell>
                    <TableCell className="min-w-44">
                      {type.scope === EmployeeExpenseScope.Local ? (
                        '–'
                      ) : (
                        <ComboBox
                          data={taxCodeOptions(taxCodes, {
                            subsidiaryId,
                            keepId: mapping.tripTaxCodeId,
                          })}
                          value={mapping.tripTaxCodeId ?? null}
                          onChange={tripTaxCodeId => change(mapping, { tripTaxCodeId })}
                          disabled={fetching}
                          placeholder={generalLabel(generalTaxCodes.trip)}
                          clearable
                          clearLabel={t('The general one')}
                          triggerProps={{
                            'aria-label': t('Tax code of {type} on trips', { type: type.name }),
                          }}
                        />
                      )}
                    </TableCell>
                    <TableCell className="min-w-44">
                      {type.scope === EmployeeExpenseScope.Trip ? (
                        '–'
                      ) : (
                        <ComboBox
                          data={taxCodeOptions(taxCodes, {
                            subsidiaryId,
                            keepId: mapping.localTaxCodeId,
                          })}
                          value={mapping.localTaxCodeId ?? null}
                          onChange={localTaxCodeId => change(mapping, { localTaxCodeId })}
                          disabled={fetching}
                          placeholder={generalLabel(generalTaxCodes.local)}
                          clearable
                          clearLabel={t('The general one')}
                          triggerProps={{
                            'aria-label': t('Tax code of {type} in the office', {
                              type: type.name,
                            }),
                          }}
                        />
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
