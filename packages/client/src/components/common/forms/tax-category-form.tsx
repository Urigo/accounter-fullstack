import { useContext, useEffect, useState, type ReactElement } from 'react';
import { useForm, type SubmitHandler } from 'react-hook-form';
import { UserContext } from '@/providers/index.js';
import {
  TaxCategoryFormFieldsFragmentDoc,
  type UpdateTaxCategoryInput,
} from '../../../gql/graphql.js';
import { getFragmentData, type FragmentType } from '../../../gql/index.js';
import { useUpdateTaxCategory } from '../../../hooks/use-update-tax-category.js';
import { Button } from '../../ui/button.js';
import { Form } from '../../ui/form.js';
import { ModifyTaxCategoryFields } from './modify-tax-category-fields.js';

// eslint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  fragment TaxCategoryFormFields on TaxCategory {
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
    isActive
  }
`;

type TaxCategoryFormProps = {
  data: FragmentType<typeof TaxCategoryFormFieldsFragmentDoc>;
  /** Called with the saved tax category's id once the update succeeded. */
  onSaved?: (taxCategoryId: string) => void;
  /** Shows the values without letting them be edited, and offers no way to save. */
  readOnly?: boolean;
};

export function TaxCategoryForm({
  data,
  onSaved,
  readOnly = false,
}: TaxCategoryFormProps): ReactElement {
  const taxCategory = getFragmentData(TaxCategoryFormFieldsFragmentDoc, data);

  const storedValues: UpdateTaxCategoryInput = {
    sortCode: taxCategory.sortCode?.key,
    name: taxCategory.name,
    irsCode: taxCategory.irsCode,
    taxExcluded: taxCategory.taxExcluded,
    isActive: taxCategory.isActive,
  };
  const useFormManager = useForm<UpdateTaxCategoryInput>({ defaultValues: storedValues });
  const { handleSubmit, reset } = useFormManager;

  // The form seeds its defaults once. When the stored values change under it (a save, followed by
  // the page reloading the category), take them as the new baseline: the fields show what is
  // stored and none is marked as edited. Keyed on the values, so an unrelated re-render keeps
  // what the user typed.
  useEffect(() => {
    reset(storedValues);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- storedValues is built from the deps
  }, [
    reset,
    taxCategory.sortCode?.key,
    taxCategory.name,
    taxCategory.irsCode,
    taxCategory.taxExcluded,
    taxCategory.isActive,
  ]);
  const [fetching, setFetching] = useState(false);

  const { userContext } = useContext(UserContext);

  const { updateTaxCategory, fetching: updatingInProcess } = useUpdateTaxCategory();

  const onSubmit: SubmitHandler<UpdateTaxCategoryInput> = fields => {
    fields.sortCode &&= parseInt(fields.sortCode.toString());
    return updateTaxCategory({ fields, taxCategoryId: taxCategory.id }).then(res => {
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
          <div className="flex flex-col gap-4 my-4">
            <ModifyTaxCategoryFields
              isInsert={false}
              formManager={useFormManager}
              setFetching={setFetching}
              ownerId={taxCategory.ownerId ?? userContext?.context.adminBusinessId}
            />
          </div>
        </fieldset>

        {!readOnly && (
          <div className="flex justify-end mt-4">
            <Button type="submit" disabled={updatingInProcess || fetching}>
              Update
            </Button>
          </div>
        )}
      </form>
    </Form>
  );
}
