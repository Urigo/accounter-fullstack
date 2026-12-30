import { useEffect, type ReactElement } from 'react';
import { useForm, useWatch, type SubmitHandler } from 'react-hook-form';
import { graphql } from 'react-relay';
import type { UpdateDocumentFieldsInput } from '../../../gql/schema-types.js';
import { relevantDataPicker, type MakeBoolean } from '../../../helpers/form.js';
import { useUpdateDocument } from '../../../hooks/use-update-document.js';
import type { EditDocumentQuery } from '../../../relay/__generated__/EditDocumentQuery.graphql.js';
import { useFormQuery } from '../../../relay/form-query.js';
import { FormPanelForm, FormPanelPlaceholder } from '../form-panel/index.js';
import { DocumentScan } from './document-scan.js';
import { ModifyDocumentFields } from './modify-document-fields.js';

/**
 * Objects the tables read too (amounts, parties) are selected with the fields those read: the
 * answer goes into the store they share, and one they do not know yet must not arrive half filled.
 */
const editDocumentQuery = graphql`
  query EditDocumentQuery($documentId: UUID!) {
    documentById(documentId: $documentId) {
      __typename
      id
      image
      file
      documentType
      description
      remarks
      ... on FinancialDocument {
        vat {
          raw
          formatted
          currency
        }
        serialNumber
        date
        amount {
          raw
          formatted
          currency
        }
        debtor {
          id
          name
          ... on LtdFinancialEntity {
            country {
              id
              code
            }
          }
        }
        creditor {
          id
          name
          ... on LtdFinancialEntity {
            country {
              id
              code
            }
          }
        }
        vatReportDateOverride
        noVatAmount
        allocationNumber
        exchangeRateOverride
      }
      ... on Unprocessed {
        vat {
          raw
          formatted
          currency
        }
        serialNumber
        date
        amount {
          raw
          formatted
          currency
        }
        debtor {
          id
          name
          ... on LtdFinancialEntity {
            country {
              id
              code
            }
          }
        }
        creditor {
          id
          name
          ... on LtdFinancialEntity {
            country {
              id
              code
            }
          }
        }
        vatReportDateOverride
        noVatAmount
        allocationNumber
        exchangeRateOverride
      }
      ... on OtherDocument {
        vat {
          raw
          formatted
          currency
        }
        serialNumber
        date
        amount {
          raw
          formatted
          currency
        }
        debtor {
          id
          name
          ... on LtdFinancialEntity {
            country {
              id
              code
            }
          }
        }
        creditor {
          id
          name
          ... on LtdFinancialEntity {
            country {
              id
              code
            }
          }
        }
        vatReportDateOverride
        noVatAmount
        allocationNumber
        exchangeRateOverride
      }
    }
  }
`;

interface Props {
  documentId: string;
  onDone: () => void;
  onChange: () => void;
}

export const EditDocument = ({ documentId, onDone, onChange }: Props): ReactElement => {
  const { data, fetching } = useFormQuery<EditDocumentQuery>(editDocumentQuery, { documentId });
  const document = data?.documentById;

  return document ? (
    <EditDocumentForm document={document} onDone={onDone} onChange={onChange} />
  ) : (
    <FormPanelPlaceholder failed={!fetching} />
  );
};

function EditDocumentForm({
  document,
  onDone,
  onChange,
}: Omit<Props, 'documentId'> & {
  document: NonNullable<EditDocumentQuery['response']['documentById']>;
}): ReactElement {
  const formManager = useForm<UpdateDocumentFieldsInput>({
    defaultValues: {
      ...document,
      debtorId: document.debtor?.id,
      creditorId: document.creditor?.id,
    },
  });
  const {
    control,
    formState: { dirtyFields },
    setValue,
  } = formManager;

  const { updateDocument, fetching: saving } = useUpdateDocument();

  const onSubmit: SubmitHandler<UpdateDocumentFieldsInput> = async data => {
    const fields = relevantDataPicker(data, dirtyFields as MakeBoolean<typeof data>);
    // An amount the document does not have can still hold a currency: the amount field registers
    // one, and the effect below copies it onto the VAT. react-hook-form may count that as a
    // change, and the server refuses an amount with no number. There is nothing to save in it.
    for (const key of ['amount', 'vat'] as const) {
      if (fields?.[key] && typeof fields[key].raw !== 'number') {
        delete fields[key];
      }
    }
    if (fields && Object.keys(fields).length > 0) {
      const updated = await updateDocument({ documentId: document.id, fields });
      if (!updated) {
        // The hook has reported it: the form stays open with what was entered.
        return;
      }
      onChange();
    }
    onDone();
  };

  const amountCurrency = useWatch({ control, name: 'amount.currency' });

  // auto update vat currency according to amount currency
  useEffect(() => {
    setValue('vat.currency', amountCurrency);
  }, [setValue, amountCurrency]);

  return (
    <FormPanelForm
      form={formManager}
      onSubmit={onSubmit}
      saving={saving}
      aside={<DocumentScan image={document.image} file={document.file} />}
    >
      <ModifyDocumentFields document={document} formManager={formManager} />
    </FormPanelForm>
  );
}
