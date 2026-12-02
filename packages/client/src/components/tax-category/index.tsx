import type { ReactElement } from 'react';
import { Info } from 'lucide-react';
import type { TaxCategoryTab } from '@/router/routes.js';
import { TaxCategoryPageFragmentDoc } from '../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../gql/index.js';
import { EntityPageLayout, type EntityTab } from '../financial-entity/entity-page-layout.js';
import { DetailsSection } from './details-section.js';
import { TaxCategoryHeader } from './tax-category-header.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment TaxCategoryPage on TaxCategory {
    id
    ...TaxCategoryHeader
    ...TaxCategoryFormFields
  }
`;

interface Props {
  data: FragmentType<typeof TaxCategoryPageFragmentDoc>;
}

export function TaxCategoryPage({ data }: Props): ReactElement {
  const taxCategory = getFragmentData(TaxCategoryPageFragmentDoc, data);

  const tabs: EntityTab<TaxCategoryTab>[] = [
    {
      value: 'details',
      label: 'Details',
      icon: Info,
      content: <DetailsSection data={taxCategory} />,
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
