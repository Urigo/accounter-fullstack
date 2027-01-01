import { useState, type ReactElement } from 'react';
import { ExpenseTypesLanguage } from '../../../gql/schema-types.js';
import { useSetUpEmployeeExpenses } from '../../../hooks/use-expense-settings.js';
import { language, t } from '../../../i18n/index.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.js';
import { Label } from '../../ui/label.js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select.js';
import { Spinner } from '../../ui/spinner.js';
import { NetSuiteCategoriesDialog, type NetSuiteCategory } from './netsuite-categories-dialog.js';

/** The first step: nothing of employee expenses shows anywhere before it. */
export function SetUpCard({
  netSuiteCategories,
  onDone,
}: {
  netSuiteCategories: readonly NetSuiteCategory[];
  onDone: () => void;
}): ReactElement {
  const [typesLanguage, setTypesLanguage] = useState<ExpenseTypesLanguage>(
    language === 'he' ? ExpenseTypesLanguage.Hebrew : ExpenseTypesLanguage.English,
  );
  const [choosing, setChoosing] = useState(false);
  const { fetching, setUpEmployeeExpenses } = useSetUpEmployeeExpenses();

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Set up employee expenses')}</CardTitle>
        <CardDescription>
          {t(
            'Start with the usual types of expenses: flights, hotels, meals, taxis, office supplies and more. You can change them afterwards.',
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="types-language">{t('Names of the types')}</Label>
          <Select
            value={typesLanguage}
            onValueChange={value => setTypesLanguage(value as ExpenseTypesLanguage)}
          >
            <SelectTrigger id="types-language" className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ExpenseTypesLanguage.English}>{t('In English')}</SelectItem>
              <SelectItem value={ExpenseTypesLanguage.Hebrew}>{t('In Hebrew')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button
          disabled={fetching}
          onClick={() =>
            void setUpEmployeeExpenses(typesLanguage).then(isDone => isDone && onDone())
          }
        >
          {fetching && <Spinner />}
          {t('Set up')}
        </Button>
        {netSuiteCategories.length > 0 && (
          <Button variant="outline" onClick={() => setChoosing(true)}>
            {t('Take the categories of NetSuite')}
          </Button>
        )}
      </CardContent>
      {choosing && (
        <NetSuiteCategoriesDialog
          categories={netSuiteCategories}
          onClose={() => setChoosing(false)}
          onAdded={onDone}
        />
      )}
    </Card>
  );
}
