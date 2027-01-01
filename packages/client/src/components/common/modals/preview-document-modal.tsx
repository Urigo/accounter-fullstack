import { useCallback, useMemo, useState, type ComponentProps, type ReactElement } from 'react';
import { Receipt } from 'lucide-react';
import { graphql } from 'react-relay';
import { getDocumentNameFromType } from '@/helpers/index.js';
import { DocumentType } from '../../../gql/schema-types.js';
import type { CountryCode } from '../../../helpers/countries.js';
import { t } from '../../../i18n/index.js';
import type { PreviewDocumentModal_client$data } from '../../../relay/__generated__/PreviewDocumentModal_client.graphql.js';
import type { PreviewDocumentModal_draft$data } from '../../../relay/__generated__/PreviewDocumentModal_draft.graphql.js';
import type { PreviewDocumentModalByChargeQuery } from '../../../relay/__generated__/PreviewDocumentModalByChargeQuery.graphql.js';
import type { PreviewDocumentModalByDocumentQuery } from '../../../relay/__generated__/PreviewDocumentModalByDocumentQuery.graphql.js';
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
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip.js';
import { GenerateDocument } from '../documents/issue-document/index.js';
import type {
  DocumentClient,
  PreviewDocumentInput,
} from '../forms/issue-document/types/document.js';

/** The client as the issue form fills it in; spread with `@relay(mask: false)`. */
export const issueClientFragment = graphql`
  fragment PreviewDocumentModal_client on Client {
    id
    originalBusiness {
      id
      address
      city
      zipCode
      country {
        id
        code
      }
      governmentId
      name
      phoneNumber
    }
    emails
    # city
    # zip
    # fax
    # mobile
  }
`;

export function normalizeClientInfo(
  clientInfo: Omit<PreviewDocumentModal_client$data, ' $fragmentType'>,
): DocumentClient {
  const client: DocumentClient = {
    // add: ___;
    address: clientInfo.originalBusiness.address ?? undefined,
    city: clientInfo.originalBusiness.city ?? undefined,
    country: clientInfo.originalBusiness.country.code as CountryCode,
    emails: [...clientInfo.emails],
    // fax: ___,
    id: clientInfo.id,
    // mobile: ___,
    name: clientInfo.originalBusiness.name,
    phone: clientInfo.originalBusiness.phoneNumber ?? undefined,
    // self: ___,
    taxId: clientInfo.originalBusiness.governmentId ?? undefined,
    zipCode: clientInfo.originalBusiness.zipCode ?? undefined,
  };
  return client;
}

const byChargeQuery = graphql`
  query PreviewDocumentModalByChargeQuery($chargeId: UUID!) {
    newDocumentDraftByCharge(chargeId: $chargeId) {
      ...PreviewDocumentModal_draft @relay(mask: false)
    }
  }
`;

const byDocumentQuery = graphql`
  query PreviewDocumentModalByDocumentQuery($documentId: UUID!, $type: DocumentType) {
    newDocumentDraftByDocument(documentId: $documentId, type: $type) {
      ...PreviewDocumentModal_draft @relay(mask: false)
    }
  }
`;

/** A draft as the issue form starts from it; spread with `@relay(mask: false)`. */
export const documentDraftFragment = graphql`
  fragment PreviewDocumentModal_draft on DocumentDraft {
    description
    remarks
    footer
    type
    date
    dueDate
    language
    currency
    vatType
    discount {
      amount
      type
    }
    rounding
    signed
    maxPayments
    client {
      id
      originalBusiness {
        id
        name
      }
      integrations {
        id
      }
      emails
      ...PreviewDocumentModal_client @relay(mask: false)
    }
    income {
      currency
      currencyRate
      description
      itemId
      price
      quantity
      vatRate
      vatType
    }
    payment {
      currency
      currencyRate
      date
      price
      type
      bankName
      bankBranch
      bankAccount
      chequeNum
      accountId
      transactionId
      cardType
      cardNum
      numPayments
      firstPayment
    }
    linkedDocumentIds
    linkedPaymentId
    linkType
  }
`;

/** A draft as a query reads it, converted by {@link convertNewDocumentDraftFragmentIntoPreviewDocumentInput}. */
export type DocumentDraft = Omit<PreviewDocumentModal_draft$data, ' $fragmentType'>;

export function convertNewDocumentDraftFragmentIntoPreviewDocumentInput(
  documentDraft: DocumentDraft,
  documentTypeOverride?: DocumentType,
): PreviewDocumentInput {
  let remarks: string | undefined = undefined;
  if (documentDraft.remarks) {
    remarks = documentDraft.remarks;
    // A receipt's remarks name it ("Receipt for Tax Invoice N"): a credit invoice drafted from
    // them names itself instead. Only that leading name changes, not a "Receipt" in the name of
    // the document it credits, such as "Invoice / Receipt"
    const receiptPrefix = `${getDocumentNameFromType(DocumentType.Receipt)} `;
    if (documentTypeOverride === DocumentType.CreditInvoice && remarks.startsWith(receiptPrefix)) {
      remarks = `${getDocumentNameFromType(DocumentType.CreditInvoice)} ${remarks.slice(receiptPrefix.length)}`;
    }
  }

  let { currency } = documentDraft;
  if (documentTypeOverride === DocumentType.CreditInvoice) {
    currency = documentDraft.income?.[0]?.currency || currency;
  }

  return {
    ...documentDraft,
    currency,
    description: documentDraft.description || undefined,
    remarks,
    footer: documentDraft.footer || undefined,
    date: documentDraft.date || undefined,
    dueDate: documentDraft.dueDate || undefined,
    discount: documentDraft.discount || undefined,
    rounding: documentDraft.rounding || undefined,
    signed: documentDraft.signed || undefined,
    maxPayments: documentDraft.maxPayments || undefined,
    client: documentDraft.client ? normalizeClientInfo(documentDraft.client) : undefined,
    income: documentDraft.income?.map(income => ({
      ...income,
      currencyRate: income.currencyRate ?? undefined,
      itemId: income.itemId || undefined,
      vatRate: income.vatRate ?? undefined,
    })),
    payment: documentDraft.payment?.map(payment => ({
      ...payment,
      currencyRate: payment.currencyRate || undefined,
      date: payment.date || undefined,
      bankName: payment.bankName || undefined,
      bankBranch: payment.bankBranch || undefined,
      bankAccount: payment.bankAccount || undefined,
      chequeNum: payment.chequeNum || undefined,
      accountId: payment.accountId || undefined,
      transactionId: payment.transactionId || undefined,
      cardType: payment.cardType || undefined,
      cardNum: payment.cardNum || undefined,
      numPayments: payment.numPayments || undefined,
      firstPayment: payment.firstPayment || undefined,
    })),
    linkedDocumentIds: documentDraft.linkedDocumentIds
      ? [...documentDraft.linkedDocumentIds]
      : undefined,
    linkedPaymentId: documentDraft.linkedPaymentId || undefined,
    linkType: documentDraft.linkType || undefined,
    type: documentTypeOverride || documentDraft.type,
  };
}

type Props = {
  open?: boolean;
  setOpen?: (open: boolean) => void;
  tooltip?: string;
  chargeId?: string;
  documentId?: string;
  documentType?: DocumentType;
  /**
   * Hands the edited draft back instead of issuing it (see {@link GenerateDocument}). Pass
   * `onIssued` — not this — to be notified when a document was actually issued.
   */
  onDone?: (draft: PreviewDocumentInput) => void;
  /** Called once a document was successfully issued, so hosts can refresh the affected charge. */
  onIssued?: () => void;
  trigger?: ReactElement;
} & Omit<ComponentProps<typeof GenerateDocument>, 'onClose'>;

export function PreviewDocumentModal({
  open: externalOpen = false,
  setOpen: setExternalOpen,
  tooltip,
  chargeId,
  documentId,
  documentType,
  onDone,
  onIssued,
  trigger,
  ...props
}: Props): ReactElement {
  const [internalOpen, setInternalOpen] = useState(false);

  // handle internal/external open state
  const open = useMemo(
    () => (setExternalOpen ? externalOpen : internalOpen),
    [externalOpen, internalOpen, setExternalOpen],
  );
  const setOpen = useCallback(
    (open: boolean) => {
      if (setExternalOpen) {
        setExternalOpen(open);
      } else {
        setInternalOpen(open);
      }
    },
    [setExternalOpen],
  );

  // Drafted from the books as they are now, on each opening. Then it is the user's to edit.
  const { data: dataByCharge, fetching: fetchingByCharge } =
    useFormQuery<PreviewDocumentModalByChargeQuery>(
      byChargeQuery,
      { chargeId: chargeId || '' },
      { pause: !chargeId || !open },
    );
  const { data: dataByDocument, fetching: fetchingByDocument } =
    useFormQuery<PreviewDocumentModalByDocumentQuery>(
      byDocumentQuery,
      { documentId: documentId || '', type: documentType },
      { pause: !documentId || !open },
    );

  const documentDraftDraft =
    dataByCharge?.newDocumentDraftByCharge ?? dataByDocument?.newDocumentDraftByDocument;

  const initialFormData = useMemo<Partial<PreviewDocumentInput> | undefined>(() => {
    if (documentDraftDraft) {
      return convertNewDocumentDraftFragmentIntoPreviewDocumentInput(
        documentDraftDraft,
        documentType,
      );
    }
    if ('initialFormData' in props && props.initialFormData) {
      return props.initialFormData;
    }
    return undefined;
  }, [documentDraftDraft, documentType, props]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {(!setExternalOpen || !!trigger) && (
        <Tooltip>
          <TooltipTrigger asChild>
            <DialogTrigger asChild onClick={e => e.stopPropagation()}>
              {trigger ?? (
                <Button className="size-7.5" variant="ghost">
                  <Receipt className="size-5" />
                </Button>
              )}
            </DialogTrigger>
          </TooltipTrigger>
          <TooltipContent>
            <p>{tooltip || t('Issue new document')}</p>
          </TooltipContent>
        </Tooltip>
      )}
      <DialogContent
        className="w-[90vw] sm:max-w-[95%] max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <DialogHeader>
          <DialogTitle>{t('Issue New Document')}</DialogTitle>
        </DialogHeader>
        {fetchingByCharge || fetchingByDocument ? (
          <AccounterSpinner />
        ) : (
          <GenerateDocument
            initialFormData={initialFormData}
            onDone={
              onDone
                ? value => {
                    onDone(value);
                    setOpen(false);
                  }
                : undefined
            }
            onIssued={onIssued}
            onClose={() => setOpen(false)}
            chargeId={chargeId}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
