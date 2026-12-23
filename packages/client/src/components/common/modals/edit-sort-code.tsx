import { useState, type ReactElement } from 'react';
import { Edit } from 'lucide-react';
import { useForm, type SubmitHandler } from 'react-hook-form';
import { graphql } from 'react-relay';
import { toast } from 'sonner';
import type { AddSortCodeMutationVariables } from '../../../gql/graphql.js';
import { relevantDataPicker, type MakeBoolean } from '../../../helpers/index.js';
import { useUpdateSortCode } from '../../../hooks/use-update-sort-code.js';
import { t } from '../../../i18n/index.js';
import type { EditSortCodeQuery } from '../../../relay/__generated__/EditSortCodeQuery.graphql.js';
import { useFormQuery } from '../../../relay/form-query.js';
import { AccounterSpinner } from '../../ui/accounter-spinner.js';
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
        <Button variant="outline" size="icon">
          <Edit />
        </Button>
      </DialogTrigger>
      <DialogContent className="w-[400px] max-w-screen-md">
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

  if (!sortCode && !fetching) {
    toast.error(t('Error'), {
      description: t("Couldn't find sort code"),
    });
  }

  return fetching ? (
    <AccounterSpinner />
  ) : sortCode ? (
    <EditSortCodeForm sortCode={sortCode} close={close} onAdd={onAdd} />
  ) : (
    <div>{t('Sort code not found')}</div>
  );
}

export type EditSortCodeVariables = Partial<Omit<AddSortCodeMutationVariables, 'key'>> &
  Pick<AddSortCodeMutationVariables, 'key'>;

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
        <div className="flex flex-col gap-4 my-4">
          <ModifySortCodeFields isInsert={false} formManager={useFormManager} />
        </div>

        <div className="flex justify-end mt-4">
          <Button type="submit" disabled={updatingInProcess}>
            {t('Update')}
          </Button>
        </div>
      </form>
    </Form>
  );
}
