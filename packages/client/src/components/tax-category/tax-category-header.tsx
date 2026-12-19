import type { ReactElement } from 'react';
import { ArrowDown01 } from 'lucide-react';
import { graphql, useFragment } from 'react-relay';
import { getIrsCodeSource } from '../../helpers/irs-codes.js';
import { t } from '../../i18n/index.js';
import type { TaxCategoryHeader_taxCategory$key } from '../../relay/__generated__/TaxCategoryHeader_taxCategory.graphql.js';
import {
  activeStatusBadge,
  EntityPageHeader,
  sinceFact,
  type EntityPageHeaderBadge,
} from '../financial-entity/entity-page-header.js';

const taxCategoryFragment = graphql`
  fragment TaxCategoryHeader_taxCategory on TaxCategory {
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
        <span title={t("Derived from the sort code's default IRS code")}>
          {defaultIrsCode} <span className="text-gray-500">{t('(sort code default)')}</span>
        </span>
      );
    case 'redundant':
      return (
        <span
          title={t(
            'The category sets the IRS code its sort code already defaults to: the override is redundant',
          )}
        >
          {irsCode} <span className="text-amber-700">{t('(redundant override)')}</span>
        </span>
      );
    case 'override':
      return defaultIrsCode == null ? (
        String(irsCode)
      ) : (
        <span
          title={t("Overrides the sort code's default IRS code, {code}", { code: defaultIrsCode })}
        >
          {irsCode} <span className="text-gray-500">{t('(override)')}</span>
        </span>
      );
  }
}

interface Props {
  taxCategory: TaxCategoryHeader_taxCategory$key;
}

export function TaxCategoryHeader({ taxCategory: taxCategoryKey }: Props): ReactElement {
  const taxCategory = useFragment(taxCategoryFragment, taxCategoryKey);

  const badges: EntityPageHeaderBadge[] = [
    { label: t('Tax category'), variant: 'outline' },
    activeStatusBadge(taxCategory.isActive),
  ];
  if (taxCategory.taxExcluded) badges.push({ label: t('Tax excluded'), variant: 'outline' });
  if (taxCategory.revalueAtYearEnd)
    badges.push({ label: t('Revalued at year-end'), variant: 'outline' });

  return (
    <EntityPageHeader
      icon={ArrowDown01}
      title={taxCategory.name}
      badges={badges}
      subtitle={t('Tax category ID: {id}', { id: taxCategory.id })}
      facts={[
        {
          label: t('Sort code'),
          value: taxCategory.sortCode ? (
            <SortCodeValue sortCode={taxCategory.sortCode} />
          ) : (
            NO_VALUE
          ),
        },
        {
          label: t('IRS code'),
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
