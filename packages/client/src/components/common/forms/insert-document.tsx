import { useEffect, type ReactElement } from 'react';
import { useForm, type SubmitHandler } from 'react-hook-form';
import { toast } from 'sonner';
import { Currency, DocumentType } from '../../../gql/graphql.js';
import type { InsertDocumentInput } from '../../../gql/schema-types.js';
import { useInsertDocument } from '../../../hooks/use-insert-document.js';
import { t } from '../../../i18n/index.js';
import { FormPanelForm } from '../form-panel/index.js';
import { ModifyDocumentFields } from './modify-document-fields.js';

type Props = {
  chargeId: string;
  onChange: () => void;
  closeModal?: () => void;
};

export const InsertDocument = ({ chargeId, onChange, closeModal }: Props): ReactElement => {
  const formManager = useForm<InsertDocumentInput>();
  const { setValue, watch } = formManager;
  const { insertDocument, fetching } = useInsertDocument();
  const onSubmit: SubmitHandler<InsertDocumentInput> = async data => {
    if (data && Object.keys(data).length > 0) {
      if (data.vat) {
        if (!data.amount?.currency) {
          toast.error(t('Error'), {
            description: t("Couldn't figure out the currency of the document"),
          });
          return;
        }
        data.vat.currency = data.amount.currency;
      }
      data.documentType ??= DocumentType.Unprocessed;
      // Close only once the insert has landed: closing first unmounts this form (the host drops the
      // charge id) while the mutation is still in flight, and the host is left showing a charge
      // without the document it just gained.
      const inserted = await insertDocument({
        record: { ...data, chargeId },
      });
      if (!inserted) {
        // The insert failed (the hook has already reported it) — keep the form open with the
        // entered values so it can be retried, and don't claim the charge changed.
        return;
      }
      onChange?.();
      closeModal?.();
    }
  };

  const currency = watch('amount.currency');

  // auto update vat currency according to amount currency
  useEffect(() => {
    setValue('vat.currency', currency);
  }, [setValue, currency]);

  return (
    <FormPanelForm
      form={formManager}
      onSubmit={onSubmit}
      saving={fetching}
      submitLabel={t('Add document')}
    >
      <ModifyDocumentFields formManager={formManager} defaultCurrency={Currency.Ils} />
    </FormPanelForm>
  );
};
