import type { ReactElement } from 'react';
import { ArrowDown01 } from 'lucide-react';
import { TaxCategoryHeaderFragmentDoc } from '../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../gql/index.js';
import {
  activeStatusBadge,
  EntityPageHeader,
  sinceFact,
  type EntityPageHeaderBadge,
} from '../financial-entity/entity-page-header.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment TaxCategoryHeader on TaxCategory {
    id
    name
    createdAt
    isActive
    taxExcluded
    revalueAtYearEnd
    irsCode
    sortCode {
      id
      key
      name
    }
  }
`;

const NO_VALUE = '—';

/** A sort code's name can be long, so it is cut short in the header and shown whole on hover. */
function SortCodeValue({
  sortCode,
}: {
  sortCode: { key: number; name?: string | null };
}): ReactElement {
  const text = sortCode.name ? `${sortCode.key} — ${sortCode.name}` : String(sortCode.key);
  return (
    <span title={text} className="block max-w-56 truncate">
      {text}
    </span>
  );
}

interface Props {
  data: FragmentType<typeof TaxCategoryHeaderFragmentDoc>;
}

export function TaxCategoryHeader({ data }: Props): ReactElement {
  const taxCategory = getFragmentData(TaxCategoryHeaderFragmentDoc, data);

  const badges: EntityPageHeaderBadge[] = [
    { label: 'Tax category', variant: 'outline' },
    activeStatusBadge(taxCategory.isActive),
  ];
  if (taxCategory.taxExcluded) badges.push({ label: 'Tax excluded', variant: 'outline' });
  if (taxCategory.revalueAtYearEnd)
    badges.push({ label: 'Revalued at year-end', variant: 'outline' });

  return (
    <EntityPageHeader
      icon={ArrowDown01}
      title={taxCategory.name}
      badges={badges}
      subtitle={`Tax category ID: ${taxCategory.id}`}
      facts={[
        {
          label: 'Sort code',
          value: taxCategory.sortCode ? (
            <SortCodeValue sortCode={taxCategory.sortCode} />
          ) : (
            NO_VALUE
          ),
        },
        { label: 'IRS code', value: taxCategory.irsCode ?? NO_VALUE },
        sinceFact(taxCategory.createdAt),
      ]}
    />
  );
}
