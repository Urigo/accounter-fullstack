import { useState, type ReactElement } from 'react';
import { Edit } from 'lucide-react';
import { useForm, type SubmitHandler } from 'react-hook-form';
import { graphql } from 'react-relay';
import { relevantDataPicker, type MakeBoolean } from '../../../helpers/index.js';
import { useUpdateSortCode } from '../../../hooks/use-update-sort-code.js';
import { t } from '../../../i18n/index.js';
import type { EditSortCodeQuery } from '../../../relay/__generated__/EditSortCodeQuery.graphql.js';
import type { UseAddSortCodeMutation } from '../../../relay/__generated__/UseAddSortCodeMutation.graphql.js';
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
import { Form } from '../../ui/form.js';
import { ModifySortCodeFields } from '../forms/index.js';

const editSortCodeQuery = graphql`
  query EditSortCodeQuery($key: Int!, $ownerId: String!) {
    sortCode(key: $key, ownerId: $ownerId) {
      id
      key
      name
      defaultIrsCode
      taxTreatment
    }
  }
`;

export function EditSortCode({
  sortCodeKey,
  ownerId,
  onAdd,
}: {
  sortCodeKey: number;
  ownerId: string;
  onAdd?: (sortCodeKey: number) => void;
}): ReactElement {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="icon" aria-label={t('Edit Sort Code')}>
          <Edit />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('Edit Sort Code')}</DialogTitle>
        </DialogHeader>
        <ModalContent
          sortCodeKey={sortCodeKey}
          ownerId={ownerId}
          close={() => setOpen(false)}
          onAdd={onAdd}
        />
      </DialogContent>
    </Dialog>
  );
}

type ModalContentProps = {
  close: () => void;
  onAdd?: (sortCodeKey: number) => void;
  sortCodeKey: number;
  ownerId: string;
};

function ModalContent({ sortCodeKey, ownerId, close, onAdd }: ModalContentProps): ReactElement {
  const { data, fetching } = useFormQuery<EditSortCodeQuery>(editSortCodeQuery, {
    key: sortCodeKey,
    ownerId,
  });

  const sortCode = data?.sortCode;

  if (fetching) {
    return <AccounterSpinner className="mx-auto my-8" />;
  }

  if (!sortCode) {
    return (
      <Alert variant="destructive">
        <AlertTitle>{t('Error')}</AlertTitle>
        <AlertDescription>{t("Couldn't find sort code")}</AlertDescription>
      </Alert>
    );
  }

  return <EditSortCodeForm sortCode={sortCode} close={close} onAdd={onAdd} />;
}

export type EditSortCodeVariables = Partial<Omit<UseAddSortCodeMutation['variables'], 'key'>> &
  Pick<UseAddSortCodeMutation['variables'], 'key'>;

type EditSortCodeFormProps = {
  close: () => void;
  onAdd?: (sortCodeKey: number) => void;
  sortCode: NonNullable<EditSortCodeQuery['response']['sortCode']>;
};

function EditSortCodeForm({ sortCode, close, onAdd }: EditSortCodeFormProps): ReactElement {
  const useFormManager = useForm<EditSortCodeVariables>({
    defaultValues: sortCode as EditSortCodeVariables,
  });
  const {
    handleSubmit,
    formState: { dirtyFields: dirtyBusinessFields },
  } = useFormManager;

  const { updateSortCode, fetching: updatingInProcess } = useUpdateSortCode();

  const onSubmit: SubmitHandler<EditSortCodeVariables> = ({ key: _, ...fields }) => {
    const dataToUpdate = {
      ...relevantDataPicker(fields, dirtyBusinessFields as MakeBoolean<typeof fields>),
    };
    // a cleared tax treatment is sent as null, which the picker would drop
    if (dirtyBusinessFields.taxTreatment) {
      dataToUpdate.taxTreatment = fields.taxTreatment ?? null;
    }
    if (Object.keys(dataToUpdate).length > 0) {
      let defaultIrsCode: number | undefined = undefined;
      if (dataToUpdate.defaultIrsCode) {
        const code = dataToUpdate.defaultIrsCode;
        const parsed = Number(code);
        if (!Number.isInteger(parsed) || parsed < 2 || parsed > 9999) {
          throw new Error(t('Invalid IRS code: {code}', { code }));
        }
        defaultIrsCode = parsed;
      }
      updateSortCode({
        fields: { ...dataToUpdate, defaultIrsCode },
        key: sortCode.key,
      }).then(res => {
        if (res) {
          onAdd?.(sortCode.key);
          close();
        }
      });
    }
  };

  return (
    <Form {...useFormManager}>
      <form onSubmit={handleSubmit(onSubmit)}>
        <div className="flex flex-col gap-5">
          <ModifySortCodeFields isInsert={false} formManager={useFormManager} />
        </div>

        <div className="mt-6 flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={close}>
            {t('Cancel')}
          </Button>
          <Button
            type="submit"
            disabled={updatingInProcess || Object.keys(dirtyBusinessFields).length === 0}
          >
            {t('Save')}
          </Button>
        </div>
      </form>
    </Form>
  );
}
