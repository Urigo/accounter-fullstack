import { useEffect, useState, type ReactElement } from 'react';
import { useForm, type SubmitHandler } from 'react-hook-form';
import { graphql } from 'react-relay';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button.js';
import { Label } from '@/components/ui/label.js';
import type { UpdateDocumentFieldsInput } from '../../../gql/graphql.js';
import { relevantDataPicker, type MakeBoolean } from '../../../helpers/form.js';
import { useUpdateDocument } from '../../../hooks/use-update-document.js';
import { t } from '../../../i18n/index.js';
import type { EditDocumentQuery } from '../../../relay/__generated__/EditDocumentQuery.graphql.js';
import { useFormQuery } from '../../../relay/form-query.js';
import { AccounterSpinner } from '../../ui/accounter-spinner.js';
import { Form } from '../../ui/form.js';
import { DocumentImageDrawer, SimpleGrid } from '../index.js';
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
  const { data: documentData, fetching: fetchingDocument } = useFormQuery<EditDocumentQuery>(
    editDocumentQuery,
    { documentId },
  );

  const document = documentData?.documentById;
  const formManager = useForm<UpdateDocumentFieldsInput>({ defaultValues: { ...document } });
  const {
    handleSubmit,
    formState: { dirtyFields },
    setValue,
    watch,
  } = formManager;
  const [openImage, setOpenImage] = useState<boolean>(false);

  const { updateDocument, fetching } = useUpdateDocument();

  const onSubmit: SubmitHandler<UpdateDocumentFieldsInput> = data => {
    if (!document) {
      return;
    }

    const dataToUpdate = relevantDataPicker(data, dirtyFields as MakeBoolean<typeof data>);
    onDone?.();
    if (dataToUpdate && Object.keys(dataToUpdate).length > 0) {
      updateDocument({
        documentId,
        fields: dataToUpdate,
      }).then(onChange);
    }
  };

  const amountCurrency = watch('amount.currency');

  // auto update vat currency according to amount currency
  useEffect(() => {
    setValue('vat.currency', amountCurrency);
  }, [setValue, amountCurrency]);

  return (
    <div className="flex flex-row">
      {fetchingDocument && <AccounterSpinner className="my-5 self-center" />}
      {!fetchingDocument && document && (
        <>
          <div className="px-5 w-4/5 h-max justify-items-center">
            <Form {...formManager}>
              <form onSubmit={handleSubmit(onSubmit)}>
                <SimpleGrid cols={4}>
                  <ModifyDocumentFields document={document} formManager={formManager} />

                  <div className="space-y-2">
                    <Label htmlFor="file">{t('File')}</Label>
                    <Link
                      to={document?.file?.toString() || ''}
                      target="_blank"
                      rel="noreferrer"
                      className="flex flex-col items-center justify-center mt-5"
                    >
                      <Button variant="outline" className="w-full mb-2">
                        {t('Open File')}
                      </Button>
                    </Link>
                  </div>
                </SimpleGrid>
                <div className="flex justify-center mt-5">
                  <Button
                    type="submit"
                    variant="default"
                    disabled={fetching || Object.keys(dirtyFields).length === 0}
                  >
                    {t('Save')}
                  </Button>
                </div>
              </form>
            </Form>
          </div>
          <div className=" w-1/5 h-max flex flex-col pe-5">
            <div className="flex justify-center">
              {/* Mantine's `Image` added placeholder handling this call site never asked for,
                  but it also sized the scan: its `.image` rule is `display:block; width:100%`
                  and its default props are `width="100%" height="auto"`. The grey box, the
                  padding and the margin sat on the wrapper it rendered, not on the img — so
                  `max-h-fit max-w-fit` were the leftovers of the wrapper, and on a bare img
                  they are no-ops (`fit-content` on a replaced element is its intrinsic size).
                  That left a multi-megapixel scan rendering at full resolution and blowing the
                  modal out, so the width cap is explicit here now.
                  The click target is a real button — it opens the scan in a drawer, and an img
                  with an onClick is neither focusable nor keyboard-operable. */}
              <button
                type="button"
                onClick={(): void => setOpenImage(!!document.image)}
                className="w-full cursor-pointer bg-gray-300 p-5"
              >
                <img
                  alt={t('Open document scan')}
                  src={document?.image?.toString()}
                  className="block w-full h-auto"
                />
              </button>
            </div>
          </div>
          <DocumentImageDrawer
            src={document.image}
            opened={openImage}
            onClose={(): void => setOpenImage(false)}
          />
        </>
      )}
    </div>
  );
};
