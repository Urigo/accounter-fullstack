import type { ReactElement } from 'react';
import { ExternalLink } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/router/routes.js';
import { t } from '../../i18n/index.js';
import { TaxCategoryBusinesses } from '../tax-categories/tax-category-businesses.js';
import { Button } from '../ui/button.js';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card.js';

interface Props {
  taxCategoryId: string;
  /** The businesses whose default tax category is this one */
  businesses: readonly { id: string; name: string }[];
}

export function BusinessesSection({ taxCategoryId, businesses }: Props): ReactElement {
  return (
    <Card>
      <CardHeader className="flex w-full flex-row items-center justify-between space-y-0">
        <div className="space-y-1.5">
          <CardTitle>{t('Businesses')}</CardTitle>
          <CardDescription>
            {t('Businesses that have this tax category as their default')}
          </CardDescription>
        </div>
        {businesses.length > 0 && (
          <Button asChild variant="outline" size="sm">
            <Link to={ROUTES.BUSINESSES.FILTERED({ taxCategoryIds: [taxCategoryId] })}>
              <ExternalLink />
              {t('Open in businesses')}
            </Link>
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {businesses.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('No businesses use this tax category as their default')}
          </p>
        ) : (
          <TaxCategoryBusinesses businesses={businesses} className="py-0 ps-5" />
        )}
      </CardContent>
    </Card>
  );
}
