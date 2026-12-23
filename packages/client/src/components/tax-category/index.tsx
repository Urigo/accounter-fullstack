import { Suspense, type ReactElement } from 'react';
import { Building2, ChartLine, DollarSign, Info, Notebook } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import {
  ROUTES,
  TAX_CATEGORY_DEFAULT_TAB,
  TAX_CATEGORY_TAB_LABELS,
  type TaxCategoryTab,
} from '@/router/routes.js';
import { t } from '../../i18n/index.js';
import type { TaxCategory_entity$key } from '../../relay/__generated__/TaxCategory_entity.graphql.js';
import { EntityPageLayout, type EntityTab } from '../financial-entity/entity-page-layout.js';
import { BalanceSection } from '../financial-entity/sections/balance-section.js';
import { LazyEntityChargesSection } from '../financial-entity/sections/charges-section-loader.js';
import { LedgerSection } from '../financial-entity/sections/ledger-section.js';
import { useEntityTabPrefetches } from '../financial-entity/use-entity-tab-prefetches.js';
import { AccounterBarSpinner } from '../ui/accounter-spinner.js';
import { BusinessesSection } from './businesses-section.js';
import { DetailsSection } from './details-section.js';
import { TaxCategoryHeader } from './tax-category-header.js';

const entityFragment = graphql`
  fragment TaxCategory_entity on TaxCategory {
    id
    ...TaxCategoryHeader_taxCategory
    ...DetailsSection_taxCategory
    businesses {
      id
      name
    }
  }
`;

interface Props {
  entity: TaxCategory_entity$key;
  /** Called once an edit was saved, so the screen can reload the category. */
  onSaved: () => void;
}

export function TaxCategoryPage({ entity, onSaved }: Props): ReactElement {
  const taxCategory = useFragment(entityFragment, entity);
  const defaultYear = new Date().getFullYear();
  const prefetch = useEntityTabPrefetches(taxCategory.id, defaultYear);

  const tabs: EntityTab<TaxCategoryTab>[] = [
    {
      value: 'details',
      label: TAX_CATEGORY_TAB_LABELS.details,
      icon: Info,
      content: <DetailsSection taxCategory={taxCategory} onSaved={onSaved} />,
    },
    {
      value: 'charges',
      prefetch: prefetch.charges,
      label: TAX_CATEGORY_TAB_LABELS.charges,
      icon: DollarSign,
      content: (
        <Suspense fallback={<AccounterBarSpinner />}>
          <LazyEntityChargesSection
            entityId={taxCategory.id}
            description={t(
              'Charges whose transactions, documents or ledger records reference this tax category',
            )}
          />
        </Suspense>
      ),
    },
    {
      value: 'ledger',
      prefetch: prefetch.ledger,
      label: TAX_CATEGORY_TAB_LABELS.ledger,
      icon: Notebook,
      // A category collects records for years on end, so it opens on the current year
      content: <LedgerSection entityId={taxCategory.id} defaultYear={defaultYear} />,
    },
    {
      value: 'balance',
      prefetch: prefetch.balance,
      label: TAX_CATEGORY_TAB_LABELS.balance,
      icon: ChartLine,
      // Like the ledger, it opens on the current year: the balance loads every matching charge
      content: (
        <BalanceSection
          entityId={taxCategory.id}
          fullscreenHref={ROUTES.TAX_CATEGORIES.DETAIL_LEDGER(taxCategory.id)}
          defaultYear={defaultYear}
        />
      ),
    },
    {
      value: 'businesses',
      label: `${TAX_CATEGORY_TAB_LABELS.businesses} (${taxCategory.businesses.length})`,
      icon: Building2,
      content: (
        <BusinessesSection taxCategoryId={taxCategory.id} businesses={taxCategory.businesses} />
      ),
    },
  ];

  return (
    <EntityPageLayout
      header={<TaxCategoryHeader taxCategory={taxCategory} />}
      tabs={tabs}
      defaultTab={TAX_CATEGORY_DEFAULT_TAB}
    />
  );
}
