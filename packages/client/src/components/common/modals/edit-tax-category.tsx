import { useState, type ReactElement } from 'react';
import { Edit } from 'lucide-react';
import { useQuery } from 'urql';
import { TaxCategoryToUpdateDocument } from '../../../gql/graphql.js';
import { t } from '../../../i18n/index.js';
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

// oxlint-disable-next-line @typescript-eslint/no-unused-expressions -- used by codegen
/* GraphQL */ `
  query TaxCategoryToUpdate($id: UUID!) {
    taxCategory(id: $id) {
      id
      ...TaxCategoryFormFields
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
        <Button variant="outline" size="icon">
          <Edit />
        </Button>
      </DialogTrigger>
      <DialogContent className="w-[400px] max-w-screen-md">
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
  const [{ data, fetching, error }] = useQuery({
    query: TaxCategoryToUpdateDocument,
    variables: {
      id: taxCategoryId,
    },
  });

  if (fetching) {
    return <AccounterSpinner />;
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
      data={taxCategory}
      onSaved={id => {
        onAdd?.(id);
        close();
      }}
    />
  );
}
