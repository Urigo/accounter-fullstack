import { useMemo, useState, type ReactElement } from 'react';
import { useGetTaxCategories } from '../../../hooks/use-get-tax-categories.js';
import { t } from '../../../i18n/index.js';
import { InsertTaxCategory, type CreatedTaxCategory } from '../modals/insert-tax-category.js';
import { ComboBox, type ComboBoxProps } from './combo-box.js';

type Option = ComboBoxProps['data'][number];

type KnownTaxCategory = { id: string; name: string } | null | undefined;

export type TaxCategorySelectProps = Omit<
  ComboBoxProps,
  'data' | 'onChange' | 'onCreate' | 'createLabel'
> & {
  onChange: (taxCategoryId: string | null) => void;
  /**
   * Offers to create a tax category named after the search text when no tax category matches it.
   * The new tax category is selected once created. Defaults to true.
   */
  creatable?: boolean;
  /** Options listed above the tax categories, e.g. a "use the default" entry. */
  leadingOptions?: Option[];
  /**
   * Tax categories to keep selectable (and labelled) when the list lacks them: while it loads, or
   * for a current value that is no longer offered (an inactive tax category).
   */
  knownTaxCategories?: KnownTaxCategory[];
};

/**
 * General, reusable tax category selector.
 *
 * Fetches the tax categories and renders a searchable combo box. When the search text matches no
 * tax category, it offers to create one named after it, as the counterparty selects do for
 * businesses, and selects the new tax category once it is created.
 */
export function TaxCategorySelect({
  onChange,
  creatable = true,
  leadingOptions,
  knownTaxCategories,
  disabled,
  placeholder = creatable ? t('Search or create a tax category') : t('Scroll to see all options'),
  ...comboBoxProps
}: TaxCategorySelectProps): ReactElement {
  const { selectableTaxCategories, fetching, refresh } = useGetTaxCategories();
  const [newTaxCategoryName, setNewTaxCategoryName] = useState<string | null>(null);
  // Shown until the refreshed list includes it, so the selection is labelled right away.
  const [created, setCreated] = useState<CreatedTaxCategory | null>(null);

  const options = useMemo(() => {
    const list = [...(leadingOptions ?? []), ...selectableTaxCategories];
    for (const taxCategory of [...(knownTaxCategories ?? []), created]) {
      if (taxCategory && !list.some(option => option.value === taxCategory.id)) {
        list.push({ value: taxCategory.id, label: taxCategory.name });
      }
    }
    return list;
  }, [leadingOptions, selectableTaxCategories, knownTaxCategories, created]);

  return (
    <>
      <ComboBox
        {...comboBoxProps}
        data={options}
        onChange={onChange}
        placeholder={placeholder}
        // Disabled only while there is nothing to offer, so refreshing after a creation (or any
        // refetch) does not flash the select disabled.
        disabled={disabled || (fetching && options.length === 0)}
        onCreate={creatable ? setNewTaxCategoryName : undefined}
        createLabel={search => t('Create tax category "{search}"', { search })}
      />
      {creatable && (
        <InsertTaxCategory
          showTrigger={false}
          open={newTaxCategoryName !== null}
          onOpenChange={open => {
            if (!open) {
              setNewTaxCategoryName(null);
            }
          }}
          defaultName={newTaxCategoryName ?? undefined}
          onAdd={(taxCategoryId, taxCategory) => {
            setCreated(taxCategory);
            refresh();
            onChange(taxCategoryId);
          }}
        />
      )}
    </>
  );
}
