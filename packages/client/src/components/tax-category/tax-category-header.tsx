import type { ReactElement } from 'react';
import { ArrowDown01 } from 'lucide-react';
import { TaxCategoryHeaderFragmentDoc } from '../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../gql/index.js';
import { getIrsCodeSource } from '../../helpers/irs-codes.js';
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
      defaultIrsCode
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

/**
 * The IRS code the category reports under: its own, or else its sort code's default, with a
 * note saying which.
 */
function IrsCodeValue({
  irsCode,
  defaultIrsCode,
}: {
  irsCode: number | null | undefined;
  defaultIrsCode: number | null | undefined;
}): ReactElement | string {
  const source = getIrsCodeSource(irsCode, defaultIrsCode);
  switch (source) {
    case 'none':
      return NO_VALUE;
    case 'derived':
      return (
        <span title="Derived from the sort code's default IRS code">
          {defaultIrsCode} <span className="text-gray-500">(sort code default)</span>
        </span>
      );
    case 'redundant':
      return (
        <span title="The category sets the IRS code its sort code already defaults to: the override is redundant">
          {irsCode} <span className="text-amber-700">(redundant override)</span>
        </span>
      );
    case 'override':
      return defaultIrsCode == null ? (
        String(irsCode)
      ) : (
        <span title={`Overrides the sort code's default IRS code, ${defaultIrsCode}`}>
          {irsCode} <span className="text-gray-500">(override)</span>
        </span>
      );
  }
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
        {
          label: 'IRS code',
          value: (
            <IrsCodeValue
              irsCode={taxCategory.irsCode}
              defaultIrsCode={taxCategory.sortCode?.defaultIrsCode}
            />
          ),
        },
        sinceFact(taxCategory.createdAt),
      ]}
    />
  );
}
