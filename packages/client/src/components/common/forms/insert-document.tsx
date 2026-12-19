import { useEffect, type ReactElement } from 'react';
import { useForm, type SubmitHandler } from 'react-hook-form';
import { toast } from 'sonner';
import { Currency, DocumentType, type InsertDocumentInput } from '../../../gql/graphql.js';
import { useInsertDocument } from '../../../hooks/use-insert-document.js';
import { t } from '../../../i18n/index.js';
import { Form } from '../../ui/form.js';
import { SimpleGrid } from '../index.js';
import { ModifyDocumentFields } from './modify-document-fields.js';

type Props = {
  chargeId: string;
  onChange: () => void;
  closeModal?: () => void;
};

export const InsertDocument = ({ chargeId, onChange, closeModal }: Props): ReactElement => {
  const formManager = useForm<InsertDocumentInput>();
  const {
    handleSubmit,
    formState: { dirtyFields },
    setValue,
    watch,
  } = formManager;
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
    <div className="px-5 w-max h-max justify-items-center">
      <Form {...formManager}>
        <form onSubmit={handleSubmit(onSubmit)}>
          <SimpleGrid cols={5}>
            <ModifyDocumentFields formManager={formManager} defaultCurrency={Currency.Ils} />
          </SimpleGrid>
          <div className="flex justify-center gap-5 mt-5">
            <button
              type="submit"
              className=" text-white bg-indigo-500 border-0 py-2 px-8 focus:outline-hidden hover:bg-indigo-600 rounded-sm text-lg"
              disabled={fetching || Object.keys(dirtyFields).length === 0}
            >
              {t('Accept')}
            </button>
            <button
              type="button"
              className=" text-white bg-rose-500 border-0 py-2 px-8 focus:outline-hidden hover:bg-rose-600 rounded-sm text-lg"
              onClick={closeModal}
            >
              {t('Cancel')}
            </button>
          </div>
        </form>
      </Form>
    </div>
  );
};
