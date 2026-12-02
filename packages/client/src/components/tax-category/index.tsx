import type { ReactElement } from 'react';
import { Building2, ChartLine, DollarSign, Info, Notebook } from 'lucide-react';
import { ROUTES, type TaxCategoryTab } from '@/router/routes.js';
import { TaxCategoryPageFragmentDoc } from '../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../gql/index.js';
import { EntityPageLayout, type EntityTab } from '../financial-entity/entity-page-layout.js';
import { BalanceSection } from '../financial-entity/sections/balance-section.js';
import { EntityChargesSection } from '../financial-entity/sections/charges-section.js';
import { LedgerSection } from '../financial-entity/sections/ledger-section.js';
import { BusinessesSection } from './businesses-section.js';
import { DetailsSection } from './details-section.js';
import { TaxCategoryHeader } from './tax-category-header.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment TaxCategoryPage on TaxCategory {
    id
    ...TaxCategoryHeader
    ...TaxCategoryFormFields
    businesses {
      id
      name
    }
  }
`;

interface Props {
  data: FragmentType<typeof TaxCategoryPageFragmentDoc>;
  /** Called once an edit was saved, so the screen can reload the category. */
  onSaved: () => void;
}

export function TaxCategoryPage({ data, onSaved }: Props): ReactElement {
  const taxCategory = getFragmentData(TaxCategoryPageFragmentDoc, data);

  const tabs: EntityTab<TaxCategoryTab>[] = [
    {
      value: 'details',
      label: 'Details',
      icon: Info,
      content: <DetailsSection data={taxCategory} onSaved={onSaved} />,
    },
    {
      value: 'charges',
      label: 'Charges',
      icon: DollarSign,
      content: (
        <EntityChargesSection
          entityId={taxCategory.id}
          description="Charges whose transactions, documents or ledger records reference this tax category"
        />
      ),
    },
    {
      value: 'ledger',
      label: 'Ledger',
      icon: Notebook,
      // A category collects records for years on end, so it opens on the current year
      content: <LedgerSection entityId={taxCategory.id} defaultYear={new Date().getFullYear()} />,
    },
    {
      value: 'balance',
      label: 'Balance',
      icon: ChartLine,
      // Like the ledger, it opens on the current year: the balance loads every matching charge
      content: (
        <BalanceSection
          entityId={taxCategory.id}
          fullscreenHref={ROUTES.TAX_CATEGORIES.DETAIL_LEDGER(taxCategory.id)}
          defaultYear={new Date().getFullYear()}
        />
      ),
    },
    {
      value: 'businesses',
      label: `Businesses (${taxCategory.businesses.length})`,
      icon: Building2,
      content: (
        <BusinessesSection taxCategoryId={taxCategory.id} businesses={taxCategory.businesses} />
      ),
    },
  ];

  return (
    <EntityPageLayout
      header={<TaxCategoryHeader data={taxCategory} />}
      tabs={tabs}
      defaultTab="details"
    />
  );
}
