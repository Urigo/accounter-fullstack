import { useContext, useMemo, useState, type ReactElement } from 'react';
import { Layers, Save, Trash2 } from 'lucide-react';
import { graphql } from 'react-relay';
import { AccounterSpinner } from '@/components/ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert.js';
import { Button } from '@/components/ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.js';
import { Input } from '@/components/ui/input.js';
import { getMembershipRole } from '@/helpers/memberships.js';
import { useDepreciationCategories } from '@/hooks/use-depreciation-categories.js';
import { useRemoveDepreciationCategoryAccount } from '@/hooks/use-remove-depreciation-category-account.js';
import { useSetDepreciationCategoryAccount } from '@/hooks/use-set-depreciation-category-account.js';
import { UserContext } from '@/providers/index.js';
import { t } from '../../../i18n/index.js';
import type { DepreciationCategoryAccountsSectionQuery } from '../../../relay/__generated__/DepreciationCategoryAccountsSectionQuery.graphql.js';
import { useSectionQuery } from '../../../relay/section-query.js';
import { depreciationCategoryLabel } from '../../common/depreciation/depreciation-category-label.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { TaxCategorySelect } from '../../common/inputs/tax-category-select.js';
import { DepreciationOpeningReclassificationDraft } from './depreciation-opening-reclassification-draft.js';

const depreciationCategoryAccountsSectionQuery = graphql`
  query DepreciationCategoryAccountsSectionQuery {
    depreciationCategoryAccounts {
      id
      effectiveFromYear
      category {
        id
        name
        percentage
      }
      accumulatedDepreciationTaxCategory {
        id
        name
      }
    }
  }
`;

type Props = {
  /** The admin business whose page this is */
  adminBusinessId: string;
};

/** Whether the text is a tax year the server takes (2000 to 2100) */
export function isTaxYear(text: string): boolean {
  if (!/^\d{4}$/.test(text)) {
    return false;
  }
  const year = Number(text);
  return year >= 2000 && year <= 2100;
}

/**
 * The accumulated depreciation account of each depreciation category (asset group), from a tax year
 * on. Shown only on the admin page of the single business in the active scope, to its owner or
 * accountant (the roles the server lets save it).
 */
export function DepreciationCategoryAccountsSection({
  adminBusinessId,
}: Props): ReactElement | null {
  const { userContext } = useContext(UserContext);
  const activeReadScope = userContext?.context.activeReadScope ?? [];
  const role = getMembershipRole(userContext?.context, adminBusinessId);

  if (
    activeReadScope.length !== 1 ||
    activeReadScope[0] !== adminBusinessId ||
    (role !== 'business_owner' && role !== 'accountant')
  ) {
    return null;
  }

  return <DepreciationCategoryAccountsCard />;
}

function DepreciationCategoryAccountsCard(): ReactElement {
  const [{ data, fetching, error }, refetch] =
    useSectionQuery<DepreciationCategoryAccountsSectionQuery>(
      depreciationCategoryAccountsSectionQuery,
      {},
    );
  const rows = data?.depreciationCategoryAccounts;
  const { categories, fetching: fetchingCategories } = useDepreciationCategories();
  const { setDepreciationCategoryAccount, fetching: saving } = useSetDepreciationCategoryAccount();
  const { removeDepreciationCategoryAccount, fetching: removing } =
    useRemoveDepreciationCategoryAccount();
  const busy = saving || removing;

  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [year, setYear] = useState('');
  const [accountId, setAccountId] = useState<string | null>(null);

  // keep the saved accounts labelled even when the picker no longer offers them
  const knownTaxCategories = useMemo(
    () => rows?.map(row => row.accumulatedDepreciationTaxCategory) ?? [],
    [rows],
  );

  // the opening entry draft is loaded only for the year the user opens
  const [draftYear, setDraftYear] = useState<number | null>(null);
  const firstYears = useMemo(
    () => [...new Set(rows?.map(row => row.effectiveFromYear) ?? [])].sort((a, b) => a - b),
    [rows],
  );

  const canSave = !!categoryId && isTaxYear(year) && !busy;
  const replaces =
    !!categoryId &&
    isTaxYear(year) &&
    rows?.some(row => row.category.id === categoryId && row.effectiveFromYear === Number(year));

  const onSave = async () => {
    if (!categoryId || !isTaxYear(year)) {
      return;
    }
    const result = await setDepreciationCategoryAccount({
      input: {
        categoryId,
        effectiveFromYear: Number(year),
        accumulatedDepreciationTaxCategoryId: accountId,
      },
    });
    if (result) {
      setCategoryId(null);
      setYear('');
      setAccountId(null);
      refetch();
    }
  };

  const onRemove = async (row: NonNullable<typeof rows>[number]) => {
    const result = await removeDepreciationCategoryAccount({
      categoryId: row.category.id,
      effectiveFromYear: row.effectiveFromYear,
    });
    if (result !== undefined) {
      refetch();
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Layers className="size-5" />
          {t('Accumulated depreciation per asset group')}
        </CardTitle>
        <CardDescription>
          {t(
            'Form 6111 and the financial statements report accumulated depreciation per asset group. Give a depreciation category its own accumulated depreciation account from a tax year on; a category without one uses the accumulated depreciation account above.',
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {fetching && !rows && <AccounterSpinner className="size-12 self-center" />}
        {error && (
          <Alert variant="destructive">
            <AlertTitle>{t('Failed to load the accumulated depreciation accounts')}</AlertTitle>
            <AlertDescription>{error.message}</AlertDescription>
          </Alert>
        )}
        {rows?.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {t(
              'No category has its own account: all of them use the accumulated depreciation account above.',
            )}
          </p>
        )}
        {rows && rows.length > 0 && (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-start text-muted-foreground">
                <th className="py-1 text-start font-medium">{t('Depreciation category')}</th>
                <th className="py-1 text-start font-medium">{t('From tax year')}</th>
                <th className="py-1 text-start font-medium">
                  {t('Accumulated depreciation account')}
                </th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.id} className="border-t">
                  <td className="py-2">{depreciationCategoryLabel(row.category)}</td>
                  <td className="py-2">{row.effectiveFromYear}</td>
                  <td className="py-2">
                    {row.accumulatedDepreciationTaxCategory?.name ??
                      t('The accumulated depreciation account above')}
                  </td>
                  <td className="py-2 text-end">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={busy}
                      aria-label={t('Remove the account of {category} from {year}', {
                        category: row.category.name,
                        year: row.effectiveFromYear,
                      })}
                      onClick={() => onRemove(row)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {rows && (
          <div className="grid items-end gap-2 border-t pt-4 md:grid-cols-[minmax(0,2fr)_8rem_minmax(0,2fr)_auto]">
            <ComboBox
              data={categories}
              value={categoryId}
              onChange={setCategoryId}
              placeholder={t('Depreciation category')}
              disabled={busy || fetchingCategories}
            />
            <Input
              inputMode="numeric"
              aria-label={t('From tax year')}
              placeholder={t('From tax year')}
              value={year}
              onChange={event => setYear(event.target.value.trim())}
              disabled={busy}
            />
            <TaxCategorySelect
              knownTaxCategories={knownTaxCategories}
              value={accountId}
              onChange={setAccountId}
              placeholder={t('The accumulated depreciation account above')}
              disabled={busy}
            />
            <Button type="button" disabled={!canSave} onClick={onSave}>
              <Save className="h-4 w-4" />
              {replaces ? t('Replace') : t('Save')}
            </Button>
          </div>
        )}
        {firstYears.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t pt-4">
            <span className="text-sm text-muted-foreground">{t('Opening entry draft:')}</span>
            {firstYears.map(firstYear => (
              <Button
                key={firstYear}
                type="button"
                size="sm"
                variant={draftYear === firstYear ? 'default' : 'outline'}
                aria-pressed={draftYear === firstYear}
                onClick={() => setDraftYear(draftYear === firstYear ? null : firstYear)}
              >
                {firstYear}
              </Button>
            ))}
          </div>
        )}
        {draftYear !== null && firstYears.includes(draftYear) && (
          <DepreciationOpeningReclassificationDraft year={draftYear} />
        )}
        <p className="text-xs text-muted-foreground">
          {t(
            "Saving moves no balance and changes no stored ledger record: regenerate the depreciation charge of that year to book by the new account. The accumulated depreciation of earlier years stays on the old account until a reclassification entry moves it. If a manual entry already moves a group's share in that year, remove it, or the share is counted twice. A year the ledger lock reaches cannot be changed.",
          )}
        </p>
      </CardContent>
    </Card>
  );
}
