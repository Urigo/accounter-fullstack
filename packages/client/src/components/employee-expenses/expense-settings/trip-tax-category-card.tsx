import { useContext, useState, type ReactElement } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';
import { useGetTaxCategories } from '../../../hooks/use-get-tax-categories.js';
import { useUpdateAdminContextTaxCategory } from '../../../hooks/use-update-admin-context-tax-category.js';
import { t } from '../../../i18n/index.js';
import { UserContext } from '../../../providers/user-context.js';
import { ROUTES } from '../../../router/routes.js';
import { ComboBox } from '../../common/inputs/combo-box.js';
import { Alert, AlertDescription } from '../../ui/alert.js';
import { Button } from '../../ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../ui/card.js';
import { Spinner } from '../../ui/spinner.js';

/** Where the books put the expenses of trips. Without it, no expense of a trip can be approved. */
export function TripTaxCategoryCard({
  category,
  isOwner,
  onChange,
}: {
  category:
    | {
        readonly id: string;
        readonly name: string;
        readonly sortCode: { readonly key: number } | null | undefined;
      }
    | null
    | undefined;
  /** Only the owner decides which tax category plays which part */
  isOwner: boolean;
  onChange: () => void;
}): ReactElement {
  const { userContext } = useContext(UserContext);
  const ownerId = userContext?.context.adminBusinessId;
  const { selectableTaxCategories } = useGetTaxCategories();
  const { fetching, updateAdminContextTaxCategory } = useUpdateAdminContextTaxCategory();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const isChanged = !!chosenId && chosenId !== category?.id;

  async function save(): Promise<void> {
    if (!ownerId || !chosenId) {
      return;
    }
    const saved = await updateAdminContextTaxCategory({
      context: { ownerId, businessTripTaxCategoryId: chosenId },
    });
    if (saved) {
      setChosenId(null);
      onChange();
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Tax category of business trips')}</CardTitle>
        <CardDescription>
          {t('Everything a trip abroad cost goes here, and the tax ceilings are figured from it.')}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {!category && (
          <Alert className="border-amber-300 bg-amber-50">
            <TriangleAlert className="size-4" />
            <AlertDescription>
              {isOwner
                ? t('Choose one, or expenses of trips cannot be approved.')
                : t('Ask the owner to choose one, or expenses of trips cannot be approved.')}
            </AlertDescription>
          </Alert>
        )}
        {category && !category.sortCode && (
          <Alert className="border-amber-300 bg-amber-50">
            <TriangleAlert className="size-4" />
            <AlertDescription>
              {t('It has no sort code yet, so the yearly reports do not know where to put it.')}{' '}
              <Link
                to={ROUTES.TAX_CATEGORIES.DETAIL(category.id)}
                className="text-blue-700 underline"
              >
                {t('Open the tax category')}
              </Link>
            </AlertDescription>
          </Alert>
        )}
        {isOwner ? (
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-72 max-w-full">
              <ComboBox
                label={t('Tax category')}
                data={selectableTaxCategories}
                value={chosenId ?? category?.id ?? null}
                onChange={setChosenId}
                placeholder={t('Choose')}
              />
            </div>
            {isChanged && (
              <Button onClick={() => void save()} disabled={fetching}>
                {fetching && <Spinner />}
                {t('Save')}
              </Button>
            )}
          </div>
        ) : (
          category && (
            <Link
              to={ROUTES.TAX_CATEGORIES.DETAIL(category.id)}
              className="text-blue-700 hover:underline"
            >
              {category.name}
            </Link>
          )
        )}
      </CardContent>
    </Card>
  );
}
