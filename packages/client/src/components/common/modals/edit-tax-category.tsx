import { useState, type ReactElement } from 'react';
import { Edit } from 'lucide-react';
import { graphql } from 'react-relay';
import { t } from '../../../i18n/index.js';
import type { EditTaxCategoryQuery } from '../../../relay/__generated__/EditTaxCategoryQuery.graphql.js';
import { useFormQuery } from '../../../relay/form-query.js';
import { AccounterSpinner } from '../../ui/accounter-spinner.js';
import { Alert, AlertDescription, AlertTitle } from '../../ui/alert.js';
import { Button } from '../../ui/button.js';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../ui/dialog.js';
import { TaxCategoryForm } from '../forms/tax-category-form.js';

const editTaxCategoryQuery = graphql`
  query EditTaxCategoryQuery($id: UUID!) {
    taxCategory(id: $id) {
      id
      ...taxCategoryForm_taxCategory @relay(mask: false)
    }
  }
`;

export function EditTaxCategory({
  taxCategoryId,
  onAdd,
}: {
  taxCategoryId: string;
  onAdd?: (taxCategoryId: string) => void;
}): ReactElement {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="icon" aria-label={t('Edit Tax Category')}>
          <Edit />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('Edit Tax Category')}</DialogTitle>
        </DialogHeader>
        <ModalContent taxCategoryId={taxCategoryId} close={() => setOpen(false)} onAdd={onAdd} />
      </DialogContent>
    </Dialog>
  );
}

type ModalContentProps = {
  close: () => void;
  onAdd?: (taxCategoryId: string) => void;
  taxCategoryId: string;
};

function ModalContent({ taxCategoryId, close, onAdd }: ModalContentProps): ReactElement {
  const { data, fetching, error } = useFormQuery<EditTaxCategoryQuery>(editTaxCategoryQuery, {
    id: taxCategoryId,
  });

  if (fetching) {
    return <AccounterSpinner className="mx-auto my-8" />;
  }

  const taxCategory = data?.taxCategory;

  if (error || !taxCategory) {
    return (
      <Alert variant="destructive">
        <AlertTitle>{t('Error')}</AlertTitle>
        <AlertDescription>{t("Couldn't load the tax category.")}</AlertDescription>
      </Alert>
    );
  }

  return (
    <TaxCategoryForm
      taxCategory={taxCategory}
      onCancel={close}
      onSaved={id => {
        onAdd?.(id);
        close();
      }}
    />
  );
}
