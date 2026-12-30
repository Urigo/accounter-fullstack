import { useContext, useState, type ReactElement } from 'react';
import { useForm, type SubmitHandler } from 'react-hook-form';
import { graphql } from 'react-relay';
import { UserContext } from '@/providers/index.js';
import type { UpdateTaxCategoryInput } from '../../../gql/schema-types.js';
import { useUnsavedChangesGuard } from '../../../hooks/use-unsaved-changes-guard.js';
import { useUpdateTaxCategory } from '../../../hooks/use-update-tax-category.js';
import { t } from '../../../i18n/index.js';
import type { taxCategoryForm_taxCategory$data } from '../../../relay/__generated__/taxCategoryForm_taxCategory.graphql.js';
import { Button } from '../../ui/button.js';
import { Form } from '../../ui/form.js';
import { ModifyTaxCategoryFields } from './modify-tax-category-fields.js';

/**
 * The fields the form shows. Whoever shows the form spreads this with `@relay(mask: false)` and hands
 * the fields over: the edit dialog's form must not follow the store (`useFormQuery`), as it would if
 * it read them itself with `useFragment`.
 */
export const taxCategoryFormFragment = graphql`
  fragment taxCategoryForm_taxCategory on TaxCategory {
    id
    ownerId
    name
    sortCode {
      id
      key
      name
    }
    irsCode
    taxExcluded
    revalueAtYearEnd
    isActive
  }
`;

export type TaxCategoryFormData = Omit<taxCategoryForm_taxCategory$data, ' $fragmentType'>;

type TaxCategoryFormProps = {
  taxCategory: TaxCategoryFormData;
  /** Called with the saved tax category's id once the update succeeded. */
  onSaved?: (taxCategoryId: string) => void;
  /** Offers a Cancel button next to Save, for a form in a dialog. */
  onCancel?: () => void;
  /** Shows the values without letting them be edited, and offers no way to save. */
  readOnly?: boolean;
};

export function TaxCategoryForm({
  taxCategory,
  onSaved,
  onCancel,
  readOnly = false,
}: TaxCategoryFormProps): ReactElement {
  const storedValues: UpdateTaxCategoryInput = {
    sortCode: taxCategory.sortCode?.key,
    name: taxCategory.name,
    irsCode: taxCategory.irsCode,
    taxExcluded: taxCategory.taxExcluded,
    revalueAtYearEnd: taxCategory.revalueAtYearEnd,
    isActive: taxCategory.isActive,
  };
  // `values` re-seeds the form when the stored values change under it (a save, followed by the
  // page reloading the category): the fields show what is stored and none is marked as edited.
  // react-hook-form deep-compares it, so an unrelated re-render keeps what the user typed.
  const useFormManager = useForm<UpdateTaxCategoryInput>({
    defaultValues: storedValues,
    values: storedValues,
  });
  const { handleSubmit, formState } = useFormManager;
  useUnsavedChangesGuard(
    formState.isDirty,
    t('You have unsaved changes in the tax category. Discard them and leave?'),
  );
  const [fetching, setFetching] = useState(false);

  const { userContext } = useContext(UserContext);

  const { updateTaxCategory, fetching: updatingInProcess } = useUpdateTaxCategory();

  const onSubmit: SubmitHandler<UpdateTaxCategoryInput> = fields => {
    fields.sortCode &&= parseInt(fields.sortCode.toString());
    return updateTaxCategory({ fields, taxCategoryId: taxCategory.id }).then(res => {
      if (fields.irsCode != null && res?.irsCode === null) {
        // The server does not store a code that repeats the sort code's default: show it as inherited
        useFormManager.resetField('irsCode', { defaultValue: null });
      }
      if (res?.id) {
        onSaved?.(res.id);
      }
    });
  };

  return (
    <Form {...useFormManager}>
      {/* No Update button, but Enter in a field could still submit a form. */}
      <form onSubmit={readOnly ? event => event.preventDefault() : handleSubmit(onSubmit)}>
        {/* A disabled fieldset disables every control inside it, the custom ones included. */}
        <fieldset disabled={readOnly} className="min-w-0">
          <div className="flex flex-col gap-5">
            <ModifyTaxCategoryFields
              isInsert={false}
              formManager={useFormManager}
              setFetching={setFetching}
              ownerId={taxCategory.ownerId ?? userContext?.context.adminBusinessId}
              readOnly={readOnly}
            />
          </div>
        </fieldset>

        {!readOnly && (
          <div className="mt-6 flex justify-end gap-3">
            {onCancel && (
              <Button type="button" variant="outline" onClick={onCancel}>
                {t('Cancel')}
              </Button>
            )}
            <Button type="submit" disabled={updatingInProcess || fetching}>
              {t('Save')}
            </Button>
          </div>
        )}
      </form>
    </Form>
  );
}
