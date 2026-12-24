import { useContext, useState, type ReactElement } from 'react';
import { useForm, type SubmitHandler, type UseFormReturn } from 'react-hook-form';
import { UserContext } from '@/providers/index.js';
import type { InsertTaxCategoryInput, UpdateTaxCategoryInput } from '../../../gql/schema-types.js';
import { useInsertTaxCategory } from '../../../hooks/use-insert-tax-category.js';
import { t } from '../../../i18n/index.js';
import { Button } from '../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../ui/dialog.js';
import { Form } from '../../ui/form.js';
import { ModifyTaxCategoryFields } from '../forms/modify-tax-category-fields.js';

export type CreatedTaxCategory = { id: string; name: string };

type InsertTaxCategoryProps = {
  onAdd?: (taxCategoryId: string, taxCategory: CreatedTaxCategory) => void;
  /** Pre-fills the name field, e.g. with the search text of a tax category select */
  defaultName?: string;
  /** Controls the dialog from outside. Without it the dialog keeps its own state. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Renders the "Add Tax Category" trigger button. Defaults to true. */
  showTrigger?: boolean;
};

export function InsertTaxCategory({
  onAdd,
  defaultName,
  open: controlledOpen,
  onOpenChange,
  showTrigger = true,
}: InsertTaxCategoryProps): ReactElement {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = (next: boolean) => {
    setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {showTrigger && (
        <DialogTrigger asChild>
          <Button>{t('Add Tax Category')}</Button>
        </DialogTrigger>
      )}
      {/* The dialog may be opened from inside other clickable rows or forms: keep its events in. */}
      <DialogContent className="w-[90vw] max-w-screen-md" onClick={e => e.stopPropagation()}>
        <DialogHeader>
          <DialogTitle>{t('Add New Tax Category')}</DialogTitle>
        </DialogHeader>
        <CreateTaxCategoryForm
          close={() => setOpen(false)}
          onAdd={onAdd}
          defaultName={defaultName}
        />
      </DialogContent>
    </Dialog>
  );
}

type CreateTaxCategoryFormProps = {
  close: () => void;
  onAdd?: (taxCategoryId: string, taxCategory: CreatedTaxCategory) => void;
  defaultName?: string;
};

function CreateTaxCategoryForm({
  close,
  onAdd,
  defaultName,
}: CreateTaxCategoryFormProps): ReactElement {
  // The dialog content unmounts on close, so the default name is read afresh on every open.
  const formManager = useForm<InsertTaxCategoryInput>({
    defaultValues: defaultName ? { name: defaultName } : {},
  });
  const { handleSubmit } = formManager;
  const [fetching, setFetching] = useState(false);

  const { userContext } = useContext(UserContext);

  const { insertTaxCategory, fetching: addingInProcess } = useInsertTaxCategory();

  const onSubmit: SubmitHandler<InsertTaxCategoryInput> = data => {
    data.sortCode &&= parseInt(data.sortCode.toString());
    insertTaxCategory({ fields: data }).then(res => {
      if (res?.id) {
        onAdd?.(res.id, res);
        close();
      }
    });
  };

  return (
    <Form {...formManager}>
      <form
        onSubmit={event => {
          // The dialog is portaled out of the DOM, but React still bubbles its submit event up the
          // component tree, into any form the select that opened it sits in.
          event.stopPropagation();
          return handleSubmit(onSubmit)(event);
        }}
      >
        <div className="flex flex-col gap-4 my-4">
          <ModifyTaxCategoryFields
            isInsert
            formManager={
              formManager as UseFormReturn<UpdateTaxCategoryInput, unknown, UpdateTaxCategoryInput>
            }
            setFetching={setFetching}
            ownerId={userContext?.context.adminBusinessId}
          />
        </div>

        <div className="flex justify-end mt-4">
          <Button type="submit" disabled={addingInProcess || fetching}>
            {t('Add Tax Category')}
          </Button>
        </div>
      </form>
    </Form>
  );
}
